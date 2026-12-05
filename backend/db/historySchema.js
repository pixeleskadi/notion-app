const propertyFields = ["id", "database_id", "name", "type", "config", "position", "is_title"];
const rowFields = ["id", "database_id", "page_id", "cells"];
function installHistory(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS database_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      database_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      entity_id TEXT NOT NULL,
      page_id TEXT,
      kind TEXT NOT NULL,
      previous TEXT,
      current TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_db_history_source ON database_history(database_id,id DESC);
    CREATE INDEX IF NOT EXISTS idx_db_history_record ON database_history(database_id,entity_id,id DESC);
  `);
  for (const [table, kind, fields] of [["db_properties", "property", propertyFields], ["db_rows", "record", rowFields]]) {
    const expr = (prefix) => `json_object(${fields.map((field) => `'${field}',${prefix}.${field}`).join(",")})`;
    for (const [operation, prefix, previous, current] of [
      ["INSERT", "new", "NULL", expr("new")],
      ["UPDATE", "new", expr("old"), expr("new")],
      ["DELETE", "old", expr("old"), "NULL"],
    ]) {
      const condition = operation === "UPDATE" ? `WHEN ${previous} IS NOT ${current}` : "";
      const page = kind === "record" ? `${prefix}.page_id` : "NULL";
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS history_${table}_${operation} AFTER ${operation} ON ${table}
        ${condition} BEGIN
          INSERT INTO database_history(database_id,entity_id,page_id,kind,previous,current)
          SELECT ${prefix}.database_id,${prefix}.id,${page},'${kind}',${previous},${current}
          WHERE EXISTS(SELECT 1 FROM pages WHERE id=${prefix}.database_id);
        END;
      `);
    }
  }
}
module.exports = { installHistory };
