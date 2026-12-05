const { randomUUID } = require("node:crypto");
const { getAccess } = require("../middleware/access");
const service = require("./databaseService");
const cadence = { daily: 86400000, weekly: 7 * 86400000 };

function installJobs(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_reminders (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      page_id TEXT REFERENCES pages(id) ON DELETE CASCADE, content TEXT NOT NULL,due_at TEXT NOT NULL,
      delivered_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_due_reminders ON workspace_reminders(due_at) WHERE delivered_at IS NULL;
    CREATE TABLE IF NOT EXISTS database_jobs (
      id TEXT PRIMARY KEY, database_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, kind TEXT NOT NULL,
      config TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, due_at TEXT,
      cursor INTEGER NOT NULL DEFAULT 0, last_run TEXT, error TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_database_jobs ON database_jobs(database_id,active);
  `);
}
function notify(db, userId, pageId, content, id = randomUUID()) {
  db.prepare("INSERT OR IGNORE INTO notifications(id,user_id,page_id,content) VALUES(?,?,?,?)").run(id,userId,pageId,content);
}
function scheduleJob(db, userId, databaseId, input) {
  const { name, kind, config } = input ?? {};
  if (typeof name !== "string" || !name.trim() || name.length > 120 || !service.object(config))
    service.fail("Enter a name and job settings");
  let due = null, settings;
  if (kind === "template") {
    const template = db.prepare("SELECT id FROM database_templates WHERE id=? AND database_id=?").get(config.templateId,databaseId);
    const start = new Date(config.start);
    if (!template || !Object.hasOwn(cadence,config.interval) || !Number.isFinite(start.getTime()) || start.getTime() < Date.now() - 60000)
      service.fail("Choose a template, interval and future start date");
    settings = {templateId:template.id,interval:config.interval};
    due = start.toISOString();
  } else if (kind === "record") {
    const properties = service.properties(db,databaseId);
    const trigger = properties.find((prop) => prop.id === config.triggerProperty && !service.COMPUTED.has(prop.type));
    const action = properties.find((prop) => prop.id === config.actionProperty && !service.COMPUTED.has(prop.type));
    if (!trigger || !action || trigger.id === action.id || [trigger,action].some((prop) => ["relation","files","person"].includes(prop.type)))
      service.fail("Choose two different writable properties without external references");
    if (!Object.hasOwn(config,"equals") || !Object.hasOwn(config,"set")) service.fail("Enter a condition and a value to set");
    settings = {
      triggerProperty:trigger.id,
      actionProperty:action.id,
      equals:service.validateCells(db,userId,databaseId,{[trigger.id]:config.equals})[trigger.id],
      set:service.validateCells(db,userId,databaseId,{[action.id]:config.set})[action.id],
    };
  } else service.fail("Unknown job type");
  const id = randomUUID();
  const cursor = db.prepare("SELECT COALESCE(MAX(id),0) AS id FROM database_history").get().id;
  db.prepare("INSERT INTO database_jobs(id,database_id,owner_id,name,kind,config,due_at,cursor) VALUES(?,?,?,?,?,?,?,?)")
    .run(id,databaseId,userId,name.trim(),kind,JSON.stringify(settings),due,cursor);
  return id;
}
function runJobs(db, now = new Date()) {
  const time = now.toISOString();
  const equals = (a,b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  db.transaction(() => {
    for (const reminder of db.prepare("SELECT * FROM workspace_reminders WHERE delivered_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 100").all(time)) {
      if (!reminder.page_id || getAccess(db,reminder.user_id,reminder.page_id).canRead)
        notify(db,reminder.user_id,reminder.page_id,reminder.content,reminder.id);
      db.prepare("UPDATE workspace_reminders SET delivered_at=? WHERE id=?").run(time,reminder.id);
    }
  })();
  const highWater = db.prepare("SELECT COALESCE(MAX(id),0) AS id FROM database_history").get().id;
  for (const job of db.prepare("SELECT * FROM database_jobs WHERE active=1 AND (kind='record' OR due_at<=?) ORDER BY last_run,date(due_at)").all(time)) {
    try {
      if (!getAccess(db,job.owner_id,job.database_id).canEdit) service.fail("Creator can no longer edit the source");
      const rule = service.json(job.config);
      db.transaction(() => {
        if (job.kind === "template") {
          service.createRow(db,job.owner_id,job.database_id,{templateId:rule.templateId});
          const period = cadence[rule.interval];
          const due = Date.parse(job.due_at);
          const next = due + (1 + Math.max(0,Math.floor((now.getTime()-due)/period)))*period;
          db.prepare("UPDATE database_jobs SET due_at=?,last_run=?,error=NULL WHERE id=?").run(new Date(next).toISOString(),time,job.id);
          return;
        }
        const events = db.prepare(`
          SELECT id,entity_id,page_id,previous,current FROM database_history
          WHERE database_id=? AND kind='record' AND id>? AND id<=? AND current IS NOT NULL ORDER BY id LIMIT 100
        `).all(job.database_id,job.cursor,highWater);
        let cursor = job.cursor;
        for (const event of events) {
          cursor = event.id;
          const previous = service.json(service.json(event.previous)?.cells);
          const after = service.json(service.json(event.current)?.cells);
          // Rule-generated changes should not cascade into other rules.
          if (after.__jobOrigin || equals(previous[rule.triggerProperty],after[rule.triggerProperty]) ||
            !equals(after[rule.triggerProperty],rule.equals) || !getAccess(db,job.owner_id,event.page_id).canEdit) continue;
          const live = service.json(db.prepare("SELECT cells FROM db_rows WHERE id=?").get(event.entity_id)?.cells);
          if (!equals(live[rule.triggerProperty],rule.equals) || equals(live[rule.actionProperty],rule.set)) continue;
          service.writeCells(db,job.owner_id,job.database_id,event.entity_id,{[rule.actionProperty]:rule.set},{jobOrigin:job.id});
        }
        db.prepare("UPDATE database_jobs SET cursor=?,last_run=?,error=NULL WHERE id=?").run(events.length<100 ? highWater : cursor,time,job.id);
      })();
    } catch(e) {
      db.prepare("UPDATE database_jobs SET active=0,error=?,last_run=? WHERE id=?").run(String(e.message).slice(0,300),time,job.id);
    }
  }
}
module.exports = { installJobs, runJobs, scheduleJob, notify };
