const fs = require("node:fs");
const path = require("node:path");
const { parseApiUrl } = require("./workspace-server.cjs");

const apiUrl = parseApiUrl(process.env.WORKSPACE_API_URL);
const frontend = path.join(__dirname, "../frontend/dist");
if (!fs.existsSync(path.join(frontend, "index.html"))) {
  throw new Error("Build the frontend before packaging the Windows app.");
}
const output = path.join(__dirname, "bundle");
fs.mkdirSync(output, { recursive: true });
fs.cpSync(frontend, path.join(output, "frontend"), { recursive: true });
fs.writeFileSync(path.join(output, "workspace.json"), JSON.stringify({ apiUrl: apiUrl.href }));
