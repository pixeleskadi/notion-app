import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import api from "../utils/api";

const inputStyle = "block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 focus:border-indigo-600 focus:outline-none";
const titles = {
  login: "Sign in to your workspace",
  signup: "Create your workspace account",
  verify: "Verify your email address",
};
const buttons = { login: "Sign in", signup: "Create account", verify: "Verify email" };

export default function LoginPage() {
  const { startSession } = useAuth();
  const navigate = useNavigate();
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [emailMode, setEmailMode] = useState(null);
  const [step, setStep] = useState("login");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/auth/mode")
      .then((res) => setEmailMode(res.data.data.email))
      .catch(() => setError("Could not reach the workspace. Reload to try again."));
  }, []);

  async function submit(action) {
    setLoading(true);
    setError("");
    setMessage("");
    const credentials = emailMode ? { email: identity, password } : { username: identity, password };
    try {
      if (action === "signup" || action === "resend") {
        const body = action === "signup" ? credentials : { email: identity };
        await api.post("/auth/" + action, body);
        setPassword("");
        setStep("verify");
        setMessage("Open the confirmation link in your email, then sign in. If you received a code, enter it here.");
        return;
      }
      const body = action === "verify" ? { email: identity, code } : credentials;
      const result = await startSession("/auth/" + action, body);
      if (result.ok) {
        navigate("/home");
      } else {
        if (result.code === "email_not_confirmed") {
          setStep("verify");
          setPassword("");
        }
        setError(result.error || "Could not sign in. Try again.");
      }
    } catch (failure) {
      setError(failure.response?.data?.error || "Could not reach the workspace. Try again.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setStep(step === "login" ? "signup" : "login");
    setError("");
    setMessage("");
    setPassword("");
    setCode("");
  }

  return (
    <div className="min-h-screen grid place-items-center bg-gray-50 px-4">
      <div className="w-full max-w-xs space-y-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-gray-900">Personal Workspace</h1>
          <p className="mt-2 text-sm text-gray-600">{titles[step]}</p>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); submit(step); }} className="space-y-4">
          <label className="block space-y-2 text-sm font-medium text-gray-700">
            <span>{emailMode ? "Email" : "Username"}</span>
            <input
              type={emailMode ? "email" : "text"}
              autoComplete={emailMode ? "email" : "username"}
              value={identity}
              onChange={(event) => setIdentity(event.target.value)}
              readOnly={step === "verify"}
              required
              className={inputStyle}
            />
          </label>
          {step === "verify" ? (
            <label className="block space-y-2 text-sm font-medium text-gray-700">
              <span>Verification code (if sent)</span>
              <input inputMode="numeric" autoComplete="one-time-code" value={code}
                onChange={(event) => setCode(event.target.value)} required className={inputStyle} />
            </label>
          ) : (
            <label className="block space-y-2 text-sm font-medium text-gray-700">
              <span>Password</span>
              <input type="password" autoComplete={step === "signup" ? "new-password" : "current-password"}
                minLength={step === "signup" ? 12 : undefined} value={password}
                onChange={(event) => setPassword(event.target.value)} required className={inputStyle} />
            </label>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {message && <p role="status" className="text-sm text-gray-600">{message}</p>}
          <button type="submit" disabled={loading || emailMode === null}
            className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {loading ? "Please wait…" : buttons[step]}
          </button>
        </form>
        {emailMode ? (
          <div className="flex justify-center gap-4 text-sm text-indigo-600">
            {step === "verify" && <button disabled={loading} type="button" onClick={() => submit("resend")}>Resend code</button>}
            <button disabled={loading} type="button" onClick={switchMode}>
              {step === "login" ? "Create an account" : "Back to sign in"}
            </button>
          </div>
        ) : emailMode === false && (
          <p className="text-center text-sm text-gray-500">Use the account configured by your workspace owner.</p>
        )}
      </div>
    </div>
  );
}
