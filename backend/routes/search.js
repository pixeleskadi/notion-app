const express = require("express");
const { getDb } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const { getAccess } = require("../middleware/access");

const router = express.Router();
router.get("/", authenticateToken, (req, res) => {
  const db = getDb();
  const search = String(req.query.q || "").trim().slice(0, 300);
  const terms = search.match(/[\p{L}\p{N}]+/gu)?.slice(0, 16);
  const data = { pages: [], blocks: [], rows: [] };
  if (!terms?.length) return res.json({ data });
  const match = req.query.phrase === "true"
    ? '"' + terms.join(" ") + '"'
    : terms.map((term) => '"' + term + '"*').join(" AND ");
  const filters = ["workspace_search MATCH ?", "p.trashed_at IS NULL"];
  const parameters = [match];
  for (const [key, column, operator] of [
    ["creator", "p.owner_id", "="], ["after", "p.updated_at", ">="],
    ["before", "p.updated_at", "<"], ["type", "p.type", "="],
  ]) {
    if (typeof req.query[key] !== "string" || !req.query[key]) continue;
    filters.push(`${column} ${operator} ?`);
    parameters.push(req.query[key]);
  }
  if (req.query.titleOnly === "true") filters.push("workspace_search.kind='page'");
  const query = db.prepare(`
    SELECT workspace_search.kind, workspace_search.item_id, workspace_search.database_id,
      p.id AS page_id, p.title, p.type, p.icon, d.title AS database_title, d.icon AS database_icon,
      snippet(workspace_search,4,'','','…',24) AS excerpt
    FROM workspace_search JOIN pages p ON p.id=workspace_search.page_id
    LEFT JOIN pages d ON d.id=workspace_search.database_id
    WHERE ${filters.join(" AND ")}
    ORDER BY ${req.query.sort === "updated" ? "p.updated_at DESC," : ""} rank,p.id
  `);
  const visible = new Map();
  const canRead = (id) => {
    if (!visible.has(id)) visible.set(id, getAccess(db, req.user.id, id).canRead);
    return visible.get(id);
  };
  for (const item of query.iterate(...parameters)) {
    if (!canRead(item.page_id) || (item.database_id && !canRead(item.database_id))) continue;
    if (item.kind === "page" && data.pages.length < 50) data.pages.push({ id: item.page_id, title: item.title, icon: item.icon, type: item.type });
    if (item.kind === "block" && data.blocks.length < 50) data.blocks.push({ id: item.item_id, pageId: item.page_id, pageTitle: item.title, pageType: item.type, pageIcon: item.icon, snippet: item.excerpt });
    if (item.kind === "row" && data.rows.length < 50) data.rows.push({ rowId: item.item_id, pageId: item.page_id, rowTitle: item.title, rowIcon: item.icon, databaseId: item.database_id, databaseTitle: item.database_title, databaseIcon: item.database_icon, propertyName: "Property", snippet: item.excerpt });
    if (data.pages.length === 50 && (req.query.titleOnly === "true" || (data.blocks.length === 50 && data.rows.length === 50))) break;
  }
  res.json({ data });
});
module.exports = router;
