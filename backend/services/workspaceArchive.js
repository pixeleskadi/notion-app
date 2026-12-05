const { getAccess } = require("../middleware/access");
const { blockText } = require("../utils/sanitize");
const AdmZip = require("adm-zip");
const fs = require("fs");
const path = require("path");
function workspaceArchive(db, dataDir, userId, { selection, duplicateRoot } = {}) {
  const pages = db
    .prepare("SELECT * FROM pages ORDER BY created_at")
    .all()
    .filter(
      (p) => (!selection || selection.has(p.id)) && getAccess(db, userId, p.id, { includeTrashed: !selection }).canRead,
    );
  const root = pages.find((p) => p.id === duplicateRoot);
  if (root) root.title += " (copy)";
  const ids = new Set(pages.map((p) => p.id));
  const blocks = db
    .prepare("SELECT * FROM blocks ORDER BY position,id")
    .all()
    .filter((b) => ids.has(b.page_id));
  const sources = db
    .prepare("SELECT * FROM database_sources")
    .all()
    .filter((s) => ids.has(s.page_id));
  const sourceIds = new Set(sources.map((s) => s.id));
  const assets = db
    .prepare("SELECT * FROM assets")
    .all()
    .filter(
      (a) => (!selection && a.owner_id === userId) || (a.page_id && ids.has(a.page_id)),
    );
  const withoutCreator = ({ created_by, ...record }) => record;
  const archive = {
    format: "personal-workspace-v1",
    exportedAt: new Date().toISOString(),
    pages: pages.map(({ owner_id, ...p }) => p),
    blocks,
    sources,
    container_sources: db
      .prepare("SELECT * FROM container_sources")
      .all()
      .filter((s) => ids.has(s.container_id) && sourceIds.has(s.source_id)),
    properties: db
      .prepare("SELECT * FROM db_properties")
      .all()
      .filter((p) => ids.has(p.database_id)),
    rows: db
      .prepare("SELECT * FROM db_rows")
      .all()
      .filter((r) => ids.has(r.page_id) && ids.has(r.database_id)),
    views: db
      .prepare("SELECT * FROM database_views")
      .all()
      .filter((v) => ids.has(v.database_id) && sourceIds.has(v.source_id))
      .map(withoutCreator),
    templates: db
      .prepare("SELECT * FROM database_templates")
      .all()
      .filter((t) => ids.has(t.database_id))
      .map(withoutCreator),
    forms: db
      .prepare("SELECT * FROM database_forms")
      .all()
      .filter((f) => ids.has(f.database_id))
      .map(withoutCreator),
    assets: assets.map(({ owner_id, ...a }) => a),
    comments: selection ? [] : db
      .prepare(
        "SELECT c.*,u.username AS author FROM comments c JOIN users u ON u.id=c.user_id",
      )
      .all()
      .filter((c) => ids.has(c.page_id))
      .map(({ user_id, ...c }) => c),
  };
  const zip = new AdmZip();
  zip.addFile("workspace.json", Buffer.from(JSON.stringify(archive, null, 2)));
  for (const p of selection ? [] : pages) {
    const text = blocks
      .filter((b) => b.page_id === p.id)
      .map((b) => {
        let c;
        try {
          c = JSON.parse(b.content);
        } catch {
          c = b.content;
        }
        return blockText(c);
      })
      .join("\n\n");
    zip.addFile(
      `pages/${p.id}.md`,
      Buffer.from("# " + p.title + "\n\n" + text),
    );
  }
  for (const a of assets) {
    if (!/^[a-z0-9-]+\.[a-z0-9]{1,8}$/i.test(a.filename)) continue;
    const file = path.join(dataDir, "images", a.filename);
    if (fs.existsSync(file))
      zip.addFile("images/" + a.filename, fs.readFileSync(file));
  }
  return zip.toBuffer();
}
module.exports = { workspaceArchive };
