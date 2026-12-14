import GoogleSignIn from "../components/shared/GoogleSignIn";
import InstallWorkspace from "../components/shared/InstallWorkspace";
import { offlineEnabled, setOfflineWorkspace } from "../utils/offlineWorkspace.js";
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/layout/Sidebar";
import api from "../utils/api";
import { useAuth } from "../context/AuthContext";
import { usePages } from "../context/PageContext";
export default function SettingsPage() {
  const [offline, setOffline] = useState(offlineEnabled);
  async function toggleOffline(enabled) {
    setOfflineWorkspace(enabled);
    setOffline(offlineEnabled());
    if (enabled) {
      try { await Promise.all([api.get("/auth/me"),api.get("/pages")]); }
      catch { setError("Could not cache workspace metadata. Try again while online."); }
    }

  }
  const [calendar, setCalendar] = useState(null),
    [trash, setTrash] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [password, setPassword] = useState({
      currentPassword: "",
      newPassword: "",
    });
  const { user, logout, changeEmail } = useAuth();
  const [email, setEmail] = useState(user?.email || "");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailSaved, setEmailSaved] = useState(false);
  const { refetch, pages } = usePages();
  const load = async () => {
    try {
      const [c, t] = await Promise.all([
        api.get("/calendar/status"),
        api.get("/pages/trash"),
      ]);
      setCalendar(c.data.data);
      setTrash(t.data.data);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const run = async (fn) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };
  const download = async () => {
    const res = await api.get("/export/workspace", { responseType: "blob" });
    const url = URL.createObjectURL(res.data),
      a = document.createElement("a");
    a.href = url;
    a.download = "personal-workspace.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="flex min-h-screen workspace-canvas">
      <Sidebar />
      <main className="ml-60 flex-1 p-8 max-w-4xl text-gray-800 dark:text-gray-100">
        <h1 className="text-3xl font-bold mb-8">Personal workspace settings</h1>
        {error && (
          <p role="alert" className="p-3 bg-red-50 text-red-700 rounded mb-4">
            {error}
          </p>
        )}
        {user?.hasPassword !== false && <section className="border rounded-xl p-5 mb-6">
          <h2 className="text-xl font-semibold">Sign-in email</h2>
          <p className="text-sm text-gray-500 my-3">Use this email and your existing password to sign in on your devices.</p>
          <form className="flex flex-col gap-3 max-w-sm" onSubmit={(event) => {
            event.preventDefault();
            setEmailSaved(false);
            run(async () => {
              await changeEmail(email, emailPassword);
              setEmail(email.trim().toLowerCase());
              setEmailPassword("");
              setEmailSaved(true);
            });
          }}>
            <label className="block text-sm">Email address
              <input type="email" autoComplete="email" required maxLength={254} value={email}
                onChange={(event) => { setEmail(event.target.value); setEmailSaved(false); }}
                className="block mt-1 w-full p-2 border rounded bg-transparent" />
            </label>
            <label className="block text-sm">Current password
              <input type="password" autoComplete="current-password" required value={emailPassword}
                onChange={(event) => setEmailPassword(event.target.value)}
                className="block mt-1 w-full p-2 border rounded bg-transparent" />
            </label>
            <button disabled={busy} className="px-4 py-2 bg-gray-100 dark:bg-gray-800 rounded">Save email</button>
            {emailSaved && <p role="status" className="text-sm">Email saved.</p>}
          </form>
        </section>}
        <GoogleSignIn link />
        <InstallWorkspace />
        <section className="border rounded-xl p-5 mb-6">
          <h2 className="text-xl font-semibold">Google Calendar</h2>
          <p className="text-sm text-gray-500 my-3">
            View events from your existing Google calendars. Publish dated
            database items explicitly to a dedicated “Personal workspace” Google
            calendar. Existing events are never edited automatically.
          </p>
          {calendar?.connected ? (
            <>
              <p>
                Connected ·{" "}
                <Link className="text-blue-600 underline" to="/calendar">
                  Open calendar
                </Link>
              </p>
              <button
                disabled={busy}
                className="mt-3 text-red-600"
                onClick={() => {
                  if (
                    confirm(
                      "Disconnect Google Calendar? Published events remain in Google.",
                    )
                  )
                    run(async () => {
                      await api.delete("/calendar/connection");
                      await load();
                    });
                }}
              >
                Disconnect
              </button>
            </>
          ) : (
            <button
              disabled={busy || !calendar?.configured}
              className="px-4 py-2 bg-blue-600 disabled:opacity-50 text-white rounded"
              onClick={() =>
                run(async () => {
                  const r = await api.post("/calendar/connect");
                  window.location.assign(r.data.data.url);
                })
              }
            >
              Connect Google Calendar
            </button>
          )}
          {calendar && !calendar.configured && (
            <p className="text-sm mt-3 text-amber-700">
              Google connection needs server setup. Follow the Google Calendar
              section of the project README before connecting.
            </p>
          )}
        </section>
        <section className="border rounded-xl p-5 mb-6">
          <h2 className="text-xl font-semibold">Export and recovery</h2>
          <p className="text-sm text-gray-500 my-3">
            Export pages, database definitions and values, templates, comments
            and uploaded files to a portable ZIP. The ZIP does not contain
            passwords or calendar credentials.
          </p>
          <button
            disabled={busy}
            onClick={() => run(download)}
            className="px-4 py-2 bg-gray-100 dark:bg-gray-800 rounded"
          >
            Download workspace ZIP
          </button>
          <div className="py-4">
            <label><input type="checkbox" checked={offline} onChange={(event)=>toggleOffline(event.target.checked)}/> Save recently viewed workspace content on this device</label>
            <p className="text-sm text-gray-500">Opened pages and pending block edits can be recovered offline. Disable this on shared devices. Signing out clears the stored content.</p>
          </div>
          <h3 className="font-semibold mt-6 mb-2">Trash</h3>
          <p className="text-sm text-gray-500 mb-3">
            Pages remain recoverable here. Restore a parent before its child
            pages.
          </p>
          {trash.length === 0 ? (
            <p>No trashed pages.</p>
          ) : (
            trash
              .filter((p) => !trash.some((t) => t.id === p.parent_id))
              .map((p) => (
                <div key={p.id} className="flex justify-between py-2 border-b">
                  <span>
                    {p.icon} {p.title}
                  </span>
                  <button
                    disabled={busy}
                    className="text-blue-600"
                    onClick={() =>
                      run(async () => {
                        await api.post(`/pages/${p.id}/restore`);
                        await refetch();
                        await load();
                      })
                    }
                  >
                    Restore
                  </button>
                </div>
              ))
          )}
          <h3 className="font-semibold mt-6 mb-2">Archived pages</h3>
          {pages
            .filter((p) => p.archived_at)
            .map((p) => (
              <Link
                key={p.id}
                className="block py-1 text-blue-600"
                to={
                  p.type === "database"
                    ? `/databases/${p.id}`
                    : `/pages/${p.id}`
                }
              >
                {p.title}
              </Link>
            ))}
        </section>
        {user?.hasPassword !== false && <section className="border rounded-xl p-5">
          <h2 className="text-xl font-semibold mb-3">Change password</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api.post("/auth/password", password);
                logout();
              });
            }}
            className="flex flex-col gap-3 max-w-sm"
          >
            <input
              aria-label="Current password"
              type="password"
              autoComplete="current-password"
              placeholder="Current password"
              required
              value={password.currentPassword}
              onChange={(e) =>
                setPassword({ ...password, currentPassword: e.target.value })
              }
              className="p-2 border rounded bg-transparent"
            />
            <input
              aria-label="New password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              placeholder="New password (12+ characters)"
              value={password.newPassword}
              onChange={(e) =>
                setPassword({ ...password, newPassword: e.target.value })
              }
              className="p-2 border rounded bg-transparent"
            />
            <button
              disabled={busy}
              className="px-4 py-2 bg-gray-100 dark:bg-gray-800 rounded"
            >
              Change password and sign out
            </button>
          </form>
        </section>}
      </main>
    </div>
  );
}
