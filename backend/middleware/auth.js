const jwt = require("jsonwebtoken");
const { getDb } = require("../db/connection");
const { sessionCookie, isSessionToken, getSessionUser } = require("../services/authSessions");
function readToken(req) {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return sessionCookie(req);
}
function authenticateToken(req, res, next) {
  const token = readToken(req);
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    if (isSessionToken(token)) {
      const user = getSessionUser(getDb(), token);
      if (!user) return res.status(401).json({ error: "Unauthorized" });
      req.user = user;
      return next();
    }
    const user = jwt.verify(token, process.env.JWT_SECRET);
    if (
      (getDb()
        .prepare("SELECT auth_version FROM users WHERE id=?")
        .get(user.id)?.auth_version ?? -1) !== (user.version ?? 0)
    )
      return res.status(401).json({ error: "Unauthorized" });
    req.user = { id: user.id, username: user.username };
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
}
module.exports = { authenticateToken, readToken };
