const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");

const lifetime = 5 * 60 * 1000;
const token = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("base64url");
const validToken = (value) => typeof value === "string" && /^[\w-]{43}$/.test(value);

function configuration(env = process.env) {
  const clientId = env.GOOGLE_SIGNIN_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_SIGNIN_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  try {
    const origin = new URL(env.PUBLIC_APP_URL);
    if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/")
      return null;
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
    if (origin.protocol !== "https:" && !(origin.protocol === "http:" && loopback)) return null;
    return { clientId, clientSecret, redirectUri: origin.origin + "/api/auth/google/callback" };
  } catch {
    return null;
  }
}

function createGoogleSignIn({
  clientFor = ({ clientId, clientSecret, redirectUri }) => new OAuth2Client(clientId, clientSecret, redirectUri),
  now = Date.now,
} = {}) {
  const byState = new Map();
  const byTicket = new Map();
  const active = (flow) => flow && flow.expiresAt > now();
  function discard(flow) {
    byTicket.delete(flow.ticketHash);
    byState.delete(flow.stateHash);
  }

  function begin(config, key, account = null) {
    for (const flow of byTicket.values()) if (!active(flow)) discard(flow);
    if (byTicket.size >= 250 || [...byTicket.values()].filter((flow) => flow.key === key).length >= 6) return null;
    const state = token();
    const ticket = token();
    const verifier = token();
    const nonce = token();
    const client = clientFor(config);
    const url = client.generateAuthUrl({
      scope: ["openid", "email"],
      response_type: "code",
      access_type: "online",
      prompt: "select_account",
      state,
      code_challenge: digest(verifier),
      code_challenge_method: "S256",
      nonce,
    });
    const flow = {
      key, account, verifier, nonce, client, clientId: config.clientId,
      stateHash: digest(state), ticketHash: digest(ticket),
      expiresAt: now() + lifetime, status: "pending",
    };
    byState.set(flow.stateHash, flow);
    byTicket.set(flow.ticketHash, flow);
    return { url, ticket };
  }

  async function authorize(state, code) {
    const flow = validToken(state) ? byState.get(digest(state)) : null;
    if (!active(flow)) return false;
    byState.delete(flow.stateHash);
    if (typeof code !== "string" || !code || code.length > 2048) {
      flow.status = "failed";
      return false;
    }
    try {
      const { tokens } = await flow.client.getToken({ code, codeVerifier: flow.verifier });
      if (!tokens.id_token || !active(flow)) throw new Error();
      const ticket = await flow.client.verifyIdToken({ idToken: tokens.id_token, audience: flow.clientId });
      const identity = ticket.getPayload();
      if (!identity || identity.nonce !== flow.nonce || identity.email_verified !== true ||
          typeof identity.email !== "string" || !identity.email || identity.email.length > 254 ||
          typeof identity.sub !== "string" || !identity.sub)
        throw new Error();
      const confirmation = randomBytes(4).toString("hex").toUpperCase();
      flow.subject = identity.sub;
      flow.email = identity.email.toLowerCase();
      flow.googleHosted = flow.email.endsWith("@gmail.com") || Boolean(identity.hd);
      flow.confirmationHash = digest(confirmation);
      flow.attempts = 0;
      flow.status = "authorized";
      return confirmation;
    } catch {
      flow.status = "failed";
      return false;
    } finally {
      delete flow.verifier;
      delete flow.nonce;
      delete flow.client;
    }
  }

  function complete(ticket, accountId = null, code) {
    const flow = validToken(ticket) ? byTicket.get(digest(ticket)) : null;
    if (!active(flow) || (flow.account?.id ?? null) !== accountId) return { status: "expired" };
    if (flow.status === "pending") return { status: "pending" };
    if (flow.status === "authorized") {
      const confirmation = typeof code === "string" && /^[a-f0-9]{8}$/i.test(code.trim()) ? code.trim().toUpperCase() : "";
      if (!timingSafeEqual(Buffer.from(digest(confirmation)), Buffer.from(flow.confirmationHash))) {
        flow.attempts += 1;
        if (flow.attempts >= 5) {
          discard(flow);
          return { status: "expired" };
        }
        return { status: "incorrect" };
      }
    }
    discard(flow);
    return {
      status: flow.status, subject: flow.subject, account: flow.account,
      email: flow.email, googleHosted: flow.googleHosted,
    };
  }

  return { begin, authorize, complete };
}

module.exports = { configuration, createGoogleSignIn };
