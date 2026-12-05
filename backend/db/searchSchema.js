const { blockText } = require("../utils/sanitize");

const specifications = [
  ["pages", "page", "new.id", "NULL", "new.title"],
  ["blocks", "block", "new.page_id", "NULL", "workspace_block_text(new.content)"],
  ["db_rows", "row", "new.page_id", "new.database_id", "workspace_cell_text(new.cells)"],
];

function installSearch(db) {
  db.function("workspace_block_text", { deterministic: true }, (value) => {
    let content = value;
    try { content = JSON.parse(value); } catch {}
    return blockText(content);
  });
  db.function("workspace_cell_text", { deterministic: true }, (value) => {
    try {
      const cells = JSON.parse(value);
      return Object.entries(cells).filter(([key]) => !key.startsWith("__")).map(([, cell]) => JSON.stringify(cell)).join(" ");
    } catch { return ""; }
  });
  db.transaction(() => {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='workspace_search'").get()) return;
    db.exec(`CREATE VIRTUAL TABLE workspace_search USING fts5(
      kind UNINDEXED, item_id UNINDEXED, page_id UNINDEXED, database_id UNINDEXED,
      body, tokenize='unicode61 remove_diacritics 2', prefix='2 3'
    );`);
    for (const [table, kind, page, database, body] of specifications) {
      const insert = `INSERT INTO workspace_search VALUES ('${kind}',new.id,${page},${database},${body});`;
      const remove = `DELETE FROM workspace_search WHERE item_id=old.id AND kind='${kind}';`;
      db.exec(`
        INSERT INTO workspace_search SELECT '${kind}',new.id,${page},${database},${body} FROM ${table} AS new;
        CREATE TRIGGER fts_${table}_insert AFTER INSERT ON ${table} BEGIN ${insert} END;
        CREATE TRIGGER fts_${table}_update AFTER UPDATE ON ${table} BEGIN ${remove} ${insert} END;
        CREATE TRIGGER fts_${table}_delete AFTER DELETE ON ${table} BEGIN ${remove} END;
      `);
    }
  })();
}

module.exports = { installSearch };
