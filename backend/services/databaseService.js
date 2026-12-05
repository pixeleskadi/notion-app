const { v4: uuid } = require("uuid");
const { getAccess } = require("../middleware/access");
const { evaluateFormula, parseFormula } = require("../utils/formulaEngine");
const { sanitizeContent } = require("../utils/sanitize");
const TYPES = new Set([
  "title",
  "text",
  "number",
  "checkbox",
  "select",
  "status",
  "multi_select",
  "date",
  "person",
  "url",
  "email",
  "phone",
  "files",
  "place",
  "formula",
  "relation",
  "rollup",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
  "unique_id",
]);
const COMPUTED = new Set([
  "formula",
  "rollup",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
  "unique_id",
]);
const FILTER_ALIASES = {
  not_contains: "does not contain",
  is_empty: "is empty",
  is_not_empty: "is not empty",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
};
const filterOp = (n) =>
  FILTER_ALIASES[n.op ?? n.operator] ?? n.op ?? n.operator;
const LAYOUTS = new Set([
  "table",
  "board",
  "calendar",
  "list",
  "gallery",
  "timeline",
  "chart",
  "map",
  "feed",
  "dashboard",
]);
const AGGREGATES = new Set([
  "count",
  "sum",
  "average",
  "values",
  "unique",
  "count_values",
  "count_empty",
  "percent_empty",
  "percent_not_empty",
  "min",
  "max",
  "median",
  "range",
  "earliest",
  "latest",
  "date_range",
]);
function fail(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  throw e;
}
function json(value, fallback = {}) {
  try {
    return typeof value === "string" ? JSON.parse(value) : (value ?? fallback);
  } catch {
    return fallback;
  }
}
const object = (v) => v && typeof v === "object" && !Array.isArray(v);
const empty = (v) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
function can(db, userId, pageId, action = "read", options = {}) {
  const access = getAccess(db, userId, pageId, options);
  const key = {
    read: "canRead",
    edit: "canEdit",
    manage: "canManage",
    comment: "canComment",
  }[action];
  if (!access?.canRead) fail("Not found", 404);
  if (!access[key]) fail("Insufficient access", 403);
  return access;
}
function canReadRecordHistory(db, userId, pageId) {
  return getAccess(db, userId, pageId, {includeTrashed:true}).canRead;
}
function ensureDatabase(db, id) {
  const page = db
    .prepare("SELECT * FROM pages WHERE id=? AND type='database'")
    .get(id);
  if (!page) fail("Database not found", 404);
  db.prepare(
    "INSERT OR IGNORE INTO database_sources(id,page_id,name) VALUES(?,?,?)",
  ).run(id, id, page.title);
  db.prepare(
    "INSERT OR IGNORE INTO container_sources(container_id,source_id,position) VALUES(?,?,0)",
  ).run(id, id);
  let properties = db
    .prepare(
      "SELECT * FROM db_properties WHERE database_id=? ORDER BY position,rowid",
    )
    .all(id);
  if (!properties.length) {
    db.prepare(
      "INSERT INTO db_properties(id,database_id,name,type,config,position,is_title) VALUES(?,?,'Name','title','{}',0,1)",
    ).run(uuid(), id);
  } else if (!properties.some((p) => p.is_title))
    db.prepare("UPDATE db_properties SET is_title=1 WHERE id=?").run(
      (
        properties.find((p) => p.type === "title") ||
        properties.find((p) => p.name === "Name") ||
        properties[0]
      ).id,
    );
  return page;
}
function properties(db, id) {
  return db
    .prepare(
      "SELECT * FROM db_properties WHERE database_id=? ORDER BY position,rowid",
    )
    .all(id)
    .map((p) => ({ ...p, is_title: !!p.is_title, config: json(p.config) }));
}
function propertyConfig(db, userId, databaseId, type, config = {}) {
  if (!object(config)) fail("Property config must be an object");
  const c = { ...config };
  if (["select", "status", "multi_select"].includes(type)) {
    if (!Array.isArray(c.options))
      c.options = type === "status" ? ["To do", "In progress", "Done"] : [];
    if (c.options.length > 500) fail("Too many options");
    c.options = c.options.map((x) =>
      typeof x === "string"
        ? x.trim()
        : object(x) && typeof x.name === "string"
          ? { ...x, id: x.id || uuid(), name: x.name.trim() }
          : fail("Invalid choice option"),
    );
  }
  if (type === "relation") {
    if (typeof c.targetDatabaseId !== "string")
      fail("Relation needs targetDatabaseId");
    can(db, userId, c.targetDatabaseId, "read");
    ensureDatabase(db, c.targetDatabaseId);
    if (c.limit !== undefined && c.limit !== null && c.limit !== 1)
      fail("Relation limit must be 1 or null");
  }
  if (type === "rollup") {
    const rel = properties(db, databaseId).find(
      (p) => p.id === c.relationPropertyId && p.type === "relation",
    );
    if (!rel) fail("Choose a relation property from this source");
    if (!AGGREGATES.has(c.aggregation)) fail("Invalid rollup aggregation");
    if (c.aggregation !== "count") {
      const target = properties(db, rel.config.targetDatabaseId).find(
        (p) => p.id === c.targetPropertyId,
      );
      if (!target) fail("Choose a target property");
      if (target.type === "rollup") fail("Rollup of rollup is not supported");
    }
  }
  if (type === "formula") {
    c.expression = c.expression ?? c.formula ?? "";
    parseFormula(c.expression);
  }
  return c;
}
function validateCells(
  db,
  userId,
  databaseId,
  input,
  { allowComputed = false } = {},
) {
  if (!object(input)) fail("Cells must be an object keyed by property ID");
  const props = properties(db, databaseId);
  const result = Object.create(null);
  for (const [id, raw] of Object.entries(input)) {
    const p = props.find((p) => p.id === id);
    if (!p) fail("Unknown property");
    if (COMPUTED.has(p.type)) {
      if (allowComputed) continue;
      fail("Computed properties cannot be written");
    }
    let v = raw;
    if (empty(v)) {
      result[id] =
        p.type === "checkbox"
          ? false
          : ["relation", "multi_select", "person", "files"].includes(p.type)
            ? []
            : null;
      continue;
    }
    switch (p.type) {
      case "title":
      case "text":
      case "email":
      case "phone":
        if (typeof v !== "string") fail(`${p.name} must be text`);
        if (v.length > 100000) fail("Text is too long");
        v = typeof sanitizeContent === "function" ? sanitizeContent(v) : v;
        break;
      case "number":
        if (typeof v !== "number" && typeof v !== "string")
          fail("Expected number");
        v = Number(v);
        if (!Number.isFinite(v)) fail("Expected finite number");
        break;
      case "checkbox":
        if (![true, false, 0, 1, "true", "false", "0", "1"].includes(v))
          fail("Expected checkbox value");
        v = [true, 1, "true", "1"].includes(v);
        break;
      case "select":
      case "status":
        if (
          typeof v !== "string" ||
          !p.config.options?.some(
            (o) =>
              (typeof o === "string" ? o : o.id) === v ||
              (object(o) && o.name === v),
          )
        )
          fail("Unknown selection option");
        break;
      case "multi_select":
        if (
          !Array.isArray(v) ||
          !v.every(
            (x) =>
              typeof x === "string" &&
              p.config.options?.some(
                (o) =>
                  (typeof o === "string" ? o : o.id) === x ||
                  (object(o) && o.name === x),
              ),
          )
        )
          fail("Invalid multi-select options");
        v = [...new Set(v)];
        break;
      case "date": {
        const dates = object(v)
          ? [v.start, v.end].filter((x) => x !== null && x !== undefined)
          : [v];
        if (
          !dates.length ||
          dates.some(
            (d) => typeof d !== "string" || !Number.isFinite(Date.parse(d)),
          )
        )
          fail("Invalid date");
        if (object(v) && v.end && Date.parse(v.end) < Date.parse(v.start))
          fail("Date range ends before start");
        break;
      }
      case "person":
        v = Array.isArray(v) ? v : [v];
        if (
          !v.every(
            (id) =>
              typeof id === "string" &&
              db.prepare("SELECT id FROM users WHERE id=?").get(id),
          )
        )
          fail("Unknown person");
        v = [...new Set(v)];
        break;
      case "url":
        if (typeof v !== "string" || !/^https?:\/\//i.test(v))
          fail("Expected http(s) URL");
        try {
          new URL(v);
        } catch {
          fail("Invalid URL");
        }
        break;
      case "relation":
        if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
          fail("Relation must be an array of record IDs");
        v = [...new Set(v)];
        if (p.config.limit === 1 && v.length > 1)
          fail("This relation accepts one item");
        for (const rid of v) {
          const r = db
            .prepare("SELECT database_id,page_id FROM db_rows WHERE id=?")
            .get(rid);
          if (!r || r.database_id !== p.config.targetDatabaseId)
            fail("Invalid relation target");
          can(db, userId, r.page_id, "read");
        }
        break;
      case "files":
        if (
          !Array.isArray(v) ||
          v.length > 100 ||
          v.some(
            (f) =>
              !object(f) ||
              typeof f.name !== "string" ||
              typeof f.url !== "string" ||
              !/^(https?:\/\/|\/api\/images\/)/i.test(f.url),
          )
        )
          fail("Invalid file list");
        v = v.map(({ name, url }) => ({ name, url }));
        break;
      case "place":
        if (!object(v) || typeof v.label !== "string")
          fail("Expected place label");
        if (
          v.lat !== undefined &&
          (!Number.isFinite(Number(v.lat)) || Math.abs(Number(v.lat)) > 90)
        )
          fail("Invalid latitude");
        if (
          v.lon !== undefined &&
          (!Number.isFinite(Number(v.lon)) || Math.abs(Number(v.lon)) > 180)
        )
          fail("Invalid longitude");
        v = {
          label: v.label,
          ...(v.lat !== undefined ? { lat: Number(v.lat) } : {}),
          ...(v.lon !== undefined ? { lon: Number(v.lon) } : {}),
        };
        break;
      default:
        fail("Unsupported property type");
    }
    result[id] = v;
  }
  return result;
}
function addProperty(db, userId, databaseId, body) {
  const type = body.type === "multiselect" ? "multi_select" : body.type;
  if (!TYPES.has(type)) fail("Invalid property type");
  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.length > 200
  )
    fail("Property name required (max 200 characters)");
  if (type === "title" || body.is_title)
    fail("A source already has a title property");
  const config = propertyConfig(
    db,
    userId,
    databaseId,
    type,
    body.config ?? {},
  );
  const id = uuid();
  return db.transaction(() => {
    const pos = db
      .prepare(
        "SELECT COALESCE(MAX(position),-1)+1 AS p FROM db_properties WHERE database_id=?",
      )
      .get(databaseId).p;
    db.prepare(
      "INSERT INTO db_properties(id,database_id,name,type,config,position,is_title) VALUES(?,?,?,?,?,?,0)",
    ).run(id, databaseId, body.name.trim(), type, JSON.stringify(config), pos);
    if (type === "relation" && config.twoWay) {
      can(db, userId, config.targetDatabaseId, "manage");
      const inverseId = uuid();
      const inverseConfig = {
        targetDatabaseId: databaseId,
        inversePropertyId: id,
        twoWay: true,
        limit: null,
      };
      const inversePos = db
        .prepare(
          "SELECT COALESCE(MAX(position),-1)+1 AS p FROM db_properties WHERE database_id=?",
        )
        .get(config.targetDatabaseId).p;
      db.prepare(
        "INSERT INTO db_properties(id,database_id,name,type,config,position,is_title) VALUES(?,?,?,?,?,?,0)",
      ).run(
        inverseId,
        config.targetDatabaseId,
        String(config.inverseName || "Related items").slice(0, 200),
        "relation",
        JSON.stringify(inverseConfig),
        inversePos,
      );
      config.inversePropertyId = inverseId;
      db.prepare("UPDATE db_properties SET config=? WHERE id=?").run(
        JSON.stringify(config),
        id,
      );
    }
    return properties(db, databaseId).find((p) => p.id === id);
  })();
}
function patchProperty(db, userId, databaseId, id, body) {
  const old = properties(db, databaseId).find((p) => p.id === id);
  if (!old) fail("Property not found", 404);
  const type =
    body.type === "multiselect" ? "multi_select" : (body.type ?? old.type);
  if (!TYPES.has(type)) fail("Invalid property type");
  if (old.is_title && type !== old.type)
    fail("The title property type cannot be changed");
  if (
    type !== old.type &&
    ["relation", "rollup"].some((t) => [old.type, type].includes(t))
  )
    fail(
      "Create a new relation or rollup to change its type without breaking references",
    );
  if (
    body.name !== undefined &&
    (typeof body.name !== "string" ||
      !body.name.trim() ||
      body.name.length > 200)
  )
    fail("Invalid property name");
  const config =
    body.config === undefined && type === old.type
      ? old.config
      : propertyConfig(db, userId, databaseId, type, body.config ?? {});
  if (
    old.type === "relation" &&
    (config.targetDatabaseId !== old.config.targetDatabaseId ||
      config.inversePropertyId !== old.config.inversePropertyId ||
      !!config.twoWay !== !!old.config.twoWay)
  )
    fail("Create a new relation to change its target or inverse");
  const position = body.position ?? old.position;
  if (!Number.isSafeInteger(position) || position < 0)
    fail("Invalid property position");
  return db.transaction(() => {
    db.prepare(
      "UPDATE db_properties SET name=?,type=?,config=?,position=? WHERE id=?",
    ).run(
      body.name?.trim() || old.name,
      type,
      JSON.stringify(config),
      position,
      id,
    );
    if (type !== old.type) {
      for (const row of db
        .prepare("SELECT id,cells FROM db_rows WHERE database_id=?")
        .all(databaseId)) {
        const cells = json(row.cells);
        if (COMPUTED.has(type)) delete cells[id];
        else if (Object.hasOwn(cells, id)) {
          const normalized = validateCells(db, userId, databaseId, {
            [id]: cells[id],
          });
          cells[id] = normalized[id];
        }
        db.prepare("UPDATE db_rows SET cells=? WHERE id=?").run(
          JSON.stringify(cells),
          row.id,
        );
      }
    }
    return properties(db, databaseId).find((p) => p.id === id);
  })();
}
function deleteProperty(db, databaseId, id) {
  const p = properties(db, databaseId).find((p) => p.id === id);
  if (!p) fail("Property not found", 404);
  if (p.is_title) fail("The title property cannot be deleted");
  const dependants = properties(db, databaseId).filter(
    (x) => x.type === "rollup" && x.config.relationPropertyId === id,
  );
  if (dependants.length) fail("Remove dependent rollups first");
  return db.transaction(() => {
    const all = db
      .prepare("SELECT id,cells FROM db_rows WHERE database_id=?")
      .all(databaseId);
    for (const r of all) {
      const cells = json(r.cells);
      delete cells[id];
      db.prepare("UPDATE db_rows SET cells=? WHERE id=?").run(
        JSON.stringify(cells),
        r.id,
      );
    }
    if (p.config.inversePropertyId) {
      const inverse = db
        .prepare("SELECT config FROM db_properties WHERE id=?")
        .get(p.config.inversePropertyId);
      if (inverse) {
        const config = json(inverse.config);
        delete config.inversePropertyId;
        config.twoWay = false;
        db.prepare("UPDATE db_properties SET config=? WHERE id=?").run(
          JSON.stringify(config),
          p.config.inversePropertyId,
        );
      }
    }
    db.prepare("DELETE FROM db_properties WHERE id=?").run(id);
  })();
}
function writeCells(db, userId, databaseId, rowId, input, { jobOrigin, creating } = {}) {
  const updates = validateCells(db, userId, databaseId, input);
  const props = properties(db, databaseId);
  return db.transaction(() => {
    const row = db
      .prepare("SELECT * FROM db_rows WHERE id=? AND database_id=?")
      .get(rowId, databaseId);
    if (!row) fail("Item not found", 404);
    // A shared source may allow a member to create a record before assignment.
    can(db, userId, row.page_id, "edit", { skipRecordPolicy: creating === true });
    const cells = json(row.cells);
    const next = { ...cells, ...updates, __lastEditedBy: userId };
    if (jobOrigin) next.__jobOrigin = jobOrigin;
    else delete next.__jobOrigin;
    for (const p of props.filter(
      (p) =>
        p.type === "relation" &&
        Object.hasOwn(updates, p.id) &&
        p.config.inversePropertyId,
    )) {
      const oldIds = Array.isArray(cells[p.id]) ? cells[p.id] : [];
      const newIds = updates[p.id] || [];
      for (const targetId of new Set([...oldIds, ...newIds])) {
        const target = db
          .prepare("SELECT id,cells FROM db_rows WHERE id=? AND database_id=?")
          .get(targetId, p.config.targetDatabaseId);
        if (!target) continue;
        const inverse = properties(db, p.config.targetDatabaseId).find(
          (x) => x.id === p.config.inversePropertyId,
        );
        if (!inverse) fail("Inverse relation is missing");
        const tc = targetId === rowId ? next : json(target.cells);
        const current = Array.isArray(tc[inverse.id]) ? tc[inverse.id] : [];
        const related = newIds.includes(targetId)
          ? [...new Set([...current, rowId])]
          : current.filter((id) => id !== rowId);
        if (inverse.config.limit === 1 && related.length > 1)
          fail("Inverse relation accepts only one item");
        tc[inverse.id] = related;
        if (targetId !== rowId)
          db.prepare(
            "UPDATE db_rows SET cells=?,updated_at=datetime('now') WHERE id=?",
          ).run(JSON.stringify(tc), targetId);
      }
    }
    const title = props.find((p) => p.is_title);
    const now = new Date().toISOString();
    db.prepare("UPDATE db_rows SET cells=?,updated_at=? WHERE id=?").run(
      JSON.stringify(next),
      now,
      rowId,
    );
    if (title && Object.hasOwn(updates, title.id))
      db.prepare("UPDATE pages SET title=?,updated_at=? WHERE id=?").run(
        String(next[title.id] || "Untitled"),
        now,
        row.page_id,
      );
    return rowId;
  })();
}
function aggregate(values, kind, total = values.length) {
  const populated = values.filter((v) => !empty(v));
  const nums = populated
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  switch (kind) {
    case "count":
      return total;
    case "values":
      return populated;
    case "unique":
      return [...new Set(populated.flat())];
    case "count_values":
      return populated.length;
    case "count_empty":
      return total - populated.length;
    case "percent_empty":
      return total ? (total - populated.length) / total : 0;
    case "percent_not_empty":
      return total ? populated.length / total : 0;
    case "sum":
      return nums.reduce((s, v) => s + v, 0);
    case "average":
      return nums.length ? nums.reduce((s, v) => s + v, 0) / nums.length : null;
    case "min":
      return nums[0] ?? null;
    case "max":
      return nums.at(-1) ?? null;
    case "median":
      return nums.length
        ? (nums[Math.floor((nums.length - 1) / 2)] +
            nums[Math.ceil((nums.length - 1) / 2)]) /
            2
        : null;
    case "range":
      return nums.length ? nums.at(-1) - nums[0] : null;
    case "earliest":
    case "latest":
    case "date_range": {
      const dates = populated
        .map((v) => (object(v) ? v.start : v))
        .filter((v) => Number.isFinite(Date.parse(v)))
        .sort((a, b) => Date.parse(a) - Date.parse(b));
      return kind === "date_range"
        ? dates.length
          ? { start: dates[0], end: dates.at(-1) }
          : null
        : kind === "earliest"
          ? (dates[0] ?? null)
          : (dates.at(-1) ?? null);
    }
    default:
      fail("Invalid aggregation");
  }
}
function readRows(db, userId, databaseId, { includeArchived = false, candidates = null } = {}) {
  const props = properties(db, databaseId);
  const all = db
    .prepare(
      `SELECT r.*,p.title AS page_title,p.icon,p.cover_url,p.owner_id,p.trashed_at,p.archived_at FROM db_rows r JOIN pages p ON p.id=r.page_id WHERE r.database_id=? ${candidates ? " AND " + candidates.sql : ""} ORDER BY r.position,r.created_at,r.id`,
    )
    .all(databaseId, ...(candidates?.parameters || []));
  const visible = all.filter(
    (r) =>
      !r.trashed_at &&
      (includeArchived || !r.archived_at) &&
      getAccess(db, userId, r.page_id)?.canRead,
  );
  const cache = new Map();
  const propCache = new Map([[databaseId, props]]);
  const rawCache = new Map(all.map((r) => [r.id, r]));
  function resolve(row, p, stack = new Set()) {
    const key = row.id + ":" + p.id;
    if (cache.has(key)) return cache.get(key);
    if (stack.has(key))
      throw new Error("Circular computed-property dependency");
    if (stack.size > 30)
      throw new Error("Computed-property dependency is too deep");
    const chain = new Set([...stack, key]);
    const raw = json(row.cells);
    let value = raw[p.id] ?? null;
    if (p.is_title) value = row.page_title ?? row.title ?? "Untitled";
    else if (p.type === "relation")
      value = (Array.isArray(value) ? value : []).filter((id) => {
        let target = rawCache.get(id);
        if (!target) {
          target = db
            .prepare(
              "SELECT r.*,p.title AS page_title,p.trashed_at,p.owner_id FROM db_rows r JOIN pages p ON p.id=r.page_id WHERE r.id=?",
            )
            .get(id);
          if (target) rawCache.set(id, target);
        }
        return (
          target &&
          target.database_id === p.config.targetDatabaseId &&
          !target.trashed_at &&
          getAccess(db, userId, target.page_id)?.canRead
        );
      });
    else if (p.type === "formula")
      value = evaluateFormula(
        p.config.expression ?? p.config.formula ?? "",
        raw,
        propCache.get(row.database_id) || props,
        {
          id: row.page_id,
          person: (id) => typeof id === "string" && userId ? db.prepare("SELECT username FROM users WHERE id=?").get(id) : null,
          relatedProperty: (id, name) => {
            const target = typeof id === "string" ? rawCache.get(id) : null;
            if (!target || !getAccess(db, userId, target.page_id).canRead ||
                !(propCache.get(row.database_id) || props).some((definition) =>
                  definition.type === "relation" &&
                  definition.config.targetDatabaseId === target.database_id &&
                  resolve(row, definition, chain).includes(id))) return null;
            if (!propCache.has(target.database_id)) propCache.set(target.database_id, properties(db, target.database_id));
            const definition = propCache.get(target.database_id).find((candidate) => candidate.id === name || candidate.name === name);
            return definition ? resolve(target, definition, chain) : null;
          },
          resolve: (id) => {
            const def = (propCache.get(row.database_id) || props).find(
              (x) => x.id === id,
            );
            if (!def) throw new Error("Property not found");
            return resolve(row, def, chain);
          },
        },
      );
    else if (p.type === "rollup") {
      const definitions = propCache.get(row.database_id) || props;
      const rel = definitions.find(
        (x) => x.id === p.config.relationPropertyId && x.type === "relation",
      );
      if (!rel) throw new Error("Relation property is missing");
      const ids = resolve(row, rel, chain);
      let targetProps = propCache.get(rel.config.targetDatabaseId);
      if (!targetProps) {
        targetProps = properties(db, rel.config.targetDatabaseId);
        propCache.set(rel.config.targetDatabaseId, targetProps);
      }
      const targetProp = targetProps.find(
        (x) => x.id === p.config.targetPropertyId,
      );
      if (p.config.aggregation !== "count" && !targetProp)
        throw new Error("Target property is missing");
      value = aggregate(
        ids.map((id) =>
          targetProp ? resolve(rawCache.get(id), targetProp, chain) : null,
        ),
        p.config.aggregation,
        ids.length,
      );
    } else if (p.type === "created_time") value = row.created_at;
    else if (p.type === "created_by") value = row.owner_id;
    else if (p.type === "last_edited_time") value = row.updated_at;
    else if (p.type === "last_edited_by")
      value = raw.__lastEditedBy || row.owner_id;
    else if (p.type === "unique_id")
      value = (p.config.prefix ? String(p.config.prefix) + "-" : "") + row.id;
    cache.set(key, value);
    return value;
  }
  return visible.map((row) => {
    const cells = {};
    const errors = {};
    for (const p of props) {
      try {
        cells[p.id] = resolve(row, p);
      } catch (e) {
        cells[p.id] = null;
        errors[p.id] = e.message;
      }
    }
    const access = getAccess(db, userId, row.page_id);
    return {
      id: row.id,
      database_id: row.database_id,
      page_id: row.page_id,
      page_title: row.page_title,
      icon: row.icon,
      cover_url: row.cover_url,
      position: row.position,
      created_at: row.created_at,
      updated_at: row.updated_at,
      cells,
      formula_errors: errors,
      can_edit: access.canEdit,
      access: {
        level: access.level,
        canRead: access.canRead,
        canEdit: access.canEdit,
        canComment: access.canComment,
        canManage: access.canManage,
      },
    };
  });
}
function cloneTemplateBlocks(input) {
  const ids = new Map();
  const collect = (value) => {
    if (Array.isArray(value)) return value.forEach(collect);
    if (!object(value)) return;
    if (
      value.id &&
      ((value.type && Object.hasOwn(value, "content")) ||
        Array.isArray(value.cells))
    )
      ids.set(value.id, uuid());
    for (const child of Object.values(value)) collect(child);
  };
  collect(input);
  const clone = (value) => {
    if (Array.isArray(value)) return value.map(clone);
    if (!object(value)) return value;
    const result = {};
    for (const [key, child] of Object.entries(value))
      result[key] =
        (key === "id" || key === "parent_block_id") && ids.has(child)
          ? ids.get(child)
          : clone(child);
    return result;
  };
  return clone(input);
}
function createRow(db, userId, databaseId, body = {}) {
  return db.transaction(() => {
    const page = ensureDatabase(db, databaseId);
    const template = body.templateId
      ? db
          .prepare(
            "SELECT * FROM database_templates WHERE id=? AND database_id=?",
          )
          .get(body.templateId, databaseId)
      : null;
    if (body.templateId && !template) fail("Template not found", 404);
    const defaults = template ? json(template.cells) : {};
    const cells = validateCells(db, userId, databaseId, {
      ...defaults,
      ...(body.cells || {}),
    });
    const props = properties(db, databaseId);
    const titleProp = props.find((p) => p.is_title);
    const title =
      String(
        body.title ??
          (titleProp && cells[titleProp.id]) ??
          template?.title ??
          "Untitled",
      ).slice(0, 10000) || "Untitled";
    if (titleProp) cells[titleProp.id] = title;
    const pageId = uuid();
    const rowId = uuid();
    const now = new Date().toISOString();
    const position = db
      .prepare(
        "SELECT COALESCE(MAX(position),-1)+1 AS p FROM db_rows WHERE database_id=?",
      )
      .get(databaseId).p;
    db.prepare(
      "INSERT INTO pages(id,title,type,parent_id,owner_id,sharing,icon,created_at,updated_at) VALUES(?,?,'page',?,?,'private',?,?,?)",
    ).run(pageId, title, databaseId, userId, template?.icon || null, now, now);
    db.prepare(
      "INSERT INTO db_rows(id,database_id,page_id,cells,position,created_at,updated_at) VALUES(?,?,?,'{}',?,?,?)",
    ).run(rowId, databaseId, pageId, position, now, now);
    if (template) {
      const blocks = cloneTemplateBlocks(json(template.blocks, []));
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        db.prepare(
          "INSERT INTO blocks(id,page_id,type,content,color,position,parent_block_id) VALUES(?,?,?,?,?,?,?)",
        ).run(
          b.id || uuid(),
          pageId,
          b.type,
          JSON.stringify(
            typeof sanitizeContent === "function"
              ? sanitizeContent(b.content)
              : b.content,
          ),
          b.color || null,
          i,
          b.parent_block_id || null,
        );
      }
    }
    writeCells(db, userId, databaseId, rowId, cells, { creating: true });
    const record = readRows(db, userId, databaseId).find((r) => r.id === rowId);
    if (!record) fail("Assign this item to yourself in a permitted Person field",403);
    return record;
  })();
}
function getRecordByPage(db, userId, pageId) {
  can(db, userId, pageId);
  const row = db.prepare("SELECT * FROM db_rows WHERE page_id=?").get(pageId);
  if (!row) return null;
  can(db, userId, row.database_id);
  return {
    row: readRows(db, userId, row.database_id, { includeArchived: true }).find(
      (r) => r.id === row.id,
    ),
    properties: properties(db, row.database_id),
    database: db
      .prepare("SELECT id,title,icon FROM pages WHERE id=?")
      .get(row.database_id),
    access: getAccess(db, userId, pageId),
  };
}
function validateFilter(node, props, depth = 0) {
  if (depth > 8) fail("Filter nesting is too deep");
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) {
    if (node.length > 100) fail("Too many filters");
    node.forEach((n) => validateFilter(n, props, depth + 1));
    return;
  }
  if (!object(node)) fail("Invalid filter");
  if (node.and && node.or) fail("A filter group must use either and or or");
  if (node.and || node.or) {
    const key = node.and ? "and" : "or";
    if (!Array.isArray(node[key])) fail("Filter group must be an array");
    validateFilter(node[key], props, depth + 1);
    return;
  }
  const id = node.propertyId ?? node.propId;
  if (!props.some((p) => p.id === id)) fail("Unknown filter property");
  const op = filterOp(node);
  const allowed = [
    "contains",
    "does not contain",
    "is",
    "is not",
    "equals",
    "not_equals",
    "is empty",
    "is not empty",
    "is checked",
    "is not checked",
    ">",
    "<",
    "≥",
    "≤",
    "=",
    "≠",
    "is before",
    "is after",
    "before",
    "after",
    "on_or_before",
    "on_or_after",
  ];
  if (!allowed.includes(op)) fail("Invalid filter operator");
}
function matches(row, node) {
  if (!node) return true;
  if (Array.isArray(node)) return node.every((n) => matches(row, n));
  if (node.and) return node.and.every((n) => matches(row, n));
  if (node.or) return node.or.some((n) => matches(row, n));
  const v = row.cells[node.propertyId ?? node.propId];
  const target = node.value;
  const op = filterOp(node);
  const text = (x) =>
    String(object(x) ? (x.start ?? x.label ?? "") : (x ?? "")).toLowerCase();
  const a = text(v),
    b = text(target);
  if (
    [">", "<", "≥", "≤", "=", "≠"].includes(op) &&
    (empty(v) ||
      empty(target) ||
      !Number.isFinite(Number(v)) ||
      !Number.isFinite(Number(target)))
  )
    return false;
  switch (op) {
    case "contains":
      return Array.isArray(v) ? v.includes(target) : a.includes(b);
    case "does not contain":
      return Array.isArray(v) ? !v.includes(target) : !a.includes(b);
    case "is":
    case "equals":
      return Array.isArray(v) ? v.includes(target) : a === b;
    case "is not":
    case "not_equals":
      return Array.isArray(v) ? !v.includes(target) : a !== b;
    case "is empty":
      return empty(v);
    case "is not empty":
      return !empty(v);
    case "is checked":
      return v === true;
    case "is not checked":
      return v !== true;
    case ">":
      return Number(v) > Number(target);
    case "<":
      return Number(v) < Number(target);
    case "≥":
      return Number(v) >= Number(target);
    case "≤":
      return Number(v) <= Number(target);
    case "=":
      return Number(v) === Number(target);
    case "≠":
      return Number(v) !== Number(target);
    case "before":
    case "is before":
      return Date.parse(a) < Date.parse(b);
    case "after":
    case "is after":
      return Date.parse(a) > Date.parse(b);
    case "on_or_before":
      return Date.parse(a) <= Date.parse(b);
    case "on_or_after":
      return Date.parse(a) >= Date.parse(b);
    default:
      return true;
  }
}
function query(db, userId, databaseId, body = {}) {
  let view;
  if (body.viewId) {
    view = db
      .prepare("SELECT * FROM database_views WHERE id=? AND database_id=?")
      .get(body.viewId, databaseId);
    if (!view) fail("View not found", 404);
  }
  const sourceId = view?.source_id || body.sourceId || databaseId;
  if (
    sourceId !== databaseId &&
    !db
      .prepare(
        "SELECT 1 FROM container_sources WHERE container_id=? AND source_id=?",
      )
      .get(databaseId, sourceId)
  )
    fail("Source not linked", 404);
  can(db, userId, sourceId);
  ensureDatabase(db, sourceId);
  const props = properties(db, sourceId);
  const filters = body.filters ?? json(view?.filters, []);
  validateFilter(filters, props);
  const sorts = body.sorts ?? json(view?.sorts, []);
  if (!Array.isArray(sorts) || sorts.length > 20) fail("Invalid sorts");
  for (const s of sorts)
    if (
      !props.some((p) => p.id === (s.propertyId ?? s.propId)) ||
      !["asc", "desc"].includes(s.direction ?? s.dir ?? "asc")
    )
      fail("Invalid sort");
  let rows = readRows(db, userId, sourceId, {
    includeArchived: !!body.includeArchived,
    candidates: require("../db/queryIndex").numericCandidates(filters, props, sourceId, filterOp),
  }).filter((r) => matches(r, filters));
  if (body.search) {
    const q = String(body.search).toLowerCase();
    rows = rows.filter(
      (r) =>
        r.page_title.toLowerCase().includes(q) ||
        Object.values(r.cells).some((v) =>
          JSON.stringify(v)?.toLowerCase().includes(q),
        ),
    );
  }
  const cmp = (a, b, s) => {
    const key = s.propertyId ?? s.propId;
    const av = a.cells[key],
      bv = b.cells[key];
    if (empty(av) && empty(bv)) return 0;
    if (empty(av)) return 1;
    if (empty(bv)) return -1;
    const p = props.find((p) => p.id === key);
    let c =
      p.type === "number"
        ? Number(av) - Number(bv)
        : p.type === "date"
          ? Date.parse(object(av) ? av.start : av) -
            Date.parse(object(bv) ? bv.start : bv)
          : String(av).localeCompare(String(bv), undefined, {
              numeric: true,
              sensitivity: "base",
            });
    return (s.direction ?? s.dir) === "desc" ? -c : c;
  };
  rows.sort((a, b) => {
    for (const s of sorts) {
      const c = cmp(a, b, s);
      if (c) return c;
    }
    return a.position - b.position || a.id.localeCompare(b.id);
  });
  const total = rows.length;
  let offset = 0;
  if (body.cursor) {
    try {
      const cursor = json(
        Buffer.from(String(body.cursor), "base64url").toString(),
      );
      if (
        cursor.source !== sourceId ||
        !Number.isSafeInteger(cursor.offset) ||
        cursor.offset < 0
      )
        fail("Invalid cursor");
      offset = cursor.offset;
    } catch {
      fail("Invalid cursor");
    }
  }
  const requested = body.limit === undefined ? 100 : Number(body.limit);
  if (!Number.isSafeInteger(requested) || requested < 1)
    fail("Invalid page limit");
  const limit = Math.min(500, requested);
  const data = rows.slice(offset, offset + limit);
  const more = offset + limit < total;
  return {
    data,
    properties: props,
    total,
    has_more: more,
    next_cursor: more
      ? Buffer.from(
          JSON.stringify({ source: sourceId, offset: offset + limit }),
        ).toString("base64url")
      : null,
    source_id: sourceId,
  };
}
function viewJSON(v) {
  return {
    ...v,
    type: v.layout,
    config: json(v.config),
    filters: json(v.filters, []),
    sorts: json(v.sorts, []),
  };
}
module.exports = {
  canReadRecordHistory,
  TYPES,
  COMPUTED,
  LAYOUTS,
  AGGREGATES,
  json,
  object,
  fail,
  can,
  ensureDatabase,
  properties,
  propertyConfig,
  addProperty,
  patchProperty,
  deleteProperty,
  validateCells,
  writeCells,
  readRows,
  createRow,
  getRecordByPage,
  query,
  viewJSON,
  aggregate,
  validateFilter,
  cloneTemplateBlocks,
};
