function indexReferences(db, pageId, blocks) {
  const refs = [];
  function walk(value, blockId) {
    if (typeof value === "string") {
      for (const m of value.matchAll(
        /<page-link\b[^>]*\bpageid=["']([^"']+)["']/gi,
      ))
        refs.push([blockId, m[1], "mention"]);
    } else if (Array.isArray(value)) value.forEach((v) => walk(v, blockId));
    else if (value && typeof value === "object") {
      if (value.pageId || value.subPageId)
        refs.push([blockId, value.pageId || value.subPageId, "page"]);
      if (value.databaseId) refs.push([blockId, value.databaseId, "database"]);
      if (value.sourcePageId)
        refs.push([blockId, value.sourcePageId, "synced"]);
      Object.values(value).forEach((v) => walk(v, blockId));
    }
  }
  for (const b of blocks) {
    let v = b.content;
    try {
      v = JSON.parse(v);
    } catch {}
    walk(v, b.id);
  }
  db.prepare("DELETE FROM page_references WHERE source_page_id=?").run(pageId);
  const insert = db.prepare(
    "INSERT OR IGNORE INTO page_references(source_page_id,source_block_id,target_page_id,kind) VALUES(?,?,?,?)",
  );
  for (const [b, t, k] of refs)
    if (db.prepare("SELECT id FROM pages WHERE id=?").get(t))
      insert.run(pageId, b, t, k);
}
module.exports = { indexReferences };
