import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

function release(bundle) {
  const publicFiles = [
    "/workspace.webmanifest", "/workspace-192.png", "/workspace-512.png", "/workspace-512-maskable.png",
  ];
  const assets = [
    ...publicFiles,
    ...Object.keys(bundle).filter((name) => name.startsWith("assets/") && /\.(?:js|css|woff2?|svg)$/.test(name)).map((name) => "/" + name),
  ].sort();
  const digest = createHash("sha256").update(assets.join("\n"));
  digest.update(readFileSync(new URL("./index.html", import.meta.url)));
  for (const name of publicFiles)
    digest.update(readFileSync(new URL("./public" + name, import.meta.url)));
  return { assets, version: digest.digest("hex").slice(0, 16) };
}

export default function offlineShell() {
  return {
    name: "workspace-offline-shell",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        if (!bundle) return;
        return [{ tag: "meta", attrs: { name: "workspace-build", content: release(bundle).version }, injectTo: "head" }];
      },
    },
    generateBundle(_options, bundle) {
      const { assets, version } = release(bundle);
      this.emitFile({ type: "asset", fileName: "workspace-build.json", source: JSON.stringify({ version }) });
      this.emitFile({ type:"asset", fileName:"workspace-worker.js", source:`
const cacheName = ${JSON.stringify("workspace-shell-" + version)};
const assets = ${JSON.stringify(assets)};
self.addEventListener("install", event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(["/index.html", ...assets])).then(() => self.skipWaiting())));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(key => key.startsWith("workspace-shell-") && key !== cacheName).map(key => caches.delete(key)))
).then(() => self.clients.claim())));
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  if (event.request.mode === "navigate") event.respondWith(fetch(event.request, { cache: "no-store" }).catch(() => caches.match("/index.html")));
  else if (assets.includes(url.pathname)) event.respondWith(caches.match(event.request).then(response => response || fetch(event.request)));
});` });
    },
  };
}
