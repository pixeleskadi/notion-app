const prefix = "workspace-offline:";
const optIn = prefix + "enabled";
const cookieSession = "workspace-session";
const TTL = 7 * 86400000;
const maxEntry = 1024 * 1024;
const maxTotal = 3 * maxEntry;

function session() {
  try {
    const token = localStorage.getItem("notion_token");
    if (!token) {
      const saved = JSON.parse(localStorage.getItem(cookieSession));
      return typeof saved?.id === "string" && saved.expiresAt > Date.now() ? saved.id : null;
    }
    const segment = token?.split(".")[1] || "";
    const { id, exp } = JSON.parse(atob(segment.replaceAll("-", "+").replaceAll("_", "/")));
    return typeof id === "string" && exp > Date.now() / 1000 ? id : null;
  } catch { return null; }
}
export const offlineEnabled = () => !!session() && localStorage.getItem(optIn) === session();

export function rememberOfflineSession(id, expiresAt) {
  const previous = session();
  if (previous && previous !== id) clearOfflineWorkspace();
  if (Number.isFinite(expiresAt)) localStorage.setItem(cookieSession, JSON.stringify({ id, expiresAt }));
}

export function forgetOfflineSession() {
  localStorage.removeItem(cookieSession);
  clearOfflineWorkspace();
}

export function clearOfflineWorkspace() {
  for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
}
export function setOfflineWorkspace(enabled) {
  if (!enabled) return clearOfflineWorkspace();
  const user = session();
  if (user) localStorage.setItem(optIn, user);
}

function read(key) {
  if (!offlineEnabled()) return null;
  try {
    const value = JSON.parse(localStorage.getItem(prefix + key));
    if (value && value.owner === session() && (key.startsWith("draft/") || Date.now() - value.savedAt < TTL)) return value.data;
  } catch {}
  return null;
}
function store(key, data) {
  if (!offlineEnabled()) return false;
  try {
    const entry = JSON.stringify({ owner:session(), savedAt:Date.now(), data });
    if (entry.length > maxEntry) return false;
    const entries = Object.keys(localStorage).filter((item) => item.startsWith(prefix) && item !== optIn && item !== prefix + key)
      .map((item) => ({item,value:localStorage.getItem(item)}));
    let remaining = entries.reduce((total,item)=>total+item.value.length,entry.length);
    const cache = entries.filter(({item}) => !item.startsWith(prefix + "draft/"))
      .sort((a,b)=>JSON.parse(a.value).savedAt-JSON.parse(b.value).savedAt);
    for (const {item,value} of cache) {
      if (remaining <= maxTotal) break;
      localStorage.removeItem(item); remaining -= value.length;
    }
    if (remaining > maxTotal) return false;
    localStorage.setItem(prefix + key, entry);
    return true;
  } catch { return false; }
}

function cacheKey(config) {
  const url = config.url || "";
  const method = config.method?.toLowerCase();
  if (method === "get" && (/^\/auth\/me$|^\/pages(?:\/[^/?]+(?:\/blocks)?)?$|^\/databases\/(?:records\/[^/?]+|[^/?]+\/(?:schema|views|sources))$/.test(url)))
    return "read/" + url + JSON.stringify(config.params || {});
  if (method === "post" && /^\/databases\/[^/?]+\/query$/.test(url))
    return "query/" + url + config.data;
  return null;
}

export function captureOfflineResponse(response) {
  if (response.config.url === "/auth/me" && response.data?.data?.id !== session()) return;
  const key = cacheKey(response.config);
  if (key) store(key, response.data);
}
export function offlineResponse(error) {
  if (error.response || error.code === "ERR_CANCELED" || !error.config) return null;
  const key = cacheKey(error.config);
  const data = key && read(key);
  return data ? { data, status:200, config:error.config, headers:{ "x-workspace-offline":"true" } } : null;
}
export const loadBlockDraft = (pageId) => read("draft/" + pageId);
export const storeBlockDraft = (pageId, data) => store("draft/" + pageId, data);
export const clearBlockDraft = (pageId) => {
  if (offlineEnabled()) localStorage.removeItem(prefix + "draft/" + pageId);
};
