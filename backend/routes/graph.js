const express = require("express");
const { getDb } = require("../db/connection");
const { getAccess } = require("../middleware/access");
const { authenticateToken } = require("../middleware/auth");

const router = express.Router();
router.get("/", authenticateToken, (req, res) => {
  const db = getDb();
  const nodes = db.prepare("SELECT id,title,type,icon,parent_id FROM pages WHERE trashed_at IS NULL ORDER BY title COLLATE NOCASE")
    .all().filter((page) => getAccess(db, req.user.id, page.id).canRead);
  const visible = new Set(nodes.map(({ id }) => id));
  const edges = new Map();
  function add(from, to, kind) {
    if (!visible.has(from) || !visible.has(to) || from === to) return;
    edges.set(JSON.stringify([from, to, kind]), { from, to, kind });
  }
  for (const page of nodes) if (page.parent_id) add(page.parent_id, page.id, "contains");
  for (const ref of db.prepare("SELECT source_page_id,target_page_id,kind FROM page_references").iterate())
    add(ref.source_page_id, ref.target_page_id, ref.kind);
  for (const source of db.prepare("SELECT container_id,source_id FROM container_sources").iterate())
    add(source.container_id, source.source_id, "source");
  const relations = db.prepare(`
    SELECT origin.page_id AS origin, target.page_id AS target,
           origin.database_id, target.database_id AS target_database_id
    FROM db_properties AS property
    JOIN db_rows AS origin ON origin.database_id=property.database_id
    JOIN json_each(CASE WHEN json_valid(origin.cells) THEN origin.cells ELSE '{}' END) AS cell ON cell.key=property.id AND cell.type='array'
    JOIN json_each(cell.value) AS related
    JOIN db_rows AS target ON target.id=related.value
    WHERE property.type='relation'
  `);
  for (const row of relations.iterate())
    if (visible.has(row.database_id) && visible.has(row.target_database_id)) add(row.origin, row.target, "relation");
  res.json({ data: { nodes: nodes.map(({parent_id,...page}) => page), edges: [...edges.values()] } });
});
module.exports = router;
