import React, { useEffect, useState } from "react";

export default function WorkspaceUpdate() {
  const [available, setAvailable] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const current = document.querySelector('meta[name="workspace-build"]')?.content;
    if (!current) return;
    let active = true;
    let inFlight = false;
    const check = async () => {
      if (!active || document.hidden || inFlight) return;
      inFlight = true;
      const request = new AbortController();
      const timeout = window.setTimeout(() => request.abort(), 10_000);
      try {
        const response = await fetch("/workspace-build.json", {
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal: request.signal,
        });
        if (!response.ok) return;
        const { version } = await response.json();
        if (active && /^[a-f0-9]{16}$/.test(version)) setAvailable(version !== current);
      } catch {
        // The client can continue using its current build while offline.
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;
      }
    };
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    void check();
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, []);

  if (!available) return null;
  const apply = () => {
    if (document.querySelector("[data-workspace-uncommitted]")) {
      setBlocked(true);
      return;
    }
    window.location.reload();
  };

  return (
    <aside aria-label="Workspace update"
      className="fixed bottom-4 right-4 z-[90] max-w-[calc(100vw-2rem)] rounded-lg bg-emerald-950 text-white shadow-xl px-4 py-3">
      <div className="flex items-center gap-4">
        <p role="status" className="text-sm">Workspace update available</p>
        <button type="button" onClick={apply}
          className="rounded bg-white px-2.5 py-1 text-sm font-medium text-emerald-950">Apply update</button>
      </div>
      {blocked && <p role="alert" className="mt-1 text-sm">Save or recover your edits, then apply the update.</p>}
    </aside>
  );
}
