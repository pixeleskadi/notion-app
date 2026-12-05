const express = require("express");
const multer = require("multer");
const { authenticateToken } = require("../middleware/auth");
const { getDb, dataDir } = require("../db/connection");
const { importArchive, LIMIT_BYTES } = require("../services/importService");
const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMIT_BYTES, files: 1, fields: 5 },
});
router.post("/sqlite-tables",authenticateToken,upload.single("file"),(req,res)=>{
  if (!req.file || req.file.size>16*1024*1024) return res.status(400).json({error:"Choose a SQLite snapshot under 16 MB"});
  res.json({data:require("../services/tabularImport").inspectSQLite(req.file.buffer)});
});
router.post("/", authenticateToken, upload.single("file"), async (req, res, next) => {
  if (!req.file)
    return res
      .status(400)
      .json({ error: "Upload a workspace ZIP, HTML, DOCX or PDF file" });
  try {
    res.json({
      data: /\.zip$/i.test(req.file.originalname) ?
        importArchive(getDb(),req.user.id,req.file.buffer,dataDir) :
        /\.(?:csv|sqlite|sqlite3|db)$/i.test(req.file.originalname) ?
          require("../services/tabularImport").importTabular(getDb(),req.user.id,req.file,dataDir,req.body?.table) :
          await require("../services/documents").importDocument(getDb(),req.user.id,req.file),
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    next(e);
  }
});
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError)
    return res
      .status(400)
      .json({
        error:
          err.code === "LIMIT_FILE_SIZE"
            ? "ZIP exceeds the 100 MB upload limit"
            : err.message,
      });
  next(err);
});
module.exports = router;
