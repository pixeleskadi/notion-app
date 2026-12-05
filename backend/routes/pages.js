const express = require("express");
const { v4: uuid } = require("uuid");
const { getDb, dataDir } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const {
  getAccess,
  requirePageAccess,
  publicAccess,
} = require("../middleware/access");
const { safeUrl } = require("../utils/sanitize");
const { snapshotPage } = require("./versions");
const { createDashboardStarter } = require("../services/dashboardStarter");
const router = express.Router();
const db = getDb();
const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
};
function response(page, userId) {
  return { ...page, access: publicAccess(getAccess(db, userId, page.id)) };
}
function descendants(id) {
  const ids = new Set();
  const queue = [id];
  while (queue.length) {
    const x = queue.shift();
    if (ids.has(x)) continue;
    ids.add(x);
    queue.push(
      ...db
        .prepare("SELECT id FROM pages WHERE parent_id=?")
        .all(x)
        .map((p) => p.id),
    );
  }
  return [...ids];
}
router.use(authenticateToken);
router.get("/", (req, res) =>
  res.json({
    data: db
      .prepare(
        "SELECT * FROM pages WHERE trashed_at IS NULL ORDER BY created_at,id",
      )
      .all()
      .filter((p) => getAccess(db, req.user.id, p.id).canRead)
      .map((p) => response(p, req.user.id)),
  }),
);
router.get("/trash", (req, res) =>
  res.json({
    data: db
      .prepare(
        "SELECT * FROM pages WHERE trashed_at IS NOT NULL ORDER BY trashed_at DESC",
      )
      .all()
      .filter(
        (p) =>
          getAccess(db, req.user.id, p.id, { includeTrashed: true }).canManage,
      ),
  }),
);
router.post("/", (req, res) => {
  const {
    title = "Untitled",
    type = "page",
    parent_id = null,
    icon = null,
    template,
  } = req.body;
  if (typeof title !== "string" || !["page", "database"].includes(type))
    return res.status(400).json({ error: "Invalid page" });
  if (template !== undefined && (template !== "dashboard" || type !== "page"))
    return res.status(400).json({ error: "Invalid page template" });
  if (parent_id && !getAccess(db, req.user.id, parent_id).canEdit)
    return res.status(403).json({ error: "Cannot create a page here" });
  if (
    parent_id &&
    db.prepare("SELECT type FROM pages WHERE id=?").get(parent_id)?.type ===
      "database"
  )
    return res
      .status(400)
      .json({ error: "Create database items through the database New action" });
  const insertPage = (name, pageType, parent, pageIcon) => {
    const pageId = uuid();
    db.prepare(
      "INSERT INTO pages(id,title,type,parent_id,owner_id,icon)VALUES(?,?,?,?,?,?)",
    ).run(pageId, name, pageType, parent, req.user.id, pageIcon);
    if (pageType === "database") {
      db.prepare(
        "INSERT INTO db_properties(id,database_id,name,type,config,position,is_title)VALUES(?,?,'Name','text','{}',0,1)",
      ).run(uuid(), pageId);
      db.prepare(
        "INSERT INTO database_sources(id,page_id,name)VALUES(?,?,?)",
      ).run(pageId, pageId, name);
      db.prepare(
        "INSERT INTO container_sources(container_id,source_id)VALUES(?,?)",
      ).run(pageId, pageId);
    }
    return pageId;
  };
  const id = db.transaction(() => {
    const pageId = insertPage(title.trim() || "Untitled", type, parent_id, icon);
    if (template === "dashboard") createDashboardStarter(db, pageId);
    return pageId;
  })();
  res
    .status(201)
    .json({
      data: response(
        db.prepare("SELECT * FROM pages WHERE id=?").get(id),
        req.user.id,
      ),
    });
});
router.get("/:id/access", requirePageAccess("read"), (req, res) =>
  res.json({ data: publicAccess(req.pageAccess) }),
);
router.get("/:id/backlinks", requirePageAccess("read"), (req, res) =>
  res.json({
    data: db
      .prepare(
        "SELECT DISTINCT p.id,p.title,p.icon,p.type,r.source_block_id,r.kind FROM page_references r JOIN pages p ON p.id=r.source_page_id WHERE r.target_page_id=?",
      )
      .all(req.params.id)
      .filter((p) => getAccess(db, req.user.id, p.id).canRead),
  }),
);
router.get("/:id", requirePageAccess("read"), (req, res) =>
  res.json({ data: response(req.page, req.user.id) }),
);
router.patch("/:id", requirePageAccess("read"), (req, res) => {
  const id = req.params.id,
    current = req.page,
    a = req.pageAccess,
    body = req.body;
  const manageFields = ["sharing", "inherit_permissions", "locked"];
  const contentFields = [
    "title",
    "icon",
    "cover_url",
    "full_width",
    "font",
    "small_text",
    "cover_position",
    "parent_id",
    "archived_at",
  ];
  if (manageFields.some((k) => body[k] !== undefined) && !a.canManage)
    return res.status(403).json({ error: "Full access is required" });
  if (contentFields.some((k) => body[k] !== undefined) && !a.canEdit)
    return res
      .status(403)
      .json({
        error: current.locked ? "Unlock this page first" : "Cannot edit page",
      });
  if (body.revision !== undefined && body.revision !== current.revision)
    return res
      .status(409)
      .json({
        error: "This page changed. Reload before saving.",
        data: response(current, req.user.id),
      });
  if (
    body.sharing !== undefined &&
    !["private", "shared", "public"].includes(body.sharing)
  )
    return res.status(400).json({ error: "Invalid sharing" });
  if (
    body.font !== undefined &&
    !["default", "serif", "mono"].includes(body.font)
  )
    return res.status(400).json({ error: "Invalid font" });
  if (body.parent_id !== undefined && body.parent_id !== current.parent_id) {
    if (db.prepare("SELECT id FROM db_rows WHERE page_id=?").get(id))
      return res
        .status(400)
        .json({ error: "Database items must remain in their source" });
    if (
      body.parent_id &&
      (descendants(id).includes(body.parent_id) ||
        !getAccess(db, req.user.id, body.parent_id).canEdit)
    )
      return res.status(400).json({ error: "Invalid destination" });
    if (
      body.parent_id &&
      db.prepare("SELECT type FROM pages WHERE id=?").get(body.parent_id)
        ?.type === "database"
    )
      return res.status(400).json({ error: "Use database item creation" });
  }
  const values = {};
  for (const k of [...contentFields, ...manageFields])
    if (body[k] !== undefined) values[k] = body[k];
  if ("title" in values) {
    if (typeof values.title !== "string")
      return res.status(400).json({ error: "Invalid title" });
    values.title = values.title.trim().slice(0, 1000) || "Untitled";
  }
  if ("cover_url" in values) values.cover_url = safeUrl(values.cover_url);
  for (const k of ["full_width", "small_text", "locked", "inherit_permissions"])
    if (k in values) values[k] = values[k] ? 1 : 0;
  if ("cover_position" in values)
    values.cover_position = Math.max(
      0,
      Math.min(100, Number(values.cover_position) || 50),
    );
  if ("archived_at" in values)
    values.archived_at = values.archived_at ? new Date().toISOString() : null;
  if (!Object.keys(values).length)
    return res.status(400).json({ error: "No valid fields" });
  db.transaction(() => {
    snapshotPage(id, req.user.id);
    const keys = Object.keys(values);
    db.prepare(
      `UPDATE pages SET ${keys.map((k) => `${k}=?`).join(",")},updated_at=?,revision=revision+1 WHERE id=?`,
    ).run(...keys.map((k) => values[k]), new Date().toISOString(), id);
    if (values.title) {
      const row = db.prepare("SELECT * FROM db_rows WHERE page_id=?").get(id);
      if (row) {
        const p = db
          .prepare(
            "SELECT id FROM db_properties WHERE database_id=? AND is_title=1",
          )
          .get(row.database_id);
        if (p)
          db.prepare("UPDATE db_rows SET cells=?,updated_at=? WHERE id=?").run(
            JSON.stringify({ ...parse(row.cells), [p.id]: values.title }),
            new Date().toISOString(),
            row.id,
          );
      }
    }
  })();
  res.json({
    data: response(
      db.prepare("SELECT * FROM pages WHERE id=?").get(id),
      req.user.id,
    ),
  });
});
router.delete("/:id", requirePageAccess("manage"), (req, res) => {
  const ids = descendants(req.params.id);
  if (ids.some((id) => !getAccess(db, req.user.id, id).canManage))
    return res
      .status(403)
      .json({ error: "Some child pages cannot be trashed" });
  const now = new Date().toISOString();
  db.transaction(() =>
    ids.forEach((id) =>
      db
        .prepare("UPDATE pages SET trashed_at=?,revision=revision+1 WHERE id=?")
        .run(now, id),
    ),
  )();
  res.status(204).send();
});
router.post(
  "/:id/restore",
  requirePageAccess("manage", "id", { includeTrashed: true }),
  (req, res) => {
    const page = req.page;
    if (
      page.parent_id &&
      db.prepare("SELECT trashed_at FROM pages WHERE id=?").get(page.parent_id)
        ?.trashed_at
    )
      return res.status(400).json({ error: "Restore the parent page first" });
    const ids = descendants(page.id);
    db.transaction(() =>
      ids
        .filter(
          (id) =>
            db.prepare("SELECT trashed_at FROM pages WHERE id=?").get(id)
              ?.trashed_at === page.trashed_at,
        )
        .forEach((id) =>
          db
            .prepare(
              "UPDATE pages SET trashed_at=NULL,revision=revision+1 WHERE id=?",
            )
            .run(id),
        ),
    )();
    res.json({
      data: response(
        db.prepare("SELECT * FROM pages WHERE id=?").get(page.id),
        req.user.id,
      ),
    });
  },
);
router.post("/:id/duplicate", requirePageAccess("read"), (req, res) => {
  const { workspaceArchive } = require("../services/workspaceArchive");
  const { importArchive } = require("../services/importService");
  const root = req.page;
  const selection = new Set();
  const queue = [root.id];
  const children = db.prepare("SELECT id FROM pages WHERE parent_id=?");
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (selection.has(id) || !getAccess(db, req.user.id, id).canRead) continue;
    selection.add(id);
    if (selection.size > 5000) return res.status(400).json({error:"Duplicate a smaller subtree"});
    if (req.body?.includeChildren !== false || root.type === "database") queue.push(...children.all(id).map(child => child.id));
  }
  const archive = workspaceArchive(db, dataDir, req.user.id, {selection, duplicateRoot:root.id});
  const result = importArchive(db, req.user.id, archive, dataDir, {rootId:root.id});
  res.status(201).json({
    data: response(db.prepare("SELECT * FROM pages WHERE id=?").get(result.rootId), req.user.id),
    warnings: result.warnings,
  });
});
module.exports = router;
