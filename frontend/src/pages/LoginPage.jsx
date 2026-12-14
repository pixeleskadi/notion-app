import React, { useEffect, useState } from "react";
import GoogleSignIn from "../components/shared/GoogleSignIn";
import { useAuth } from "../context/AuthContext";
import { Link, Navigate, useNavigate } from "react-router-dom";
import api from "../utils/api";

export default function LoginPage({ signup = false }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [registration, setRegistration] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get("/auth/registration", { signal: controller.signal })
      .then(({ data }) => setRegistration(Boolean(data.data.enabled)))
      .catch(() => { if (!controller.signal.aborted) setRegistration(false); });
    return () => controller.abort();
  }, []);

  if (user) return <Navigate to="/home" replace />;
  if (signup && registration === false) return <Navigate to="/login" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    const problem = await (signup ? register(identifier, password) : login(identifier, password));
    if (!problem) navigate("/home", { replace: true });
    else setError(problem);
    setLoading(false);
  };

  return (
    <main className="workspace-canvas min-h-dvh flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <img src="/workspace-192.png" alt="" className="w-12 h-12 rounded-xl mb-6" />
        <h1 className="text-3xl font-bold tracking-tight">{signup ? "Create your account" : "Personal Workspace"}</h1>
        <form onSubmit={submit} className="space-y-5 mt-7">
          <label className="block text-sm font-medium">
            {signup ? "Email address" : "Email or username"}
            <input
              name={signup ? "email" : "username"} type={signup ? "email" : "text"}
              autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={identifier} onChange={(event) => setIdentifier(event.target.value)} required
              maxLength={254}
              className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 bg-transparent dark:border-gray-600"
            />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              name="password" type="password" autoComplete={signup ? "new-password" : "current-password"}
              value={password} onChange={(event) => setPassword(event.target.value)} required
              minLength={signup ? 12 : undefined} maxLength={signup ? 72 : 1024}
              aria-describedby={signup ? "signup-password-hint" : undefined}
              className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 bg-transparent dark:border-gray-600"
            />
            {signup && <span id="signup-password-hint" className="mt-1.5 block text-xs text-gray-500 dark:text-gray-400">Use at least 12 characters.</span>}
          </label>
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <button type="submit" disabled={loading || (signup && registration !== true)}
            className="w-full rounded-lg bg-emerald-800 hover:bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-70">
            {signup ? (loading ? "Creating account…" : "Create account") : (loading ? "Signing in…" : "Sign in")}
          </button>
        </form>
        <GoogleSignIn onSignedIn={() => navigate("/home", { replace: true })} />
        {signup ? (
          <p className="mt-5 text-sm">Already have an account? <Link className="underline" to="/login">Sign in</Link></p>
        ) : registration && (
          <p className="mt-5 text-sm">New to Personal Workspace? <Link className="underline" to="/signup">Sign up</Link></p>
        )}
      </div>
    </main>
  );
}
