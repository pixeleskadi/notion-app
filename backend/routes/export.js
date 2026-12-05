const express = require("express");
const { getDb, dataDir } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const { workspaceArchive } = require("../services/workspaceArchive");
const router = express.Router();
const { requirePageAccess } = require("../middleware/access");
router.get("/workspace", authenticateToken, (req, res) => {
  res.attachment("personal-workspace.zip").type("application/zip")
    .send(workspaceArchive(getDb(), dataDir, req.user.id));
});
router.get("/page/:id/:format", authenticateToken, requirePageAccess("read"), async (req,res,next) => {
  try {
    const {format}=req.params;
    const result=await require("../services/documents").exportDocument(getDb(),req.page,req.user.id,format);
    res.attachment("workspace-page."+format).set("Content-Security-Policy","default-src 'none'; sandbox").type(result.mime).send(result.bytes);
  } catch (error) { next(error); }
});
module.exports = router;
