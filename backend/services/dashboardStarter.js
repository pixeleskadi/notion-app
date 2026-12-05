const { v4: uuid } = require("uuid");

function createDashboardStarter(db, pageId) {
  db.prepare("UPDATE pages SET full_width=1 WHERE id=?").run(pageId);
  const content = {
    layout: "dashboard",
    columns: [1, 3.5, 1].map((width) => ({ id: uuid(), width, blocks: [] })),
  };
  db.prepare("INSERT INTO blocks(id,page_id,type,content,position) VALUES(?,?,'columns',?,0)")
    .run(uuid(), pageId, JSON.stringify(content));
}

module.exports = { createDashboardStarter };
