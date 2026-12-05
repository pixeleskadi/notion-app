function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const allowedEmails = (process.env.SUPABASE_ALLOWED_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (!url && !key && !allowedEmails.length) return null;
  const origin = new URL(url || "https://invalid.local");
  if (!url || origin.protocol !== "https:" || origin.href !== origin.origin + "/" ||
      !key?.startsWith("sb_publishable_") || !allowedEmails.length) {
    throw new Error("Set a Supabase HTTPS project URL, publishable key, and allowed email addresses");
  }
  return { origin: origin.origin, key, allowedEmails };
}

async function request(provider, path, body, accessToken, method = "POST") {
  const response = await fetch(provider.origin + "/auth/v1/" + path, {
    method,
    headers: {
      apikey: provider.key,
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: "Bearer " + accessToken } : {}),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (response.status >= 500) throw new Error("Supabase Auth is unavailable");
  const data = await response.json();
  return { status: response.status, ok: response.ok, data };
}

module.exports = { config, request };
