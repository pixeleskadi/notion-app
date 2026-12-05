const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { getDb } = require("../db/connection");
const { authenticateToken } = require("../middleware/auth");
const supabase = require("../services/supabaseAuth");
const router = express.Router(),
  db = getDb();
const attempts = new Map();
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.COOKIE_SECURE === "true",
  path: "/",
};
function startSession(res, user, provider) {
  const token = jwt.sign(
    { id: user.id, username: user.username, version: user.auth_version, supabase: provider?.origin },
    process.env.JWT_SECRET,
    { expiresIn: "7d" },
  );
  res.cookie("notion_session", token, {
    ...cookieOptions,
    maxAge: 7 * 86400000,
  });
  return res.json({ data: { token, user: { id: user.id, username: user.username } } });
}

async function useSupabase(req, res, operation) {
  const provider = supabase.config();
  if (!provider) return res.status(404).end();
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const { password, code } = req.body;
  if (!provider.allowedEmails.includes(email)) {
    return res.status(403).json({ error: "This email cannot sign in to this workspace." });
  }
  if (["signup", "login"].includes(operation) &&
      (typeof password !== "string" || !password || password.length > 256 ||
       (operation === "signup" && password.length < 12))) {
    return res.status(400).json({ error: "Enter a password. New passwords need at least 12 characters." });
  }
  if (operation === "verify" && (typeof code !== "string" || !/^\d{6,10}$/.test(code))) {
    return res.status(400).json({ error: "Enter the verification code from your email." });
  }

  const actions = {
    login: ["token?grant_type=password", { email, password }],
    signup: ["signup", { email, password }],
    resend: ["resend", { email, type: "signup" }],
    verify: ["verify", { email, token: code, type: "email" }],
  };
  let result;
  try {
    result = await supabase.request(provider, ...actions[operation]);
  } catch {
    return res.status(502).json({ error: "Sign-in service is unavailable. Try again shortly." });
  }
  if (!result.ok) {
    if (result.status === 429) {
      return res.status(429).json({ error: "Too many requests. Try again in a few minutes." });
    }
    if (result.data.error_code === "email_not_confirmed") {
      return res.status(403).json({ code: "email_not_confirmed", error: "Verify your email before signing in." });
    }
    const messages = {
      login: "Invalid email or password.",
      signup: "Could not create the account. Try signing in or request a new verification code.",
      resend: "Could not resend the verification code. Try again shortly.",
      verify: "The verification code is invalid or expired.",
    };
    return res.status(operation === "login" ? 401 : 400).json({ error: messages[operation] });
  }
  if (operation === "signup" || operation === "resend") {
    if (result.data.access_token) {
      return res.status(503).json({ error: "Email confirmation must be enabled in Supabase." });
    }
    return res.json({ data: { verificationRequired: true } });
  }

  const identity = result.data.user;
  if (!result.data.access_token || !identity?.email_confirmed_at ||
      identity.email?.toLowerCase() !== email ||
      !/^[0-9a-f-]{36}$/i.test(identity.id || "")) {
    return res.status(403).json({ error: "Verify your email before signing in." });
  }
  const confirmedByLink = operation === "login" &&
    Number.isFinite(Date.parse(identity.confirmation_sent_at)) &&
    Date.parse(identity.confirmation_sent_at) <= Date.parse(identity.email_confirmed_at);
  if (operation === "verify" || confirmedByLink) {
    db.prepare("INSERT INTO users(id,username,password_hash) VALUES(?,?,'!') ON CONFLICT DO NOTHING")
      .run(identity.id, email);
  }
  const user = db.prepare("SELECT * FROM users WHERE id=? AND username=? AND password_hash='!'")
    .get(identity.id, email);
  if (!user) return res.status(403).json({
    code: "email_not_confirmed",
    error: "Complete email verification before signing in.",
  });
  return startSession(res, user, provider);
}

router.get("/mode", (req, res) => res.json({ data: { email: Boolean(supabase.config()) } }));
for (const operation of ["signup", "resend", "verify"]) {
  router.post("/" + operation, (req, res, next) =>
    useSupabase(req, res, operation).catch(next),
  );
}
router.post("/login", (req, res, next) => {
  if (supabase.config()) return useSupabase(req, res, "login").catch(next);
  const key = req.ip;
  const now = Date.now();
  for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
  const prior = attempts.get(key);
  if (prior && prior.count >= 20)
    return res
      .status(429)
      .json({ error: "Too many login attempts. Try again in 15 minutes." });
  const { username, password } = req.body;
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    password.length > 1024
  )
    return res.status(400).json({ error: "Username and password required" });
  const user = db.prepare("SELECT * FROM users WHERE username=?").get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    attempts.set(key, {
      count: (prior?.count || 0) + 1,
      until: prior?.until || now + 900000,
    });
    return res.status(401).json({ error: "Invalid credentials" });
  }
  attempts.delete(key);
  return startSession(res, user);
});
router.get("/me", authenticateToken, (req, res) =>
  res.json({ data: req.user }),
);
router.get("/users", authenticateToken, (req, res) =>
  res.json({
    data: db.prepare("SELECT id,username FROM users ORDER BY username").all(),
  }),
);
router.post("/logout", (req, res) => {
  res.clearCookie("notion_session", cookieOptions);
  res.status(204).send();
});
router.post("/password", authenticateToken, async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  if (
    typeof currentPassword !== "string" ||
    typeof newPassword !== "string" ||
    newPassword.length < 12 ||
    newPassword.length > 256
  )
    return res
      .status(400)
      .json({ error: "Use a password of 12–256 characters" });
  const provider = supabase.config();
  try {
    if (provider) {
      const login = await supabase.request(provider, "token?grant_type=password", {
        email: req.user.username,
        password: currentPassword,
      });
      if (!login.ok || login.data.user?.id !== user.id || !login.data.access_token) {
        return res.status(403).json({ error: "Current password is incorrect" });
      }
      const update = await supabase.request(provider, "user", { password: newPassword }, login.data.access_token, "PUT");
      if (!update.ok) return res.status(400).json({ error: "Supabase rejected the new password." });
      db.prepare("UPDATE users SET auth_version=auth_version+1 WHERE id=?").run(user.id);
    } else {
      if (!bcrypt.compareSync(currentPassword, user.password_hash))
        return res.status(403).json({ error: "Current password is incorrect" });
      db.prepare(
        "UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?",
      ).run(bcrypt.hashSync(newPassword, 12), user.id);
    }
  } catch (error) {
    return next(error);
  }
  res.clearCookie("notion_session", cookieOptions);
  res.json({ data: "Password changed. Sign in again." });
});
module.exports = router;
