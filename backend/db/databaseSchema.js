function runDatabaseSchema(db) {
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(db_properties)")
      .all()
      .map((c) => c.name),
  );
  if (!columns.has("is_title"))
    db.exec(
      "ALTER TABLE db_properties ADD COLUMN is_title INTEGER NOT NULL DEFAULT 0",
    );
  db.exec(`
    CREATE TABLE IF NOT EXISTS database_sources (id TEXT PRIMARY KEY, page_id TEXT NOT NULL UNIQUE REFERENCES pages(id) ON DELETE CASCADE, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS container_sources (container_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE, source_id TEXT NOT NULL REFERENCES database_sources(id) ON DELETE CASCADE, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(container_id,source_id));
    CREATE TABLE IF NOT EXISTS database_views (id TEXT PRIMARY KEY, database_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE, source_id TEXT NOT NULL REFERENCES database_sources(id) ON DELETE CASCADE, instance_id TEXT NOT NULL DEFAULT 'main', name TEXT NOT NULL, layout TEXT NOT NULL DEFAULT 'table', config TEXT NOT NULL DEFAULT '{}', filters TEXT NOT NULL DEFAULT '[]', sorts TEXT NOT NULL DEFAULT '[]', position INTEGER NOT NULL DEFAULT 0, created_by TEXT REFERENCES users(id), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_database_views_instance ON database_views(database_id,instance_id,position);
    CREATE TABLE IF NOT EXISTS database_templates (id TEXT PRIMARY KEY, database_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT 'Untitled', cells TEXT NOT NULL DEFAULT '{}', blocks TEXT NOT NULL DEFAULT '[]', icon TEXT, created_by TEXT REFERENCES users(id), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS database_forms (id TEXT PRIMARY KEY, database_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE, name TEXT NOT NULL, questions TEXT NOT NULL DEFAULT '[]', is_open INTEGER NOT NULL DEFAULT 1, created_by TEXT REFERENCES users(id), created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS database_form_links (
      form_id TEXT PRIMARY KEY REFERENCES database_forms(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_record_page_identity ON db_rows(page_id);
  `);
  // Idempotent migration: the first legacy property becomes the explicit title.
  const missing = db
    .prepare("SELECT id,title FROM pages WHERE type='database'")
    .all();
  const source = db.prepare(
    "INSERT OR IGNORE INTO database_sources(id,page_id,name) VALUES(?,?,?)",
  );
  const link = db.prepare(
    "INSERT OR IGNORE INTO container_sources(container_id,source_id,position) VALUES(?,?,0)",
  );
  db.transaction(() => {
    for (const page of missing) {
      source.run(page.id, page.id, page.title);
      link.run(page.id, page.id);
      const props = db
        .prepare(
          "SELECT id,is_title,name,type FROM db_properties WHERE database_id=? ORDER BY position,rowid",
        )
        .all(page.id);
      if (!props.some((p) => p.is_title) && props.length)
        db.prepare("UPDATE db_properties SET is_title=1 WHERE id=?").run(
          (
            props.find((p) => p.type === "title") ||
            props.find((p) => p.name === "Name") ||
            props[0]
          ).id,
        );
      props.forEach((p, i) =>
        db
          .prepare("UPDATE db_properties SET position=? WHERE id=?")
          .run(i, p.id),
      );
      const title =
        props.find((p) => p.is_title) ||
        props.find((p) => p.type === "title") ||
        props.find((p) => p.name === "Name") ||
        props[0];
      if (title)
        for (const row of db
          .prepare(
            "SELECT r.id,r.page_id,r.cells,p.title FROM db_rows r JOIN pages p ON p.id=r.page_id WHERE r.database_id=?",
          )
          .all(page.id)) {
          let cells;
          try {
            cells = JSON.parse(row.cells || "{}");
          } catch {
            continue;
          }
          // Recover names written by the old cell endpoint, which failed to update page_id.
          if (
            row.title === "Untitled" &&
            typeof cells[title.id] === "string" &&
            cells[title.id].trim()
          )
            db.prepare("UPDATE pages SET title=? WHERE id=?").run(
              cells[title.id].trim(),
              row.page_id,
            );
        }
    }
  })();
}
module.exports = { runDatabaseSchema };
