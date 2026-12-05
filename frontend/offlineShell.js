import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export default function offlineShell() {
  return {
    name: "workspace-offline-shell",
    generateBundle(_options, bundle) {
      const publicFiles = [
        "/workspace.webmanifest", "/workspace-192.png", "/workspace-512.png", "/workspace-512-maskable.png",
      ];
      const assets = [
        ...publicFiles,
        ...Object.keys(bundle).filter((name) => /\.(?:js|css|woff2?|svg)$/.test(name)).map((name) => "/" + name),
      ];
      const digest = createHash("sha256").update(assets.sort().join("\n"));
      digest.update(readFileSync(new URL("./index.html", import.meta.url)));
      for (const name of publicFiles)
        digest.update(readFileSync(new URL("./public" + name, import.meta.url)));
      const version = digest.digest("hex").slice(0, 16);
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
  if (event.request.mode === "navigate") event.respondWith(fetch(event.request).catch(() => caches.match("/index.html")));
  else if (assets.includes(url.pathname)) event.respondWith(caches.match(event.request).then(response => response || fetch(event.request)));
});` });
    },
  };
}
