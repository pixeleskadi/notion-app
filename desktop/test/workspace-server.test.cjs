const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { parseApiUrl, startWorkspaceServer } = require("../workspace-server.cjs");

const frontend = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-shell-"));
let upstream;
let workspace;

before(async () => {
  fs.writeFileSync(path.join(frontend, "index.html"), "<title>Personal Workspace</title>");
  upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Set-Cookie", "notion_session=fixture; HttpOnly; Path=/; Domain=127.0.0.1");
    res.end(JSON.stringify({
      path: req.url,
      origin: req.headers.origin,
      cookie: req.headers.cookie,
      body: Buffer.concat(chunks).toString(),
    }));
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const apiUrl = parseApiUrl("http://127.0.0.1:" + upstream.address().port + "/workspace", true);
  workspace = await startWorkspaceServer(frontend, apiUrl);
});

after(async () => {
  await Promise.all([workspace.server, upstream].map((server) => new Promise((resolve) => server.close(resolve))));
  fs.rmSync(frontend, { recursive: true, force: true });
});

test("packaged builds require HTTPS", () => {
  assert.throws(() => parseApiUrl("http://127.0.0.1:3001"), /HTTPS/);
  assert.throws(() => parseApiUrl("https://user:password@example.test"), /HTTPS/);
});

test("serves the desktop shell for navigation and preserves the API request and cookie", async () => {
  const root = await fetch(workspace.origin + "/login");
  assert.equal(root.status, 200);
  assert.match(await root.text(), /Personal Workspace/);
  const reply = await fetch(workspace.origin + "/api/auth/login", {
    method: "POST",
    headers: { Origin: workspace.origin, Cookie: "notion_session=fixture", "Content-Type": "application/json" },
    body: JSON.stringify({ email: "fixture@example.test" }),
  });
  assert.equal(reply.status, 200);
  assert.doesNotMatch(reply.headers.get("set-cookie"), /Domain=/i);
  assert.deepEqual(await reply.json(), {
    path: "/workspace/api/auth/login",
    origin: "http://127.0.0.1:" + upstream.address().port,
    cookie: "notion_session=fixture",
    body: JSON.stringify({ email: "fixture@example.test" }),
  });
  const unrelatedOrigin = await fetch(workspace.origin + "/api/auth/mode", {
    headers: { Origin: "https://outside.example.test" },
  });
  assert.equal(unrelatedOrigin.status, 403);
});
