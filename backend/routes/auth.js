const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");
const { getDb } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const { configuration, createGoogleSignIn } = require("../services/googleSignIn");
const { cookieName, sessionLifetime, sessionCookie, createSession, revokeSession } = require("../services/authSessions");
const google = createGoogleSignIn();
const router = express.Router(),
  db = getDb();
const attempts = new Map();
const registrations = new Map();
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.COOKIE_SECURE === "true",
  path: "/",
};
function attemptKey(req) {
  return req.user ? `account:${req.user.id}` : `ip:${req.ip}`;
}
function permitAttempt(req, res, next) {
  const now = Date.now();
  for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
  if ((attempts.get(attemptKey(req))?.count || 0) >= 20)
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  next();
}
function checkPassword(req, user, password) {
  const key = attemptKey(req);
  if (user?.password_hash && bcrypt.compareSync(password, user.password_hash)) {
    attempts.delete(key);
    return true;
  }
  const prior = attempts.get(key);
  attempts.set(key, { count: (prior?.count || 0) + 1, until: prior?.until || Date.now() + 900000 });
  return false;
}
const profile = (user) => ({
  id: user.id, username: user.username, email: user.email || null,
  googleLinked: Boolean(user.google_subject), hasPassword: Boolean(user.password_hash),
  workspaceMember: Boolean(user.workspace_member),
});
const readUser = (id) => db.prepare("SELECT * FROM users WHERE id=?").get(id);
const emailPattern = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const userByName = (username) => db.prepare("SELECT * FROM users WHERE username=?").get(username);
const openSignup = () => process.env.WORKSPACE_OPEN_SIGNUP === "true";
const usernameInUse = (username) =>
  db.prepare("SELECT 1 FROM users WHERE username=? COLLATE NOCASE").get(username);
const emailInUse = (email) =>
  db.prepare("SELECT 1 FROM users WHERE email=? OR username=? COLLATE NOCASE").get(email, email);

function usernameForEmail(email, id) {
  const base = email.split("@")[0].replace(/[^a-z0-9_.-]/g, "-").slice(0, 20);
  return !base || usernameInUse(base) ? (base || "user") + "-" + id.slice(0, 8) : base;
}

const createPasswordUser = db.transaction(({ email, username, hash }) => {
  if (email ? emailInUse(email) : usernameInUse(username)) return null;
  const id = randomUUID();
  db.prepare("INSERT INTO users(id,username,password_hash,email,workspace_member) VALUES(?,?,?,?,0)")
    .run(id, email ? usernameForEmail(email, id) : username, hash, email || null);
  return readUser(id);
});

router.get("/registration", (_req, res) => res.json({ data: { enabled: openSignup() } }));
router.post("/register", async (req, res, next) => {
  if (!openSignup()) return res.status(403).json({ error: "Account creation is disabled on this server." });
  const { username: submittedUsername, email: submittedEmail, password } = req.body || {};
  const username = typeof submittedUsername === "string" ? submittedUsername.trim().toLowerCase() : "";
  const registerByEmail = submittedEmail !== undefined || username.includes("@");
  const address = submittedEmail === undefined ? username : submittedEmail;
  const email = registerByEmail && typeof address === "string" ? address.trim().toLowerCase() : "";
  if (registerByEmail && (email.length > 254 || !emailPattern.test(email)))
    return res.status(400).json({ error: "Enter a valid email address." });
  if (!registerByEmail && !/^[a-z0-9][a-z0-9_.-]{2,29}$/.test(username))
    return res.status(400).json({ error: "Use 3–30 letters, numbers, dots, dashes, or underscores for your username." });
  if (typeof password !== "string" || password.length < 12 || Buffer.byteLength(password) > 72)
    return res.status(400).json({ error: "Use a password of at least 12 characters and at most 72 bytes." });

  const now = Date.now();
  for (const [ip, attempt] of registrations) if (attempt.until <= now) registrations.delete(ip);
  const attempt = registrations.get(req.ip) || { count: 0, until: now + 3600000 };
  if (attempt.count >= 8)
    return res.status(429).json({ error: "Too many account creation attempts. Try again in an hour." });
  attempt.count++;
  registrations.set(req.ip, attempt);

  try {
    const hash = await bcrypt.hash(password, 12);
    const user = createPasswordUser.immediate({ email, username, hash });
    if (!user) return res.status(409).json({
      error: email ? "An account already uses this email. Sign in instead." : "That username is taken.",
    });
    return startBrowserSession(req, res, user, 201);
  } catch (error) {
    next(error);
  }
});

