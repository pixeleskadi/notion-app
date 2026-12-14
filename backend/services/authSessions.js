const { createHash, randomBytes } = require("node:crypto");

const cookieName = "notion_session";
const sessionLifetime = 30 * 24 * 60 * 60 * 1000;
const isSessionToken = (token) =>
  typeof token === "string" && /^s1_[A-Za-z0-9_-]{43}$/.test(token);
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");

function sessionCookie(req) {
  return (req.headers.cookie || "")
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
}

function createSession(db, user) {
  const token = "s1_" + randomBytes(32).toString("base64url");
  const now = Date.now();
  db.prepare("DELETE FROM auth_sessions WHERE expires_at<=?").run(now);
  db.prepare(`
    INSERT INTO auth_sessions(token_hash,user_id,auth_version,expires_at)
    VALUES(?,?,?,?)
  `).run(tokenHash(token), user.id, user.auth_version, now + sessionLifetime);
  return token;
}

function getSessionUser(db, token) {
  return db.prepare(`
    SELECT users.id, users.username, auth_sessions.expires_at AS sessionExpiresAt
    FROM auth_sessions JOIN users ON auth_sessions.user_id=users.id
    WHERE token_hash=? AND expires_at>? AND auth_sessions.auth_version=users.auth_version
  `).get(tokenHash(token), Date.now());
}

function revokeSession(db, token) {
  if (isSessionToken(token))
    db.prepare("DELETE FROM auth_sessions WHERE token_hash=?").run(tokenHash(token));
}

module.exports = {
  cookieName, sessionLifetime, sessionCookie, isSessionToken,
  createSession, getSessionUser, revokeSession,
};
