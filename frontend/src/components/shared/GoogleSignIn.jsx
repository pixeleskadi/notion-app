import React, { useEffect, useState } from "react";
import api from "../../utils/api";
import { useAuth } from "../../context/AuthContext";

export default function GoogleSignIn({ link = false, onSignedIn }) {
  const { user, setUser, acceptSession } = useAuth();
  const [enabled, setEnabled] = useState(null);
  const [signup, setSignup] = useState(false);
  const [flow, setFlow] = useState(null);
  const [opening, setOpening] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    api.get("/auth/google/status")
      .then(({ data }) => {
        if (!active) return;
        setEnabled(Boolean(data.data.enabled));
        setSignup(Boolean(data.data.signup));
      })
      .catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, []);

  const linked = link && user?.googleLinked;
  if (!linked && enabled !== true) {
    return !link && enabled === false ? (
      <p className="mt-5 text-center text-sm text-gray-500">Google sign-in needs server setup.</p>
    ) : null;
  }
  const run = async (action) => {
    setBusy(true);
    setError("");
    setMessage("");
    try { await action(); }
    catch (problem) {
      setError(problem.response?.data?.error || "Could not reach your workspace. Try again.");
      if (problem.response?.status === 410) setFlow(null);
    } finally { setBusy(false); }
  };
  const start = async (event) => {
    event?.preventDefault();
    await run(async () => {
      const { data } = await api.post(link ? "/auth/google/link" : "/auth/google/start",
        link ? { currentPassword: password } : {});
      setFlow(data.data);
      setPassword("");
    });
  };
  const complete = (event) => {
    event.preventDefault();
    run(async () => {
      const { data } = await api.post(link ? "/auth/google/link/complete" : "/auth/google/complete",
        { ticket: flow.ticket, code });
      setFlow(null);
      setOpening(false);
      setCode("");
      if (link) {
        setUser(data.data.user);
        setMessage("Google account linked.");
      } else {
        acceptSession(data.data);
        onSignedIn?.();
      }
    });
  };
  const unlink = (event) => {
    event.preventDefault();
    run(async () => {
      const { data } = await api.delete("/auth/google/link", { data: { currentPassword: password } });
      acceptSession(data.data);
      setOpening(false);
      setPassword("");
      setMessage("Google account disconnected.");
    });
  };

  const button = "rounded-lg border border-gray-300 dark:border-gray-600 px-4 py-2 text-sm font-medium disabled:opacity-50";
  const field = "mt-1 block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-transparent px-3 py-2";
  return (
    <section aria-label="Google sign-in" className={link ? "border rounded-xl p-5 mb-6" : "mt-5"}>
      {link && <h2 className="text-xl font-semibold mb-3">Google sign-in</h2>}
      {linked && <p className="text-sm mb-3">Google account linked.</p>}
      {linked && user.hasPassword === false ? (
        <p className="text-sm">{user.email} is your sign-in email.</p>
      ) : flow ? (
        <div className="space-y-3">
          <a className={`${button} inline-block`} href={flow.url} target="_blank" rel="noopener noreferrer">Open Google in browser</a>
          <form onSubmit={complete} className="space-y-3 max-w-sm">
            <label className="block text-sm">Code shown in the browser
              <input className={field} name="code" autoComplete="one-time-code" required maxLength={8}
                pattern="[A-Fa-f0-9]{8}" value={code} onChange={(event) => setCode(event.target.value)} />
            </label>
            <button type="submit" className={button} disabled={busy}>Finish {link ? "linking" : "signing in"}</button>
            <button type="button" className="ml-3 text-sm underline"
              onClick={() => { setFlow(null); setCode(""); setError(""); }}>Cancel</button>
          </form>
        </div>
      ) : link && opening ? (
        <form onSubmit={linked ? unlink : start} className="space-y-3 max-w-sm">
          <label className="block text-sm">Current workspace password
            <input className={field} type="password" autoComplete="current-password" value={password}
              onChange={(event) => setPassword(event.target.value)} required />
          </label>
          <button className={button} disabled={busy}>{linked ? "Disconnect Google" : "Link Google account"}</button>
          <button type="button" className="ml-3 text-sm underline"
            onClick={() => { setOpening(false); setPassword(""); setError(""); }}>Cancel</button>
        </form>
      ) : (
        <button type="button" disabled={busy}
          className={`${button} ${link ? "" : "w-full"}`}
          onClick={link ? () => setOpening(true) : start}>
          {linked ? "Disconnect Google" : link ? "Link Google account" : "Continue with Google"}
        </button>
      )}
      {!link && signup && !flow && <p className="mt-2 text-xs text-gray-500">Create an account or sign in with Google. This device stays signed in for 30 days.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </section>
  );
}
