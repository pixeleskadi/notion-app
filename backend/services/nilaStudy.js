"use strict";

const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const database = require("./databaseService");

const TIMEZONE = "Asia/Kolkata";
const FLEXIBLE_SOURCES = new Set(["Google Calendar snapshot · study", "NILA · study"]);
const MINUTE = 60000;

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function timedRange(value) {
  if (!value || value.includeTime !== true) return null;
  const start = Date.parse(value.start);
  const end = value.end == null ? null : Date.parse(value.end);
  if (!Number.isFinite(start) || (end !== null && (!Number.isFinite(end) || end <= start))) {
    return null;
  }
  return { start, end };
}

function createNilaStudy(db, access, { now = Date.now, state = process.env.NOTION_DATA_DIR } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nila_study_grants (
      connection_id TEXT PRIMARY KEY REFERENCES jarvis_connections(id),
      planner_id TEXT NOT NULL, modules_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('read', 'schedule'))
    );
  `);

  function configuration(userId) {
    if (!state) database.fail("Learning workspace is unavailable", 503);
    try {
      let specific;
      try {
        const accounts = JSON.parse(readFileSync(join(state, "nila-workspaces.json"), "utf8"));
        specific = Object.hasOwn(accounts, userId) ? accounts[userId] : undefined;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      const plan = specific?.plan ?? JSON.parse(readFileSync(join(state, "learning-links.json"), "utf8"));
      const courses = specific?.courses ?? JSON.parse(readFileSync(join(state, "course-links.json"), "utf8"));
      const props = database.properties(db, plan.plannerId);
      const fields = [
        [plan.datePropertyId, "When", "date"],
        [plan.donePropertyId, "Done", "checkbox"],
        [plan.coursePropertyId, "Course", "select"],
      ];
      const source = props.find(prop => prop.name === "Source" && prop.type === "text");
      const moduleProps = database.properties(db, courses.modulesDbId);
      if (!source || !fields.every(([id, name, type]) =>
        props.some(prop => prop.id === id && prop.name === name && prop.type === type)
      ) || !moduleProps.some(prop => prop.id === courses.coursePropertyId && prop.name === (courses.coursePropertyName ?? "Course"))) {
        throw new Error("Learning workspace schema changed");
      }
      return { plan, courses, fixed: specific?.fixed, sourceId: source.id };
    } catch {
      database.fail("Learning workspace configuration is unavailable or changed", 503);
    }
  }

  function requirePrivate(userId, id, write = false) {
    const item = access(db, userId, id);
    if (item.page?.owner_id !== userId || item.page?.sharing !== "private" ||
        item.page?.archived_at || !(write ? item.canEdit : item.canRead)) {
      database.fail("Learning workspace permission changed", 403);
    }
  }

  function setGrant(userId, connectionId, input) {
    if (input?.consent !== true || !["off", "read", "schedule"].includes(input.mode)) {
      database.fail("Choose a learning permission and confirm");
    }
    return db.transaction(() => {
      const connection = db.prepare(`
        SELECT id FROM jarvis_connections
        WHERE id=? AND user_id=? AND revoked=0 AND expires>?
      `).get(connectionId, userId, now());
      if (!connection) database.fail("Connection is unavailable", 404);
      if (input.mode === "off") {
        db.prepare("DELETE FROM nila_study_grants WHERE connection_id=?").run(connectionId);
        return { mode: "off" };
      }
      const { plan, courses, fixed } = configuration(userId);
      requirePrivate(userId, plan.plannerId, input.mode === "schedule");
      requirePrivate(userId, courses.modulesDbId);
      if (fixed) requirePrivate(userId, fixed.databaseId);
      db.prepare(`
        INSERT INTO nila_study_grants VALUES (?, ?, ?, ?)
        ON CONFLICT(connection_id) DO UPDATE SET planner_id=excluded.planner_id,
          modules_id=excluded.modules_id, mode=excluded.mode
      `).run(connectionId, plan.plannerId, courses.modulesDbId, input.mode);
      return { mode: input.mode };
    }).immediate();
  }

  function mode(connectionId) {
    return db.prepare("SELECT mode FROM nila_study_grants WHERE connection_id=?")
      .get(connectionId)?.mode ?? "off";
  }

  function authorize(connection, write = false) {
    const grant = db.prepare(`
      SELECT g.* FROM nila_study_grants g
      JOIN jarvis_connections c ON c.id=g.connection_id
      JOIN users u ON u.id=c.user_id AND COALESCE(u.auth_version,0)=c.auth_version
      WHERE c.id=? AND c.user_id=? AND c.revoked=0 AND c.expires>?
    `).get(connection.id, connection.user_id, now());
    if (!grant || (write && grant.mode !== "schedule")) {
      database.fail("This connection lacks the requested learning permission", 403);
    }
    const config = configuration(connection.user_id);
    if (grant.planner_id !== config.plan.plannerId || grant.modules_id !== config.courses.modulesDbId) {
      database.fail("Learning workspace changed. Reauthorize the connection.", 409);
    }
    requirePrivate(connection.user_id, grant.planner_id, write);
    requirePrivate(connection.user_id, grant.modules_id);
    if (config.fixed) requirePrivate(connection.user_id, config.fixed.databaseId);
    return { ...config, mode: grant.mode };
  }

  function privateRows(userId, databaseId) {
    return database.readRows(db, userId, databaseId).filter(row => {
      const page = access(db, userId, row.page_id).page;
      return page?.owner_id === userId && page.sharing === "private" && !page.archived_at;
    });
  }

  function scheduleRows(connection, config) {
    const { plan, sourceId } = config;
    return privateRows(connection.user_id, plan.plannerId)
      .map(row => {
        const when = row.cells[plan.datePropertyId];
        const source = row.cells[sourceId];
        const range = timedRange(when);
        const done = row.cells[plan.donePropertyId] === true;
        return {
          rowId: row.id, pageId: row.page_id, title: row.page_title,
          course: row.cells[plan.coursePropertyId] ?? null, when, done, source, range,
          flexible: !done && range?.end != null && range.start > now() &&
            FLEXIBLE_SOURCES.has(source) && !/^EST\s*[—–-]/i.test(row.page_title),
          revision: digest([row.id, row.page_title, row.cells]),
        };
      });
  }

  function fixedRanges(connection, config) {
    if (!config.fixed) return [];
    const { databaseId, datePropertyId } = config.fixed;
    const millis = value => {
      if (typeof value !== "string") return NaN;
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(value + "T00:00:00+05:30");
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return Date.parse(value + "+05:30");
      return Date.parse(value);
    };
    return privateRows(connection.user_id, databaseId).flatMap(row => {
      const raw = row.cells[datePropertyId];
      if (!raw) return [];
      const when = typeof raw === "string" ? { start: raw } : raw;
      const start = millis(when.start);
      if (!Number.isFinite(start)) return [];
      if (when.includeTime !== true) {
        if (!/\b(?:est|mst|exam|examination|final|sessional)\b/i.test(row.page_title)) return [];
        const last = millis(when.end ?? when.start);
        return [{ start, end: last + 1440 * MINUTE }];
      }
      const end = millis(when.end);
      return [{ start, end: end > start ? end : null }];
    });
  }

  function context(connection, course) {
    const config = authorize(connection);
    const { courses } = config;
    const modules = privateRows(connection.user_id, courses.modulesDbId)
      .map(row => ({
        pageId: row.page_id, title: row.page_title,
        course: row.cells[courses.coursePropertyId] ?? null,
        status: row.cells[courses.statusPropertyId] ?? null,
        currentWork: row.cells[courses.workPropertyId] ?? null,
        dueDate: row.cells[courses.duePropertyId] ?? null,
        examDate: row.cells[courses.examPropertyId] ?? null,
        nextReview: row.cells[courses.reviewPropertyId] ?? null,
        evidence: row.cells[courses.evidencePropertyId] ?? null,
      }))
      .filter(module => !course || module.course === course);
    const entries = scheduleRows(connection, config)
      .filter(row => !row.done && row.range && (row.range.end ?? row.range.start) >= now() &&
        (!course || row.course === course))
      .sort((a, b) => a.range.start - b.range.start)
      .slice(0, 40)
      .map(({ range, source, ...row }) => row);
    return { timezone: TIMEZONE, mode: config.mode, modules: modules.slice(0, 200), truncated: modules.length > 200, schedule: entries };
  }

  function reserveRecall(connection, input) {
    const { rowId, revision, minutes, topic, key } = input ?? {};
    if (typeof rowId !== "string" || !/^[a-f0-9-]{36}$/.test(rowId) ||
        typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision) ||
        !Number.isInteger(minutes) || minutes < 10 || minutes > 45 ||
        typeof topic !== "string" || !topic.trim() || topic.length > 100 ||
        /[<>\r\n]/.test(topic) || typeof key !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(key)) {
      database.fail("Provide a current study block, 10–45 minutes, a topic and a stable key");
    }
    return db.transaction(() => {
      const config = authorize(connection, true);
      const { plan, sourceId } = config;
      const fingerprint = digest([rowId, revision, minutes, topic.trim()]);
      const saved = db.prepare(`
        SELECT target_id, digest FROM jarvis_records WHERE connection_id=?
          AND kind='nila-recall' AND record_key=?
      `).get(connection.id, key);
      if (saved) {
        if (saved.digest !== fingerprint) database.fail("Recall key was used for a different request", 409);
        const existing = scheduleRows(connection, config).find(row => row.rowId === saved.target_id);
        if (!existing) database.fail("The previous recall entry is unavailable", 409);
        requirePrivate(connection.user_id, existing.pageId);
        return { created: false, rowId: existing.rowId, pageId: existing.pageId, when: existing.when };
      }

      const rows = scheduleRows(connection, config);
      const block = rows.find(row => row.rowId === rowId);
      if (!block) database.fail("Study block was not found", 404);
      if (!block.flexible || block.revision !== revision) {
        database.fail("Study block is fixed, complete, or changed since it was read", 409);
      }
      requirePrivate(connection.user_id, block.pageId, true);
      const split = block.range.end - minutes * MINUTE;
      if (split < block.range.start + 15 * MINUTE) {
        database.fail("Leave at least 15 minutes in the original block", 409);
      }
      const otherRanges = rows.filter(row => row.rowId !== rowId && row.range).map(row => row.range);
      const conflict = [...otherRanges, ...fixedRanges(connection, config)].some(({ start, end }) => end === null
        ? start >= split && start < block.range.end
        : start < block.range.end && end > split);
      if (conflict) database.fail("A scheduled commitment overlaps the recall time", 409);

      const start = new Date(split).toISOString();
      const when = { ...block.when, start, timeZone: block.when.timeZone || TIMEZONE };
      const cells = {
        [plan.datePropertyId]: when,
        [plan.donePropertyId]: false,
        [sourceId]: "NILA · active recall",
      };
      if (block.course) cells[plan.coursePropertyId] = block.course;
      database.writeCells(db, connection.user_id, plan.plannerId, rowId, {
        [plan.datePropertyId]: { ...block.when, end: start },
      });
      const created = database.createRow(db, connection.user_id, plan.plannerId, {
        title: "Active recall — " + topic.trim(), cells,
      });
      db.prepare("INSERT INTO jarvis_records VALUES (?, 'nila-recall', ?, ?, ?)")
        .run(connection.id, key, created.id, fingerprint);
      return { created: true, rowId: created.id, pageId: created.page_id, when };
    }).immediate();
  }

  return { setGrant, mode, context, reserveRecall };
}

module.exports = { createNilaStudy };