router.post("/login", permitAttempt, (req, res) => {
  // Username is kept for older clients and local automation.
  const { username, identifier = username, password, browserSession } = req.body;
  if (typeof identifier !== "string" || !identifier.trim() || identifier.length > 256 ||
      typeof password !== "string" || password.length > 1024)
    return res.status(400).json({ error: "Email or username and password required" });
  const name = identifier.trim();
  const user = userByName(identifier) ||
    (name !== identifier ? userByName(name) : null) ||
    db.prepare("SELECT * FROM users WHERE email=?").get(name.toLowerCase());
  if (!checkPassword(req, user, password))
    return res.status(401).json({ error: "Invalid credentials" });
  if (browserSession === true) return startBrowserSession(req, res, user);
  return startSession(res, user);
});
function startSession(res, user) {
  const token = jwt.sign(
    { id: user.id, username: user.username, version: user.auth_version },
    process.env.JWT_SECRET,
    { expiresIn: "7d" },
  );
  res.cookie("notion_session", token, {
    ...cookieOptions,
    maxAge: 7 * 86400000,
  });
  res.json({ data: { token, user: profile(user) } });
}
function startBrowserSession(req, res, user, status = 200) {
  revokeSession(db, sessionCookie(req));
  res.cookie(cookieName, createSession(db, user), { ...cookieOptions, maxAge: sessionLifetime });
  return res.status(status).json({ data: { user: profile(user), sessionExpiresAt: Date.now() + sessionLifetime } });
}

router.get("/me", authenticateToken, (req, res) => {
  const user = profile(readUser(req.user.id));
  res.json({ data: { ...user, sessionExpiresAt: req.user.sessionExpiresAt } });
});
router.patch("/email", authenticateToken, permitAttempt, (req, res) => {
  const { email, currentPassword } = req.body;
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (address.length > 254 || !emailPattern.test(address) ||
      typeof currentPassword !== "string" || currentPassword.length > 1024)
    return res.status(400).json({ error: "Enter a valid email and your current password" });
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  if (!checkPassword(req, user, currentPassword))
    return res.status(403).json({ error: "Current password is incorrect" });
  const updated = db.prepare(`
    UPDATE users SET email=? WHERE id=? AND NOT EXISTS (
      SELECT 1 FROM users AS other WHERE other.id!=users.id
      AND (other.email=? OR other.username=? COLLATE NOCASE)
    )
  `).run(address, user.id, address, address);
  if (!updated.changes)
    return res.status(409).json({ error: "This email is already in use on this workspace" });
  res.json({ data: profile({ ...user, email: address }) });
});
const signupEmails = () => (process.env.GOOGLE_SIGNIN_SIGNUP_EMAILS || "")
  .split(",").map((address) => address.trim().toLowerCase()).filter((address) => emailPattern.test(address));

