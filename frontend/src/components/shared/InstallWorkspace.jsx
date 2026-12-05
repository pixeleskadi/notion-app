import { useEffect, useState } from "react";

let installPrompt = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("appinstalled", () => { installPrompt = null; });

export default function InstallWorkspace() {
  const [prompt, setPrompt] = useState(installPrompt);
  const [installed, setInstalled] = useState(() =>
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
  useEffect(() => {
    const ready = (event) => {
      event.preventDefault();
      setPrompt(event);
    };
    const complete = () => {
      setPrompt(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", complete);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", complete);
    };
  }, []);

  async function install() {
    const request = prompt;
    installPrompt = null;
    setPrompt(null);
    try {
      await request.prompt();
      const choice = await request.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      // Browser menus remain available when an install prompt expires.
    }
  }

  return (
    <section className="border rounded-xl p-5 mb-6" aria-label="Desktop app">
      <h2 className="text-xl font-semibold">Desktop app</h2>
      {installed ? (
        <p className="mt-2 text-sm text-gray-500">Workspace is installed on this device.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-500">
            Install Workspace on each computer and sign in with your own account.
          </p>
          {prompt && (
            <button type="button" className="mt-3 px-4 py-2 rounded bg-blue-600 text-white" onClick={install}>
              Install Workspace
            </button>
          )}
          <ul className="mt-3 space-y-1 text-sm">
            <li>Mac Safari · Share → Add to Dock</li>
            <li>Windows Edge · More tools → Apps → Install this site as an app</li>
          </ul>
        </>
      )}
    </section>
  );
}
