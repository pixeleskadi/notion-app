const express = require("express");
const { v4: uuid } = require("uuid");
const { getDb } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const { requirePageAccess } = require("../middleware/access");
const { sanitizeContent } = require("../utils/sanitize");
const { snapshotPage } = require("./versions");
const { indexReferences } = require("../services/references");
const router = express.Router(),
  db = getDb();
const VALID_TYPES = [
  "text",
  "heading1",
  "heading2",
  "heading3",
  "checklist",
  "toggle",
  "bullet",
  "numbered",
  "image",
  "code",
  "divider",
  "embed",
  "subpage",
  "columns",
  "inline_database",
  "focus_timer",
  "table",
  "quote",
  "callout",
  "equation",
  "toc",
  "file",
  "audio",
  "video",
  "bookmark",
  "breadcrumb",
  "synced",
];
const read = (id) =>
  db
    .prepare("SELECT * FROM blocks WHERE page_id=? ORDER BY position,id")
    .all(id)
    .map((b) => ({ ...b, content: parse(b.content) }));
function parse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
function finish(id) {
  indexReferences(db, id, read(id));
  db.prepare(
    "UPDATE pages SET revision=revision+1,updated_at=? WHERE id=?",
  ).run(new Date().toISOString(), id);
}
function conflict(req, res) {
  if (
    req.body.revision !== undefined &&
    req.body.revision !== req.page.revision
  ) {
    res
      .status(409)
      .json({
        error: "Page changed; reload before editing",
        revision: req.page.revision,
      });
    return true;
  }
  return false;
}
router.use(authenticateToken);
router.get("/:pageId/blocks", requirePageAccess("read", "pageId"), (req, res) =>
  res.json({ data: read(req.params.pageId), revision: req.page.revision }),
);
router.put(
  "/:pageId/blocks/batch",
  requirePageAccess("edit", "pageId"),
  (req, res) => {
    if (conflict(req, res)) return;
    const { pageId } = req.params;
    const blocks = req.body.blocks;
    if (!Array.isArray(blocks) || blocks.length > 5000)
      return res.status(400).json({ error: "Invalid block list" });
    const ids = new Set();
    for (const b of blocks) {
      if (
        !b.id ||
        typeof b.id !== "string" ||
        ids.has(b.id) ||
        !VALID_TYPES.includes(b.type)
      )
        return res.status(400).json({ error: "Invalid block identity/type" });
      ids.add(b.id);
      const other = db
        .prepare("SELECT page_id FROM blocks WHERE id=?")
        .get(b.id);
      if (other && other.page_id !== pageId)
        return res.status(400).json({ error: "Block belongs to another page" });
    }
    for (const b of blocks) {
      if (b.parent_block_id && !ids.has(b.parent_block_id))
        return res.status(400).json({ error: "Missing parent block" });
      const seen = new Set([b.id]);
      let p = b.parent_block_id;
      while (p) {
        if (seen.has(p)) return res.status(400).json({ error: "Block cycle" });
        seen.add(p);
        p = blocks.find((x) => x.id === p)?.parent_block_id;
      }
    }
    db.transaction(() => {
      snapshotPage(pageId, req.user.id);
      db.prepare("DELETE FROM blocks WHERE page_id=?").run(pageId);
      for (const [bIndex, b] of blocks.entries())
        db.prepare(
          "INSERT INTO blocks(id,page_id,type,content,color,position,parent_block_id)VALUES(?,?,?,?,?,?,?)",
        ).run(
          b.id,
          pageId,
          b.type,
          JSON.stringify(sanitizeContent(b.content ?? "")),
          b.color || null,
          bIndex,
          b.parent_block_id || null,
        );
      finish(pageId);
    })();
    res.json({ data: read(pageId), revision: req.page.revision + 1 });
  },
);
router.post(
  "/:pageId/blocks",
  requirePageAccess("edit", "pageId"),
  (req, res) => {
    if (conflict(req, res)) return;
    const { pageId } = req.params,
      { type, content, color, parent_block_id = null } = req.body;
    if (!VALID_TYPES.includes(type))
      return res.status(400).json({ error: "Invalid block type" });
    if (
      parent_block_id &&
      !db
        .prepare("SELECT id FROM blocks WHERE id=? AND page_id=?")
        .get(parent_block_id, pageId)
    )
      return res.status(400).json({ error: "Invalid block parent" });
    const id = uuid();
    db.transaction(() => {
      snapshotPage(pageId, req.user.id);
      const max = db
        .prepare(
          "SELECT COALESCE(MAX(position),-1) AS n FROM blocks WHERE page_id=?",
        )
        .get(pageId).n;
      const position = Number.isInteger(req.body.position)
        ? Math.max(0, Math.min(req.body.position, max + 1))
        : max + 1;
      db.prepare(
        "UPDATE blocks SET position=position+1 WHERE page_id=? AND position>=?",
      ).run(pageId, position);
      db.prepare(
        "INSERT INTO blocks(id,page_id,type,content,color,position,parent_block_id)VALUES(?,?,?,?,?,?,?)",
      ).run(
        id,
        pageId,
        type,
        JSON.stringify(sanitizeContent(content ?? "")),
        color || null,
        position,
        parent_block_id,
      );
      finish(pageId);
    })();
    res
      .status(201)
      .json({
        data: read(pageId).find((b) => b.id === id),
        revision: req.page.revision + 1,
      });
  },
);
router.patch(
  "/:pageId/blocks/:blockId",
  requirePageAccess("edit", "pageId"),
  (req, res) => {
    if (conflict(req, res)) return;
    const { pageId, blockId } = req.params;
    const b = db
      .prepare("SELECT * FROM blocks WHERE id=? AND page_id=?")
      .get(blockId, pageId);
    if (!b) return res.status(404).json({ error: "Block not found" });
    const type = req.body.type ?? b.type;
    if (!VALID_TYPES.includes(type))
      return res.status(400).json({ error: "Invalid block type" });
    db.transaction(() => {
      snapshotPage(pageId, req.user.id);
      db.prepare(
        "UPDATE blocks SET type=?,content=?,color=?,updated_at=? WHERE id=?",
      ).run(
        type,
        req.body.content === undefined
          ? b.content
          : JSON.stringify(sanitizeContent(req.body.content)),
        req.body.color === undefined ? b.color : req.body.color,
        new Date().toISOString(),
        blockId,
      );
      finish(pageId);
    })();
    res.json({
      data: read(pageId).find((b) => b.id === blockId),
      revision: req.page.revision + 1,
    });
  },
);
router.delete(
  "/:pageId/blocks/:blockId",
  requirePageAccess("edit", "pageId"),
  (req, res) => {
    const { pageId, blockId } = req.params;
    const all = read(pageId);
    if (!all.some((b) => b.id === blockId))
      return res.status(404).json({ error: "Block not found" });
    const ids = new Set([blockId]);
    let old;
    do {
      old = ids.size;
      all
        .filter((b) => ids.has(b.parent_block_id))
        .forEach((b) => ids.add(b.id));
    } while (old !== ids.size);
    db.transaction(() => {
      snapshotPage(pageId, req.user.id);
      ids.forEach((id) =>
        db
          .prepare("DELETE FROM blocks WHERE id=? AND page_id=?")
          .run(id, pageId),
      );
      finish(pageId);
    })();
    res.status(204).send();
  },
);
router.put(
  "/:pageId/blocks/reorder",
  requirePageAccess("edit", "pageId"),
  (req, res) => {
    const { pageId } = req.params,
      { orderedIds } = req.body;
    const existing = read(pageId);
    if (
      !Array.isArray(orderedIds) ||
      orderedIds.length !== existing.length ||
      new Set(orderedIds).size !== existing.length ||
      orderedIds.some((id) => !existing.some((b) => b.id === id))
    )
      return res
        .status(400)
        .json({ error: "Reorder must contain every block exactly once" });
    db.transaction(() => {
      snapshotPage(pageId, req.user.id);
      orderedIds.forEach((id, i) =>
        db
          .prepare("UPDATE blocks SET position=? WHERE id=? AND page_id=?")
          .run(i, id, pageId),
      );
      finish(pageId);
    })();
    res.json({ data: read(pageId) });
  },
);
module.exports = router;
