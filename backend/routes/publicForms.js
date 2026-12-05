const express = require("express");
const { getDb } = require("../db/connection");
const { getAccess } = require("../middleware/access");
const { questionsForForm, submitForm } = require("../services/forms");

const router = express.Router();
const windows = new Map();
const limit = (req, res, next) => {
  const now = Date.now();
  if (windows.size >= 5000) for (const [key, value] of windows) if (value.until <= now) windows.delete(key);
  const key = req.ip;
  if (!windows.has(key) && windows.size >= 5000) return res.status(429).json({error:"Try again later"});
  let value = windows.get(key);
  if (!value || now >= value.until) { value = { count: 0, until: now + 60000 }; windows.set(key, value); }
  if (++value.count > 18) return res.status(429).set("Retry-After","60").json({error:"Try again in one minute"});
  next();
};
const find = (req, res, next) => {
  const db = getDb();
  const form = db.prepare(`
    SELECT f.*, p.owner_id FROM database_form_links l JOIN database_forms f ON f.id=l.form_id
    JOIN pages p ON p.id=f.database_id WHERE l.token=? AND f.is_open=1
  `).get(req.params.token);
  if (!form || !getAccess(db, form.owner_id, form.database_id).canEdit)
    return res.status(404).json({error:"This form is unavailable"});
  req.form = form;
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.set("Referrer-Policy", "no-referrer");
  next();
};
router.get("/:token", find, (req, res) =>
  res.json({data:{name:req.form.name,questions:questionsForForm(getDb(), req.form)}}));
router.post("/:token", limit, find, (req, res) => {
  if (Buffer.byteLength(JSON.stringify(req.body ?? {})) > 65536)
    return res.status(413).json({error:"Response is too long"});
  submitForm(getDb(), req.form.owner_id, req.form, req.body?.cells ?? {});
  res.status(201).json({data:{submitted:true}});
});
module.exports = router;
