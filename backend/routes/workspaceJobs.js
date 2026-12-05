const express = require("express");
const { randomUUID } = require("node:crypto");
const { getDb } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const { getAccess, requirePageAccess } = require("../middleware/access");
const { json } = require("../services/databaseService");
const { scheduleJob } = require("../services/jobs");
const router = express.Router();
router.use(authenticateToken);
router.get("/inbox", (req,res) => {
  const db = getDb();
  const visible = (row) => !row.page_id || getAccess(db,req.user.id,row.page_id).canRead;
  const notifications = db.prepare("SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100").all(req.user.id).filter(visible);
  const reminders = db.prepare("SELECT * FROM workspace_reminders WHERE user_id=? AND delivered_at IS NULL ORDER BY due_at LIMIT 100").all(req.user.id).filter(visible);
  res.json({data:{notifications,reminders}});
});
router.put("/inbox/:id/read", (req,res) => {
  getDb().prepare("UPDATE notifications SET read_at=? WHERE id=? AND user_id=?").run(new Date().toISOString(),req.params.id,req.user.id);
  res.status(204).end();
});
router.post("/reminders", (req,res) => {
  const { pageId=null, content,due } = req.body ?? {};
  const parsed = new Date(due);
  if (typeof content !== "string" || !content.trim() || content.length>1000 || !Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now())
    return res.status(400).json({error:"Enter reminder text and a future date"});
  const db = getDb();
  if (pageId && !getAccess(db,req.user.id,pageId).canRead) return res.status(404).json({error:"Page not found"});
  if (db.prepare("SELECT COUNT(*) AS count FROM workspace_reminders WHERE user_id=? AND delivered_at IS NULL").get(req.user.id).count>=200)
    return res.status(409).json({error:"You have 200 pending reminders"});
  const id = randomUUID();
  db.prepare("INSERT INTO workspace_reminders(id,user_id,page_id,content,due_at) VALUES(?,?,?,?,?)")
    .run(id,req.user.id,pageId,content.trim(),parsed.toISOString());
  res.status(201).json({data:{id}});
});
router.delete("/reminders/:id",(req,res)=>{
  getDb().prepare("DELETE FROM workspace_reminders WHERE id=? AND user_id=? AND delivered_at IS NULL").run(req.params.id,req.user.id);
  res.status(204).end();
});
const database = (req,res,next) => req.page.type === "database" ? next() : res.status(404).json({error:"Database not found"});
router.get("/database/:id",requirePageAccess("manage"),database,(req,res)=>{
  const data = getDb().prepare("SELECT id,name,kind,config,active,due_at,last_run,error FROM database_jobs WHERE database_id=? ORDER BY name").all(req.params.id);
  res.json({data:data.map((job)=>({...job,config:json(job.config)}))});
});
router.post("/database/:id",requirePageAccess("manage"),database,(req,res)=>{
  const db=getDb();
  if (db.prepare("SELECT COUNT(*) AS count FROM database_jobs WHERE database_id=?").get(req.params.id).count>=100)
    return res.status(409).json({error:"This database has 100 jobs"});
  res.status(201).json({data:{id:scheduleJob(db,req.user.id,req.params.id,req.body)}});
});
router.delete("/database/:id/:job",requirePageAccess("manage"),database,(req,res)=>{
  getDb().prepare("DELETE FROM database_jobs WHERE id=? AND database_id=?").run(req.params.job,req.params.id);
  res.status(204).end();
});
module.exports = router;
