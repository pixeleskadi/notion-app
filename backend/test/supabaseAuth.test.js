const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const jwt = require("jsonwebtoken");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-supabase-"));
const email = "verified@example.test";
const password = "synthetic-test-password";
const identity = { id: "1b62fa83-e580-483b-9255-633c89c00255", email };
const linkIdentity = { id: "47ebccb5-9e54-4037-9032-0634cec96f63", email: "link@example.test" };
const supabase = "https://auth.example.test";
Object.assign(process.env, {
  NOTION_DATA_DIR: dataDir,
  JWT_SECRET: "synthetic-test-jwt-secret-32-characters",
  SUPABASE_URL: supabase,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  SUPABASE_ALLOWED_EMAILS: [email, linkIdentity.email].join(","),
});
const { getDb, closeDb } = require("../db/connection");
const fetchApp = global.fetch;
let server;
let origin;
let verified = false;
let confirmationSent = false;
const requests = [];

before(async () => {
  global.fetch = async (url, options) => {
    if (!url.startsWith(supabase)) return fetchApp(url, options);
    const route = url.slice((supabase + "/auth/v1/").length);
    const body = JSON.parse(options.body);
    assert.equal(options.headers.apikey, "sb_publishable_test");
    requests.push(route);
    const user = { ...identity, email_confirmed_at: verified ? "2026-12-05T00:00:00Z" : null };
    if (route === "signup" || route === "resend") return Response.json({ user });
    if (route === "verify") {
      assert.equal(body.type, "email");
      if (body.token !== "123456") return Response.json({}, { status: 400 });
      verified = true;
      return Response.json({ access_token: "provider-token", user: { ...user, email_confirmed_at: "2026-12-05T00:00:00Z" } });
    }
    if (route === "token?grant_type=password") {
      if (body.email === linkIdentity.email) {
        return Response.json({
          access_token: "provider-token",
          user: {
            ...linkIdentity,
            email_confirmed_at: "2026-12-05T00:00:00Z",
            ...(confirmationSent ? { confirmation_sent_at: "2026-12-04T23:57:00Z" } : {}),
          },
        });
      }
      if (!verified) return Response.json({ error_code: "email_not_confirmed" }, { status: 400 });
      return Response.json({ access_token: "provider-token", user });
    }
    throw new Error("Unexpected Supabase Auth request: " + route);
  };
  server = require("../server").createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  global.fetch = fetchApp;
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function auth(route, body, token) {
  return fetchApp(origin + "/api/auth/" + route, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("Supabase signup requires a valid email code before granting a workspace session", async () => {
  assert.deepEqual(await (await auth("mode")).json(), { data: { email: true } });
  assert.equal((await auth("signup", { email: "outside@example.test", password })).status, 403);
  assert.equal(requests.length, 0);
  const start = await auth("signup", { email, password });
  assert.deepEqual(await start.json(), { data: { verificationRequired: true } });
  assert.equal(start.headers.get("set-cookie"), null);
  assert.equal((await auth("login", { email, password })).status, 403);
  assert.equal((await auth("resend", { email })).status, 200);
  assert.equal((await auth("verify", { email, code: "111111" })).status, 400);
  assert.equal(getDb().prepare("SELECT count(*) AS count FROM users").get().count, 0);
  const result = await auth("verify", { email, code: "123456" });
  assert.equal(result.status, 200);
  assert.match(result.headers.get("set-cookie"), /HttpOnly/);
  const { data } = await result.json();
  assert.deepEqual(data.user, { id: identity.id, username: email });
  assert.equal((await auth("me", undefined, data.token)).status, 200);
  assert.equal((await auth("login", { email, password })).status, 200);
  assert.equal(getDb().prepare("SELECT count(*) AS count FROM users").get().count, 1);

  const oldToken = jwt.sign(data.user, process.env.JWT_SECRET);
  assert.equal((await auth("me", undefined, oldToken)).status, 401);
});

test("password sign-in provisions an account after a Supabase email confirmation link", async () => {
  assert.equal((await auth("login", { email: linkIdentity.email, password })).status, 403);
  assert.equal(getDb().prepare("SELECT id FROM users WHERE id=?").get(linkIdentity.id), undefined);

  confirmationSent = true;
  const login = await auth("login", { email: linkIdentity.email, password });
  assert.equal(login.status, 200);
  const { data } = await login.json();
  assert.deepEqual(data.user, { id: linkIdentity.id, username: linkIdentity.email });
  assert.equal((await auth("me", undefined, data.token)).status, 200);
});
