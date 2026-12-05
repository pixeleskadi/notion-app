const express = require("express");
const { v4: uuid } = require("uuid");
const { getDb } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const { requirePageAccess, getAccess } = require("../middleware/access");
const router = express.Router(),
  db = getDb();
router.use(authenticateToken);
const read = (id) =>
  db
    .prepare(
      "SELECT c.*,u.username FROM comments c JOIN users u ON u.id=c.user_id WHERE c.page_id=? ORDER BY c.created_at,c.id",
    )
    .all(id)
    .map((c) => ({ ...c, reactions: JSON.parse(c.reactions || "{}") }));
router.get("/:id/comments", requirePageAccess("read"), (req, res) =>
  res.json({ data: read(req.params.id) }),
);
router.post("/:id/comments", requirePageAccess("comment"), (req, res) => {
  const { content, parent_id = null, block_id = null, selected_text = null } = req.body;
  if (typeof content !== "string" || !content.trim() || content.length > 5000)
    return res
      .status(400)
      .json({ error: "Comment must contain 1–5000 characters" });
  if (
    parent_id &&
    !db
      .prepare("SELECT id FROM comments WHERE id=? AND page_id=?")
      .get(parent_id, req.params.id)
  )
    return res.status(400).json({ error: "Invalid reply target" });
  if (
    block_id &&
    !db
      .prepare("SELECT id FROM blocks WHERE id=? AND page_id=?")
      .get(block_id, req.params.id)
  )
    return res.status(400).json({ error: "Invalid block" });
  if (selected_text !== null && (!block_id || typeof selected_text !== "string" || !selected_text.trim() || selected_text.length > 1000))
    return res.status(400).json({error:"Select 1–1000 characters in a block"});
  const id = uuid();
  db.transaction(() => {
    db.prepare("INSERT INTO comments(id,page_id,user_id,content,parent_id,block_id,selected_text) VALUES(?,?,?,?,?,?,?)")
      .run(id,req.params.id,req.user.id,content.trim(),parent_id,block_id,selected_text?.trim() ?? null);
    const replyTo = parent_id && db.prepare("SELECT user_id FROM comments WHERE id=?").get(parent_id)?.user_id;
    for (const recipient of new Set([replyTo,req.page.owner_id])) {
      if (recipient && recipient!==req.user.id && getAccess(db,recipient,req.params.id).canRead)
        require("../services/jobs").notify(db, recipient, req.params.id, parent_id ? "New reply on a workspace page" : "New comment on your page");
    }
  })();
  res.status(201).json({ data: read(req.params.id).find((c) => c.id === id) });
});
router.patch(
  "/:id/comments/:commentId",
  requirePageAccess("comment"),
  (req, res) => {
    const c = db
      .prepare("SELECT * FROM comments WHERE id=? AND page_id=?")
      .get(req.params.commentId, req.params.id);
    if (!c) return res.status(404).json({ error: "Comment not found" });
    if (req.body.content !== undefined) {
      if (c.user_id !== req.user.id)
        return res
          .status(403)
          .json({ error: "Only the author can edit this comment" });
      if (
        typeof req.body.content !== "string" ||
        !req.body.content.trim() ||
        req.body.content.length > 5000
      )
        return res.status(400).json({ error: "Invalid comment" });
      db.prepare("UPDATE comments SET content=?,updated_at=? WHERE id=?").run(
        req.body.content.trim(),
        new Date().toISOString(),
        c.id,
      );
    }
    if (req.body.resolved !== undefined)
      db.prepare("UPDATE comments SET resolved_at=? WHERE id=?").run(
        req.body.resolved ? new Date().toISOString() : null,
        c.id,
      );
    if (req.body.reaction) {
      const emoji = String(req.body.reaction).slice(0, 16);
      const r = JSON.parse(c.reactions || "{}");
      const users = new Set(r[emoji] || []);
      if (users.has(req.user.id)) users.delete(req.user.id);
      else users.add(req.user.id);
      r[emoji] = [...users];
      db.prepare("UPDATE comments SET reactions=? WHERE id=?").run(
        JSON.stringify(r),
        c.id,
      );
    }
    res.json({ data: read(req.params.id).find((x) => x.id === c.id) });
  },
);
router.delete(
  "/:id/comments/:commentId",
  requirePageAccess("comment"),
  (req, res) => {
    const c = db
      .prepare("SELECT * FROM comments WHERE id=? AND page_id=?")
      .get(req.params.commentId, req.params.id);
    if (!c) return res.status(404).json({ error: "Comment not found" });
    if (
      c.user_id !== req.user.id &&
      !getAccess(db, req.user.id, req.params.id).canManage
    )
      return res.status(403).json({ error: "Cannot delete this comment" });
    db.prepare("UPDATE comments SET content=? WHERE id=?").run(
      "[Deleted comment]",
      c.id,
    );
    res.status(204).send();
  },
);
module.exports = router;
