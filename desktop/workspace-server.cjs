const express = require("express");
const { createProxyMiddleware } = require("http-proxy-middleware");
const path = require("node:path");

function parseApiUrl(value, allowHttp = false) {
  const url = new URL(value);
  const localHttp = allowHttp && url.protocol === "http:" && url.hostname === "127.0.0.1";
  if ((!localHttp && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new Error("WORKSPACE_API_URL must be an HTTPS backend URL.");
  }
  return url;
}

async function startWorkspaceServer(frontend, apiUrl, port = 0) {
  const web = express();
  web.disable("x-powered-by");
  let origin;
  web.use((req, res, next) => {
    if (req.get("host") !== new URL(origin).host ||
        (req.get("origin") && req.get("origin") !== origin) ||
        ["cross-site", "same-site"].includes(req.get("sec-fetch-site"))) {
      return res.sendStatus(403);
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
  web.use(createProxyMiddleware({
    pathFilter: "/api/**",
    target: apiUrl.href,
    changeOrigin: true,
    cookieDomainRewrite: "",
    on: {
      proxyReq(proxyReq) {
        if (proxyReq.hasHeader("origin")) proxyReq.setHeader("origin", apiUrl.origin);
      },
      error(_error, _req, res) {
        if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Workspace backend is unavailable." }));
      },
    },
  }));
  web.use(express.static(frontend));
  web.get("*", (req, res) => {
    if (req.path.startsWith("/api/") || !req.accepts("html")) return res.sendStatus(404);
    res.sendFile(path.join(frontend, "index.html"));
  });
  const server = await new Promise((resolve, reject) => {
    const listener = web.listen(port, "127.0.0.1", () => {
      origin = "http://127.0.0.1:" + listener.address().port;
      resolve(listener);
    });
    listener.once("error", reject);
  });
  return { server, origin };
}

module.exports = { parseApiUrl, startWorkspaceServer };
