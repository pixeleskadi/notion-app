const { getDb } = require("../db/connection");
const rank = { none: 0, view: 1, comment: 2, edit: 3, content: 3, full: 4 };

function getAccess(db, userId, pageId, options = {}) {
  const page = db.prepare("SELECT * FROM pages WHERE id = ?").get(pageId);
  if (!page)
    return {
      level: "none",
      canRead: false,
      canEdit: false,
      canComment: false,
      canManage: false,
    };
  let level = "none";
  let cursor = page;
  const seen = new Set();
  let blocked = false;
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (cursor.trashed_at && !options.includeTrashed) blocked = true;
    const grant = userId
      ? db
          .prepare(
            "SELECT level FROM page_permissions WHERE page_id = ? AND user_id = ? ORDER BY CASE level WHEN 'full' THEN 4 WHEN 'edit' THEN 3 WHEN 'comment' THEN 2 ELSE 1 END DESC LIMIT 1",
          )
          .get(cursor.id, userId)
      : null;
    const candidate =
      cursor.owner_id === userId
        ? "full"
        : cursor.sharing === "shared" && userId &&
          db.prepare("SELECT COUNT(*) AS count FROM users WHERE id IN (?,?) AND workspace_member=1")
            .get(userId, cursor.owner_id).count === 2
          ? "edit"
          : cursor.sharing === "public"
            ? "view"
            : "none";
    if (rank[candidate] > rank[level]) level = candidate;
    if (grant && rank[grant.level] > rank[level]) level = grant.level;
    if (!cursor.parent_id || cursor.inherit_permissions === 0) break;
    cursor = db
      .prepare("SELECT * FROM pages WHERE id = ?")
      .get(cursor.parent_id);
  }
  if (blocked) level = "none";
  if (level !== "none" && !options.skipRecordPolicy) {
    const cap = require("../services/rowPolicies").restriction(db,userId,pageId,(databaseId) =>
      getAccess(db,userId,databaseId,{...options,skipRecordPolicy:true}));
    if (cap && rank[level] > rank[cap]) level = cap;
  }
  return {
    level,
    canRead: rank[level] >= 1,
    canComment: !!userId && rank[level] >= 2,
    canEdit: !!userId && rank[level] >= 3 && !page.locked,
    canManage: !!userId && rank[level] >= 4,
    page,
  };
}
function requirePageAccess(action = "read", param = "id", options = {}) {
  return (req, res, next) => {
    const access = getAccess(getDb(), req.user?.id, req.params[param], options);
    const key = {
      read: "canRead",
      edit: "canEdit",
      comment: "canComment",
      manage: "canManage",
    }[action];
    if (!access.canRead)
      return res.status(404).json({ error: "Page not found" });
    if (!access[key])
      return res
        .status(403)
        .json({
          error:
            access.page?.locked && action === "edit"
              ? "Page is locked"
              : "Insufficient page permission",
        });
    req.pageAccess = access;
    req.page = access.page;
    next();
  };
}
function publicAccess(access) {
  const { page, ...capabilities } = access;
  return capabilities;
}
module.exports = { getAccess, requirePageAccess, publicAccess, rank };
