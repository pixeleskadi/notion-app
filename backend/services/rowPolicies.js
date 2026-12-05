function installRowPolicies(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS database_row_policy (
    database_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
    rules TEXT NOT NULL
  );`);
}
function recordPolicy(db, pageId) {
  return db.prepare(`
    WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id,parent_id FROM pages WHERE id=?
      UNION
      SELECT p.id,p.parent_id FROM pages p JOIN ancestors a ON p.id=a.parent_id
    )
    SELECT r.database_id,r.cells,p.rules FROM ancestors a
    JOIN db_rows r ON r.page_id=a.id
    JOIN database_row_policy p ON p.database_id=r.database_id
    LIMIT 1
  `).get(pageId);
}
function restriction(db, userId, pageId, access) {
  if (!db.prepare("SELECT 1 FROM database_row_policy LIMIT 1").get()) return null;
  const record = recordPolicy(db,pageId);
  if (!record) return null;
  if (!userId) return "none";
  if (access(record.database_id).canManage) return null;
  const rules = JSON.parse(record.rules);
  let cells;
  try { cells = JSON.parse(record.cells); } catch { return "none"; }
  const properties = db.prepare("SELECT id FROM db_properties WHERE database_id=? AND type='person'").all(record.database_id);
  const ids = new Set(properties.map((property) => property.id));
  const matched = rules.filter((rule) => ids.has(rule.propertyId) &&
    Array.isArray(cells[rule.propertyId]) && cells[rule.propertyId].includes(userId));
  if (matched.some((rule) => rule.level==="edit")) return null;
  if (matched.some((rule) => rule.level==="view")) return "view";
  return "none";
}
module.exports = { installRowPolicies, restriction };