router.get("/google/status", (_req, res) =>
  res.json({ data: { enabled: Boolean(configuration()), signup: openSignup() || signupEmails().length > 0 } }),
);
function beginGoogle(req, res, account) {
  const config = configuration();
  if (!config) return res.status(503).json({ error: "Google sign-in is unavailable on this workspace." });
  const started = google.begin(config, req.ip, account);
  if (!started) return res.status(429).json({ error: "Too many attempts. Wait a few minutes and try again." });
  res.json({ data: started });
}
router.post("/google/start", (req, res) => beginGoogle(req, res));
router.post("/google/link", authenticateToken, permitAttempt, (req, res) => {
  const { currentPassword } = req.body || {};
  const user = readUser(req.user.id);
  if (user.google_subject) return res.status(409).json({ error: "This workspace account already has Google linked." });
  if (typeof currentPassword !== "string" || currentPassword.length > 1024)
    return res.status(400).json({ error: "Enter your current workspace password." });
  if (!checkPassword(req, user, currentPassword))
    return res.status(403).json({ error: "Current password is incorrect." });
  return beginGoogle(req, res, { id: user.id, version: user.auth_version });
});
router.get("/google/callback", async (req, res, next) => {
  try {
    const code = await google.authorize(req.query.state, req.query.error ? null : req.query.code);
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("Referrer-Policy", "no-referrer");
    const result = code
      ? `<p>Enter this one-time code in Personal Workspace to continue.</p><p><strong><code>${code}</code></strong></p>`
      : "<p>Google sign-in could not finish. Return to the app and try again.</p>";
    res.status(code ? 200 : 400).type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Personal Workspace</title><main><h1>Return to Personal Workspace</h1>${result}</main></html>`);
  } catch (error) {
    next(error);
  }
});
function pollGoogle(req, res) {
  const flow = google.complete(req.body?.ticket, req.user?.id || null, req.body?.code);
  if (flow.status === "pending") return res.status(409).json({ error: "Finish choosing your account in the browser first." });
  if (flow.status === "incorrect") return res.status(400).json({ error: "The code does not match. Check the browser tab and try again." });
  if (flow.status === "expired") return res.status(410).json({ error: "This sign-in attempt expired. Try again." });
  if (flow.status !== "authorized") return res.status(403).json({ error: "Google sign-in was cancelled or could not be verified." });
  if (flow.account) {
    const linked = db.prepare(`
      UPDATE users SET google_subject=? WHERE id=? AND auth_version=? AND google_subject IS NULL
        AND NOT EXISTS (SELECT 1 FROM users WHERE google_subject=?)
    `).run(flow.subject, flow.account.id, flow.account.version, flow.subject);
    if (!linked.changes)
      return res.status(409).json({ error: "This Google account could not be linked. It may already be linked to a workspace account." });
    return res.json({ data: { user: profile(readUser(flow.account.id)) } });
  }
  const user = findOrCreateGoogleUser.immediate(flow);
  if (!user) return res.status(403).json({ error: "This address is not enabled for account creation. If you already have a workspace account, sign in with your password and link Google in Settings." });
  return startBrowserSession(req, res, user);
}
const findOrCreateGoogleUser = db.transaction(({ subject, email, googleHosted }) => {
  const existing = db.prepare("SELECT * FROM users WHERE google_subject=?").get(subject);
  if (existing) return existing;
  if (!openSignup() && (!googleHosted || !signupEmails().includes(email))) return null;
  if (!emailPattern.test(email)) return null;
  if (emailInUse(email)) return null;
  const id = randomUUID();
  db.prepare("INSERT INTO users(id,username,password_hash,email,google_subject,workspace_member) VALUES(?,?,?,?,?,0)")
    .run(id, usernameForEmail(email, id), "", email, subject);
  return readUser(id);
});
router.post("/google/complete", pollGoogle);
router.post("/google/link/complete", authenticateToken, pollGoogle);
router.delete("/google/link", authenticateToken, permitAttempt, (req, res) => {
  const password = req.body?.currentPassword;
  const user = readUser(req.user.id);
  if (typeof password !== "string" || password.length > 1024)
    return res.status(400).json({ error: "Enter your current workspace password." });
  if (!checkPassword(req, user, password))
    return res.status(403).json({ error: "Current password is incorrect." });
  if (user.google_subject)
    db.prepare("UPDATE users SET google_subject=NULL,auth_version=auth_version+1 WHERE id=?").run(user.id);
  return startBrowserSession(req, res, readUser(user.id));
});

router.get("/users", authenticateToken, (req, res) =>
  res.json({
    data: db.prepare("SELECT id,username FROM users ORDER BY username").all(),
  }),
);
router.post("/logout", (req, res) => {
  revokeSession(db, sessionCookie(req));
  res.clearCookie(cookieName, cookieOptions);
  res.status(204).send();
});
router.post("/password", authenticateToken, permitAttempt, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  if (
    typeof currentPassword !== "string" ||
    currentPassword.length > 1024 ||
    typeof newPassword !== "string" ||
    newPassword.length < 12 ||
    newPassword.length > 256
  )
    return res
      .status(400)
      .json({ error: "Use a password of 12–256 characters" });
  if (!checkPassword(req, user, currentPassword))
    return res.status(403).json({ error: "Current password is incorrect" });
  db.prepare(
    "UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?",
  ).run(bcrypt.hashSync(newPassword, 12), user.id);
  res.clearCookie("notion_session", cookieOptions);
  res.json({ data: "Password changed. Sign in again." });
});
module.exports = router;
