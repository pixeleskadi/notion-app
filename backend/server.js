const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const { EventEmitter } = require("events");
const { getDb, dataDir } = require("./db/connection");
const { authenticateToken, readToken } = require("./middleware/auth");
const { getAccess } = require("./middleware/access");
const changes = new EventEmitter();
changes.setMaxListeners(100);
function createApp() {
  require("./services/supabaseAuth").config();
  const db = getDb();
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    if (req.path.startsWith("/api/"))
      res.setHeader("Cache-Control", "no-store");
    next();
  });
  const allowed = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .filter(Boolean);
  app.use(
    cors({
      origin: (origin, cb) =>
        cb(
          null,
          !origin ||
            allowed.includes(origin) ||
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin),
        ),
      credentials: true,
    }),
  );
  app.use((req, res, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin &&
      !allowed.includes(req.headers.origin)
    ) {
      let valid = false;
      try {
        valid = new URL(req.headers.origin).host === req.get("host");
      } catch {}
      if (!valid && !/^Bearer /.test(req.headers.authorization || ""))
        return res.status(403).json({ error: "Request origin is not allowed" });
    }
    next();
  });
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use((req, res, next) => {
    const requestPath = req.path;
    res.on("finish", () => {
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        res.statusCode < 400 &&
        !requestPath.startsWith("/api/auth") &&
        !requestPath.startsWith("/api/ai") &&
        !requestPath.startsWith("/api/local-ai") &&
        requestPath !== "/api/locations/lookup" &&
        requestPath !== "/api/link-preview" &&
        requestPath !== "/api/import/sqlite-tables" &&
        requestPath !== "/api/sidebar/visit" &&
        !/^\/api\/pages\/[^/]+\/presence$/.test(requestPath) &&
        !/^\/api\/databases\/[^/]+\/query$/.test(requestPath)
      )
        changes.emit("refresh");
    });
    next();
  });
  app.get("/api/events", authenticateToken, (req, res) => {
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.flushHeaders();
    const refresh = () => res.write('data: {"type":"refresh"}\n\n');
    const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 25000);
    changes.on("refresh", refresh);
    req.on("close", () => {
      clearInterval(heartbeat);
      changes.off("refresh", refresh);
    });
  });
  app.get(
    "/api/images/:filename",
    (req, res, next) =>
      readToken(req) ? authenticateToken(req, res, next) : next(),
    (req, res) => {
      const filename = req.params.filename;
      if (!/^[a-z0-9-]+\.[a-z0-9]{1,8}$/i.test(filename))
        return res.status(404).end();
      const asset = db
        .prepare("SELECT * FROM assets WHERE filename=?")
        .get(filename);
      const usage = db
        .prepare(
          "SELECT id FROM pages WHERE cover_url LIKE ? UNION SELECT page_id AS id FROM blocks WHERE content LIKE ? UNION SELECT page_id AS id FROM db_rows WHERE cells LIKE ?",
        )
        .all("%" + filename + "%", "%" + filename + "%", "%" + filename + "%");
      const permitted =
        asset?.owner_id === req.user?.id ||
        (asset?.page_id &&
          getAccess(db, req.user?.id, asset.page_id).canRead) ||
        usage.some((p) => getAccess(db, req.user?.id, p.id).canRead);
      if (!permitted) return res.status(404).end();
      const file = path.join(dataDir, "images", filename);
      if (!fs.existsSync(file)) return res.status(404).end();
      const mime =
        asset?.mime ||
        {
          ".jpg": "image/jpeg",
          ".png": "image/png",
          ".gif": "image/gif",
          ".webp": "image/webp",
        }[path.extname(filename)] ||
        "application/octet-stream";
      res.type(mime);
      if (!/^(image|audio|video)\//.test(mime) && mime !== "application/pdf")
        res.attachment(asset?.name || filename);
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.sendFile(file);
    },
  );
  app.use("/api/auth", require("./routes/auth"));
  app.use("/api/pages", require("./routes/presence"));
  app.use("/api/pages", require("./routes/pages"));
  app.use("/api/pages", require("./routes/blocks"));
  app.use("/api/pages", require("./routes/comments"));
  app.use("/api/databases", require("./routes/databases"));
  app.use("/api/permissions", require("./routes/permissions"));
  app.use("/api/ai", require("./routes/ai"));
  app.use("/api/local-ai", require("./routes/localAnswers"));
  app.use("/api/public/forms", require("./routes/publicForms"));
  app.use("/api/public", require("./routes/public"));
  app.use("/api/import", require("./routes/import"));
  app.use("/api/upload", require("./routes/upload"));
  app.use("/api/versions", require("./routes/versions").router);
  app.use("/api/sidebar", require("./routes/sidebar"));
  app.use("/api/search", require("./routes/search"));
  app.use("/api/graph", require("./routes/graph"));
  app.use("/api/locations", require("./routes/locations"));
  app.use("/api/link-preview", require("./routes/linkPreviews"));
  app.use("/api/jobs", require("./routes/workspaceJobs"));
  app.use("/api/calendar", require("./routes/calendar"));
  app.use("/api/export", require("./routes/export"));
  app.get("/health", (req, res) => res.json({ status: "ok" }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || 400;
    if (status >= 500) console.error("Request failed:", err.message);
    res
      .status(status)
      .json({
        error:
          status >= 500 && !err.status
            ? "Request failed"
            : err.message || "Invalid request",
      });
  });
  return app;
}
async function startServer() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
    throw new Error(
      "Set JWT_SECRET to a random secret of at least 32 characters",
    );
  const backup = require("./backup");
  if (process.env.GITHUB_BACKUP_ENABLED === "true")
    await backup.restoreBackup();
  const db = getDb();
  if (!require("./services/supabaseAuth").config()) require("./db/seed").runSeed(db);
  const app = createApp();
  const server = app.listen(Number(process.env.PORT) || 3001, () =>
    console.log("Personal workspace backend is ready"),
  );
  const runJobs = () => {
    try { require("./services/jobs").runJobs(db); }
    catch (error) { console.error("Workspace scheduler:", error.message); }
  };
  const scheduler = setInterval(runJobs, 15000);
  scheduler.unref();
  server.on("close", () => clearInterval(scheduler));
  runJobs();
  if (process.env.GITHUB_BACKUP_ENABLED === "true") backup.scheduleBackup();
  return server;
}
if (require.main === module)
  startServer().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { createApp, startServer };
