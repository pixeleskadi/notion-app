const { app, BrowserWindow, dialog, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { parseApiUrl, startWorkspaceServer } = require("./workspace-server.cjs");

let server;
let window;
const desktopPort = 32817;
function openExternal(value) {
  const url = new URL(value);
  if (url.protocol === "https:") void shell.openExternal(url.href);
}

async function start() {
  const config = app.isPackaged
    ? JSON.parse(fs.readFileSync(path.join(__dirname, "bundle/workspace.json"), "utf8"))
    : { apiUrl: process.env.WORKSPACE_API_URL };
  const backend = parseApiUrl(config.apiUrl, !app.isPackaged);
  const frontend = path.join(__dirname, app.isPackaged ? "bundle/frontend" : "../frontend/dist");
  const workspace = await startWorkspaceServer(frontend, backend, desktopPort);
  server = workspace.server;
  window = new BrowserWindow({
    title: "Personal Workspace",
    width: 1280,
    height: 850,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.session.setPermissionCheckHandler(() => false);
  window.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  const restrictNavigation = (event, url) => {
    if (new URL(url).origin !== workspace.origin) {
      event.preventDefault();
      openExternal(url);
    }
  };
  window.webContents.on("will-navigate", restrictNavigation);
  window.webContents.on("will-redirect", restrictNavigation);
  await window.loadURL(workspace.origin);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox("Personal Workspace could not start", error.message);
    app.exit(1);
  });
}

app.on("window-all-closed", () => {
  server?.closeAllConnections();
  server?.close();
  app.quit();
});
