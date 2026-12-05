const fs = require("fs");
const path = require("path");
const AdmZip = require("adm-zip");
const { v4: uuid } = require("uuid");
const {
  sanitizeContent,
  sanitizeRichHtml,
  safeUrl,
} = require("../utils/sanitize");
const { indexReferences } = require("./references");
const { runDatabaseSchema } = require("../db/databaseSchema");
const LIMIT_BYTES = 100 * 1024 * 1024;
const LIMIT_ENTRIES = 5000;
const ALLOWED_BLOCKS = new Set([
  "text",
  "heading1",
  "heading2",
  "heading3",
  "checklist",
  "toggle",
  "bullet",
  "numbered",
  "image",
  "code",
  "divider",
  "embed",
  "subpage",
  "columns",
  "inline_database",
  "focus_timer",
  "table",
  "quote",
  "callout",
  "equation",
  "toc",
  "file",
  "audio",
  "video",
  "bookmark",
  "synced",
  "breadcrumb",
]);
const ALLOWED_PROPERTIES = new Set([
  "title",
  "text",
  "number",
  "checkbox",
  "select",
  "status",
  "multi_select",
  "multiselect",
  "date",
  "person",
  "url",
  "email",
  "phone",
  "files",
  "place",
  "formula",
  "relation",
  "rollup",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
  "unique_id",
]);
const object = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
function fail(message) {
  const e = new Error(message);
  e.status = 400;
  throw e;
}
function json(value, fallback) {
  if (typeof value !== "string") return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
function normalPath(name) {
  const normalized = name.replace(/\\/g, "/");
  if (
    !name ||
    name.includes("\0") ||
    normalized.startsWith("/") ||
    /^[a-z]:/i.test(normalized) ||
    normalized.split("/").includes("..")
  )
    fail("ZIP entry contains an unsafe path");
  return path.posix.normalize(normalized).replace(/^\.\//, "");
}
function readArchive(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > LIMIT_BYTES)
    fail("ZIP must be between 1 byte and 100 MB");
  let zip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    fail("Invalid ZIP archive");
  }
  const entries = zip.getEntries();
  if (entries.length > LIMIT_ENTRIES)
    fail("ZIP contains more than 5000 entries");
  let size = 0;
  const files = new Map();
  for (const entry of entries) {
    const name = normalPath(entry.entryName);
    // Files are never extracted under archive paths. Reject traversal anyway, including raw names.
    if (entry.rawEntryName) normalPath(entry.rawEntryName.toString("utf8"));
    if (entry.isDirectory) continue;
    if (files.has(name)) fail("ZIP contains duplicate filenames");
    const declared = entry.header.size;
    if (
      !Number.isSafeInteger(declared) ||
      declared < 0 ||
      size + declared > LIMIT_BYTES
    )
      fail("Expanded ZIP exceeds 100 MB");
    size += declared;
    let data;
    try {
      data = entry.getData();
    } catch {
      fail("Corrupt or encrypted ZIP entry");
    }
    if (data.length !== declared || data.length > LIMIT_BYTES)
      fail("ZIP entry size does not match its header");
    files.set(name, data);
  }
  if (!files.size) fail("ZIP contains no files");
  return files;
}
function parseCSV(input) {
  const text = String(input).replace(/^\uFEFF/, "");
  const records = [];
  let record = [],
    field = "",
    state = "start";
  const finishField = () => {
    record.push(field);
    field = "";
    state = "start";
  };
  const finishRecord = () => {
    finishField();
    if (record.some((value) => value !== "") || record.length > 1)
      records.push(record);
    record = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (state === "quoted") {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else state = "closed";
      } else field += c;
    } else if (c === ",") finishField();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      finishRecord();
    } else if (c === '"') {
      if (state !== "start") fail("Unexpected quote in CSV field");
      state = "quoted";
    } else {
      if (state === "closed") fail("Unexpected text after closing CSV quote");
      field += c;
      state = "unquoted";
    }
    if (
      field.length > 2 * 1024 * 1024 ||
      record.length > 1000 ||
      records.length > 10000
    )
      fail("CSV exceeds import limits");
  }
  if (state === "quoted") fail("Unterminated quoted CSV field");
  if (field !== "" || record.length || state !== "start") finishRecord();
  if (!records.length) return { headers: [], rows: [], values: [] };
  const headers = records.shift().map((h, i) => h.trim() || `Column ${i + 1}`);
  if (new Set(headers).size !== headers.length)
    fail("CSV column names must be unique");
  if (records.some((r) => r.length > headers.length))
    fail("CSV row contains more fields than its header");
  return {
    headers,
    values: records,
    rows: records.map((r) =>
      Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])),
    ),
  };
}
const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const cleanTitle = (name) =>
  decode(name)
    .replace(/\s+[a-f\d]{32}$/i, "")
    .replace(/\s+[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i, "")
    .trim();
const notionId = (name) =>
  (
    decode(name).match(
      /([a-f\d]{32}|[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})(?:\.[^.]+)?$/i,
    )?.[1] || ""
  )
    .replace(/-/g, "")
    .toLowerCase();
function legacyPlan(files, warnings) {
  const pages = [],
    blocks = [],
    properties = [],
    rows = [];
  const paths = new Map(),
    ids = new Map(),
    documents = new Map();
  const mdFiles = [...files].filter(([n]) => /\.(md|markdown)$/i.test(n));
  const csvFiles = [...files].filter(
    ([n]) => /\.csv$/i.test(n) && !/_all\.csv$/i.test(n),
  );
  const titleFrom = (name, text = "") =>
    text.match(/^#\s+(.+)$/m)?.[1]?.trim() ||
    cleanTitle(path.posix.basename(name).replace(/\.[^.]+$/, "")) ||
    "Untitled";
  const addPage = (name, type, title) => {
    const p = { id: uuid(), type, title, parent_id: null };
    pages.push(p);
    paths.set(decode(name), p.id);
    paths.set(name, p.id);
    const old = notionId(name);
    if (old) ids.set(old, p.id);
    return p;
  };
  for (const [name, data] of mdFiles) {
    const text = data.toString("utf8");
    const page = addPage(name, "page", titleFrom(name, text));
    documents.set(name, { page, text });
  }
  for (const [name, data] of csvFiles) {
    const parsed = parseCSV(data.toString("utf8"));
    if (!parsed.headers.length) {
      warnings.push(`Empty CSV skipped: ${name}`);
      continue;
    }
    const database = addPage(name, "database", titleFrom(name));
    const folder = name.replace(/\.csv$/i, "");
    const definitions = [];
    parsed.headers.forEach((header, i) => {
      const vals = parsed.rows.map((r) => r[header]).filter((v) => v !== "");
      const lower = vals.map((v) => v.toLowerCase().trim());
      let type = "text";
      if (i === 0) type = "title";
      else if (
        vals.length &&
        lower.every((v) =>
          [
            "yes",
            "no",
            "true",
            "false",
            "checked",
            "unchecked",
            "✓",
            "✗",
            "☑",
            "☐",
          ].includes(v),
        )
      )
        type = "checkbox";
      else if (
        vals.length &&
        vals.every((v) => v.trim() !== "" && Number.isFinite(Number(v)))
      )
        type = "number";
      else if (
        vals.length &&
        /date|due|time/i.test(header) &&
        vals.every((v) => Number.isFinite(Date.parse(v)))
      )
        type = "date";
      else if (/status|priority|type/i.test(header)) type = "select";
      const p = {
        id: uuid(),
        database_id: database.id,
        name: header,
        type,
        is_title: i === 0 ? 1 : 0,
        position: i,
        config: type === "select" ? { options: [...new Set(vals)] } : {},
      };
      properties.push(p);
      definitions.push(p);
    });
    const candidates = [...documents].filter(([n]) =>
      decode(n).startsWith(decode(folder) + "/"),
    );
    const used = new Set();
    for (let i = 0; i < parsed.rows.length; i++) {
      const raw = parsed.rows[i];
      const title = String(raw[parsed.headers[0]] || "Untitled");
      const link = title.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const displayTitle = link ? link[1] : title;
      let match;
      if (link) {
        const resolved = path.posix.normalize(
          path.posix.join(path.posix.dirname(name), decode(link[2])),
        );
        match = candidates.find(
          ([n]) => decode(n) === resolved && !used.has(n),
        );
      }
      if (!match)
        match = candidates.find(
          ([n, d]) =>
            !used.has(n) &&
            (d.page.title === displayTitle ||
              cleanTitle(path.posix.basename(n).replace(/\.md$/i, "")) ===
                displayTitle),
        );
      const page = match
        ? match[1].page
        : addPage(`${folder}/${i}-${displayTitle}.md`, "page", displayTitle);
      if (match) used.add(match[0]);
      page.parent_id = database.id;
      const cells = {};
      definitions.forEach((p) => {
        let value = raw[p.name] ?? "";
        if (p.is_title) value = displayTitle;
        else if (p.type === "checkbox")
          value = ["yes", "true", "checked", "✓", "☑"].includes(
            value.trim().toLowerCase(),
          );
        else if (p.type === "number")
          value = value === "" ? null : Number(value);
        cells[p.id] = value;
      });
      rows.push({
        id: uuid(),
        database_id: database.id,
        page_id: page.id,
        cells,
        position: i,
      });
    }
    // Row-body pages that don't occur in a filtered CSV still belong to this source.
    for (const [name, d] of candidates) {
      if (used.has(name)) continue;
      const relative = decode(name).slice(decode(folder).length + 1);
      if (relative.includes("/")) continue;
      d.page.parent_id = database.id;
      rows.push({
        id: uuid(),
        database_id: database.id,
        page_id: d.page.id,
        cells: { [definitions[0].id]: d.page.title },
        position: rows.length,
      });
    }
  }
  const pageForStem = new Map();
  for (const [name, id] of paths)
    pageForStem.set(name.replace(/\.(md|markdown|csv)$/i, ""), id);
  for (const [name, id] of paths) {
    const p = pages.find((p) => p.id === id);
    if (p.parent_id) continue;
    let parent = path.posix.dirname(decode(name));
    while (parent !== "." && parent !== "/") {
      if (pageForStem.has(parent) && pageForStem.get(parent) !== id) {
        p.parent_id = pageForStem.get(parent);
        break;
      }
      parent = path.posix.dirname(parent);
    }
  }
  function targetFor(url, from) {
    const raw = decode(url).split("#")[0];
    let target = paths.get(
      path.posix.normalize(
        path.posix.join(path.posix.dirname(decode(from)), raw),
      ),
    );
    if (!target) {
      const old = notionId(raw);
      if (old) target = ids.get(old);
    }
    return target;
  }
  function inline(text, from) {
    const tokens = [];
    const keep = (value) => {
      tokens.push(value);
      return `\u0001${tokens.length - 1}\u0002`;
    };
    let s = String(text).replace(
      /\[([^\]]*)\]\(([^)]+)\)/g,
      (_, label, url) => {
        const target = targetFor(url, from);
        if (target)
          return keep(
            `<page-link pageid="${escapeHtml(target)}" title="${escapeHtml(label)}" type="${pages.find((p) => p.id === target)?.type === "database" ? "database" : "page"}"></page-link>`,
          );
        const href = safeUrl(url);
        if (href)
          return keep(
            `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
          );
        if (warnings.length < 100)
          warnings.push(
            `Unresolved internal link retained as text in ${from}: ${url}`,
          );
        return escapeHtml(label);
      },
    );
    s = escapeHtml(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>");
    s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => tokens[Number(i)] || "");
    return sanitizeRichHtml(s);
  }
  for (const [name, d] of documents) {
    const lines = d.text.replace(/\r\n/g, "\n").split("\n");
    const first = lines.findIndex((l) => /^#\s/.test(l));
    let i = first >= 0 ? first + 1 : 0;
    let metadata = true,
      position = 0;
    const push = (type, content) =>
      blocks.push({
        id: uuid(),
        page_id: d.page.id,
        type,
        content,
        position: position++,
      });
    while (i < lines.length) {
      const line = lines[i],
        t = line.trim();
      i++;
      if (!t) continue;
      // Only known CSV property headings at the beginning of a row page are metadata.
      const row = rows.find((r) => r.page_id === d.page.id);
      const known = row
        ? properties
            .filter((p) => p.database_id === row.database_id)
            .map((p) => p.name + ":")
        : [];
      if (metadata && known.some((prefix) => t.startsWith(prefix))) continue;
      metadata = false;
      if (t.startsWith("```")) {
        const lang = t.slice(3).trim() || "plaintext",
          code = [];
        while (i < lines.length && !lines[i].trim().startsWith("```"))
          code.push(lines[i++]);
        if (i < lines.length) i++;
        push("code", { language: lang, code: code.join("\n") });
        continue;
      }
      if (t === "$$") {
        const body = [];
        while (i < lines.length && lines[i].trim() !== "$$")
          body.push(lines[i++]);
        if (i < lines.length) i++;
        push("equation", { latex: body.join("\n") });
        continue;
      }
      const image = t.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (image) {
        const imagePath = path.posix.normalize(
          path.posix.join(path.posix.dirname(decode(name)), decode(image[2])),
        );
        push("image", { url: imagePath, caption: image[1] });
        continue;
      }
      if (t.startsWith("<aside")) {
        const body = [];
        while (i < lines.length && lines[i].trim() !== "</aside>")
          body.push(lines[i++]);
        if (i < lines.length) i++;
        push("callout", { text: inline(body.join("\n"), name), icon: "💡" });
        warnings.push(`Aside layout flattened to a callout in ${name}`);
        continue;
      }
      if (/^<\/?(?:details|summary)/i.test(t)) {
        push("text", inline(t.replace(/<[^>]+>/g, ""), name));
        warnings.push(`HTML disclosure layout imported as text in ${name}`);
        continue;
      }
      if (
        /^\|.*\|$/.test(t) &&
        i < lines.length &&
        /^\|?\s*:?-{2,}/.test(lines[i].trim())
      ) {
        const split = (l) =>
          l
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((x) => x.trim());
        const header = split(t);
        i++;
        const rs = [];
        while (i < lines.length && /^\|.*\|$/.test(lines[i].trim()))
          rs.push({ id: uuid(), cells: split(lines[i++]) });
        push("table", {
          hasHeader: true,
          headerRow: { id: uuid(), cells: header },
          rows: rs.length ? rs : [{ id: uuid(), cells: header.map(() => "") }],
        });
        continue;
      }
      const heading = t.match(/^(#{1,6})\s+(.+)/);
      if (heading) {
        push(
          "heading" + Math.min(3, heading[1].length),
          inline(heading[2], name),
        );
        continue;
      }
      const check = t.match(/^[-*]\s+\[([ x])\]\s*(.*)/i);
      if (check) {
        push("checklist", {
          checked: check[1].toLowerCase() === "x",
          text: inline(check[2], name),
        });
        continue;
      }
      if (/^[-*]\s/.test(t)) {
        push("bullet", inline(t.slice(2), name));
        continue;
      }
      if (/^\d+\.\s/.test(t)) {
        push("numbered", inline(t.replace(/^\d+\.\s/, ""), name));
        continue;
      }
      if (/^[-*_]{3,}$/.test(t)) {
        push("divider", "");
        continue;
      }
      if (/^>\s?/.test(t)) {
        push("quote", inline(t.replace(/^>\s?/, ""), name));
        continue;
      }
      push("text", inline(line, name));
    }
  }
  warnings.push(
    "Notion Markdown/CSV does not encode all relation, formula, permission, view and layout metadata. Those cannot be reconstructed reliably; typed columns are inferred conservatively.",
  );
  return {
    format: "personal-workspace-v1",
    pages,
    blocks,
    properties,
    rows,
    views: [],
    templates: [],
    comments: [],
    legacy: true,
  };
}
function validatePlan(raw) {
  if (!object(raw) || raw.format !== "personal-workspace-v1")
    fail("Unsupported workspace archive format");
  const plan = {
    ...raw,
    pages: Array.isArray(raw.pages)
      ? raw.pages.map((p) => (object(p) ? { ...p } : p))
      : raw.pages,
  };
  for (const key of [
    "pages",
    "blocks",
    "properties",
    "rows",
    "views",
    "templates",
    "comments",
    "forms",
  ]) {
    plan[key] = key === "pages" ? (plan.pages ?? []) : (raw[key] ?? []);
    if (!Array.isArray(plan[key]) || plan[key].length > 50000)
      fail(`Invalid ${key} collection`);
  }
  for (const key of ["container_sources", "assets", "sources"]) {
    if (
      raw[key] !== undefined &&
      (!Array.isArray(raw[key]) || raw[key].length > 50000)
    )
      fail("Invalid " + key + " collection");
  }
  for (const f of plan.forms)
    if (
      typeof f.database_id !== "string" ||
      !Array.isArray(json(f.questions, []))
    )
      fail("Invalid form questions");
  for (const link of plan.container_sources || [])
    if (
      !object(link) ||
      typeof link.container_id !== "string" ||
      typeof link.source_id !== "string"
    )
      fail("Invalid linked source");
  for (const asset of plan.assets || [])
    if (!object(asset) || typeof asset.filename !== "string")
      fail("Invalid asset metadata");
  if (!plan.pages.length) fail("Archive contains no pages");
  const sets = {};
  for (const key of [
    "pages",
    "blocks",
    "properties",
    "rows",
    "views",
    "templates",
    "comments",
    "forms",
  ]) {
    sets[key] = new Set();
    for (const item of plan[key]) {
      if (
        !object(item) ||
        typeof item.id !== "string" ||
        !item.id ||
        item.id.length > 200 ||
        sets[key].has(item.id)
      )
        fail(`Duplicate or invalid ${key} ID`);
      sets[key].add(item.id);
    }
  }
  const pageById = new Map(plan.pages.map((p) => [p.id, p]));
  for (const p of plan.pages) {
    if (!["page", "database"].includes(p.type) || typeof p.title !== "string")
      fail("Invalid page record");
    if (p.parent_id && !sets.pages.has(p.parent_id)) p.parent_id = null;
    let cursor = p;
    const visited = new Set();
    while (cursor?.parent_id) {
      if (visited.has(cursor.id)) fail("Page hierarchy contains a cycle");
      if (visited.size >= 256) fail("Page hierarchy exceeds 256 levels");
      visited.add(cursor.id);
      cursor = pageById.get(cursor.parent_id);
    }
  }
  for (const b of plan.blocks) {
    if (!sets.pages.has(b.page_id) || !ALLOWED_BLOCKS.has(b.type))
      fail("Invalid block record");
    if (b.parent_block_id && !sets.blocks.has(b.parent_block_id))
      fail("Block parent is absent from archive");
  }
  const blockById = new Map(plan.blocks.map((b) => [b.id, b]));
  for (const b of plan.blocks) {
    let cursor = b;
    const seen = new Set();
    while (cursor?.parent_block_id) {
      if (seen.has(cursor.id)) fail("Block hierarchy contains a cycle");
      if (seen.size >= 256) fail("Block hierarchy exceeds 256 levels");
      seen.add(cursor.id);
      cursor = blockById.get(cursor.parent_block_id);
      if (cursor?.page_id !== b.page_id)
        fail("Block parent belongs to another page");
    }
  }
  for (const p of plan.properties) {
    if (
      pageById.get(p.database_id)?.type !== "database" ||
      !ALLOWED_PROPERTIES.has(p.type) ||
      typeof p.name !== "string"
    )
      fail("Invalid property record");
    if (!object(json(p.config, {}))) fail("Invalid property configuration");
  }
  const recordPages = new Set();
  for (const r of plan.rows) {
    if (
      pageById.get(r.database_id)?.type !== "database" ||
      pageById.get(r.page_id)?.type !== "page" ||
      recordPages.has(r.page_id) ||
      !object(json(r.cells, {}))
    )
      fail("Invalid item record");
    recordPages.add(r.page_id);
  }
  for (const v of plan.views)
    if (
      pageById.get(v.database_id)?.type !== "database" ||
      !object(json(v.config, {})) ||
      !Array.isArray(json(v.sorts, []))
    )
      fail("Invalid saved view");
  for (const t of plan.templates)
    if (
      pageById.get(t.database_id)?.type !== "database" ||
      !Array.isArray(json(t.blocks, [])) ||
      !object(json(t.cells, {}))
    )
      fail("Invalid template");
  for (const c of plan.comments)
    if (
      !sets.pages.has(c.page_id) ||
      typeof c.content !== "string" ||
      c.content.length > 5000
    )
      fail("Invalid comment");
  return plan;
}
function imageType(data) {
  if (
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return ["image/png", ".png"];
  if (data[0] === 255 && data[1] === 216 && data[2] === 255)
    return ["image/jpeg", ".jpg"];
  if (["GIF87a", "GIF89a"].includes(data.subarray(0, 6).toString()))
    return ["image/gif", ".gif"];
  if (
    data.subarray(0, 4).toString() === "RIFF" &&
    data.subarray(8, 12).toString() === "WEBP"
  )
    return ["image/webp", ".webp"];
  return null;
}
function importArchive(db, userId, buffer, dataDir, { rootId } = {}) {
  if (!db.prepare("SELECT id FROM users WHERE id=?").get(userId))
    fail("Unknown importing user");
  const files = readArchive(buffer),
    warnings = [];
  let raw;
  const native = [...files.keys()].find((n) =>
    /(^|\/)workspace\.json$/.test(n),
  );
  if (native) {
    try {
      raw = JSON.parse(files.get(native).toString("utf8"));
    } catch {
      fail("Invalid workspace.json");
    }
  } else raw = legacyPlan(files, warnings);
  const exportedPageIds = new Set(
    Array.isArray(raw?.pages) ? raw.pages.filter(object).map((p) => p.id) : [],
  );
  if (
    object(raw) &&
    Array.isArray(raw.pages) &&
    raw.pages.some(
      (p) => object(p) && p.parent_id && !exportedPageIds.has(p.parent_id),
    )
  )
    warnings.push(
      "Pages whose parents are absent from the archive were imported at the workspace root.",
    );
  const plan = validatePlan(raw);
  const maps = {};
  for (const key of [
    "pages",
    "blocks",
    "properties",
    "rows",
    "views",
    "templates",
    "comments",
    "forms",
  ])
    maps[key] = new Map(plan[key].map((p) => [p.id, uuid()]));
  const pageIds = maps.pages,
    blockIds = maps.blocks,
    propertyIds = maps.properties,
    rowIds = maps.rows;
  function collectNested(value) {
    if (Array.isArray(value)) return value.forEach(collectNested);
    if (!object(value)) return;
    if (
      value.id &&
      ((value.type && Object.hasOwn(value, "content")) ||
        Array.isArray(value.cells)) &&
      !blockIds.has(value.id)
    )
      blockIds.set(value.id, uuid());
    Object.values(value).forEach(collectNested);
  }
  plan.blocks.forEach((b) => collectNested(json(b.content, b.content)));
  plan.templates.forEach((t) => collectNested(json(t.blocks, [])));
  const stage = path.join(dataDir, ".import-" + uuid());
  const imageDir = path.join(dataDir, "images");
  fs.mkdirSync(stage, { recursive: true, mode: 0o700 });
  fs.mkdirSync(imageDir, { recursive: true });
  const assetMap = new Map(),
    staged = [],
    written = [];
  let personWarning = false;
  try {
    for (const [name, data] of files) {
      const ext = path.posix.extname(name).toLowerCase();
      if (
        native
          ? !name.startsWith("images/") && !/\/images\//.test(name)
          : ![
              ".png",
              ".jpg",
              ".jpeg",
              ".gif",
              ".webp",
              ".svg",
              ".pdf",
              ".mp3",
              ".mp4",
              ".wav",
              ".ogg",
              ".webm",
            ].includes(ext)
      )
        continue;
      const image = imageType(data);
      const extension = image
        ? image[1]
        : /^\.[a-z\d]{1,8}$/i.test(ext)
          ? ext
          : ".bin";
      const filename = uuid() + extension;
      const mime = image
        ? image[0]
        : ext === ".pdf" && data.subarray(0, 5).toString() === "%PDF-"
          ? "application/pdf"
          : "application/octet-stream";
      fs.writeFileSync(path.join(stage, filename), data);
      const url = "/api/images/" + filename;
      const info = {
        filename,
        name: path.posix.basename(name),
        mime,
        size: data.length,
        url,
      };
      staged.push(info);
      for (const key of [
        name,
        decode(name),
        path.posix.basename(name),
        "/api/images/" + path.posix.basename(name),
      ])
        assetMap.set(key, url);
    }
    function remapText(value) {
      let s = value;
      s = s.replace(
        /(<page-link\b[^>]*\bpageid=["'])([^"']+)(["'])/gi,
        (_, a, id, b) => a + (pageIds.get(id) || id) + b,
      );
      s = s.replace(
        /\/pages\/([^\s"'<>/#?]+)(?:#block-([^\s"'<>?]+))?/g,
        (_, p, b) =>
          "/pages/" +
          (pageIds.get(p) || p) +
          (b ? "#block-" + (blockIds.get(b) || b) : ""),
      );
      s = s.replace(
        /\/databases\/([^\s"'<>/#?]+)/g,
        (_, id) => "/databases/" + (pageIds.get(id) || id),
      );
      for (const [old, url] of assetMap)
        if (old.startsWith("/api/images/")) s = s.split(old).join(url);
      return s;
    }
    const configKeys = new Set([
      "targetDatabaseId",
      "source_id",
      "sourceId",
      "databaseId",
      "pageId",
      "sourcePageId",
      "parent_id",
    ]);
    const propertyKeys = new Set([
      "relationPropertyId",
      "targetPropertyId",
      "inversePropertyId",
      "propertyId",
      "propId",
      "groupBy",
      "dateProperty",
      "endDateProperty",
      "recurrenceProperty",
      "dependencyProperty",
      "coverProperty",
      "valueProperty",
      "titleProperty",
    ]);
    function remap(value, key = "") {
      if (typeof value === "string") {
        if (configKeys.has(key)) return pageIds.get(value) || null;
        if (propertyKeys.has(key)) return propertyIds.get(value) || null;
        if (key === "viewId") return maps.views.get(value) || null;
        if (key === "templateId") return maps.templates.get(value) || null;
        if (
          key === "id" ||
          key === "parent_block_id" ||
          key === "sourceBlockId"
        )
          return blockIds.get(value) || value;
        if (key === "expression" || key === "formula")
          return value.replace(/prop\((["'])([^"']+)\1\)/g, (all, q, p) =>
            propertyIds.has(p)
              ? "prop(" + q + propertyIds.get(p) + q + ")"
              : all,
          );
        if (["url", "src", "href", "cover_url"].includes(key)) {
          return (
            assetMap.get(value) ||
            assetMap.get(decode(value)) ||
            safeUrl(remapText(value))
          );
        }
        return remapText(value);
      }
      if (Array.isArray(value))
        return value
          .map((v) =>
            key === "visibleProperties"
              ? propertyIds.get(v) || null
              : remap(v, key),
          )
          .filter((v) => v !== null);
      if (object(value)) {
        const result = {};
        for (const [k, v] of Object.entries(value)) {
          if (["__proto__", "constructor", "prototype"].includes(k)) continue;
          const renamed =
            key === "cellStyles"
              ? k.replace(
                  /^(.*):(\d+)$/,
                  (_, id, n) => (blockIds.get(id) || id) + ":" + n,
                )
              : k;
          const filterProp = plan.properties.find(
            (p) => p.id === (value.propertyId || value.propId),
          );
          if (k === "value" && filterProp?.type === "relation")
            result[renamed] = Array.isArray(v)
              ? v.map((x) => rowIds.get(x)).filter(Boolean)
              : rowIds.get(v) || null;
          else if (k === "value" && filterProp?.type === "person")
            result[renamed] = Array.isArray(v)
              ? v.length
                ? [userId]
                : []
              : v
                ? userId
                : null;
          else result[renamed] = remap(v, k);
        }
        return result;
      }
      return value;
    }
    const propById = new Map(plan.properties.map((p) => [p.id, p]));
    function cellsFor(input) {
      const original = json(input, {}),
        cells = {};
      for (const [id, val] of Object.entries(original)) {
        const prop = propById.get(id);
        if (!prop) continue;
        let value;
        if (prop.type === "relation") {
          value = (Array.isArray(val) ? val : [])
            .filter((id) => rowIds.has(id))
            .map((id) => rowIds.get(id));
          if (Array.isArray(val) && value.length !== val.length)
            warnings.push(
              "A relation target absent from this export was omitted.",
            );
        } else if (prop.type === "person") {
          value = Array.isArray(val)
            ? val.length
              ? [userId]
              : []
            : val
              ? [userId]
              : [];
          if (value.length) personWarning = true;
        } else if (
          [
            "formula",
            "rollup",
            "created_time",
            "created_by",
            "last_edited_time",
            "last_edited_by",
            "unique_id",
          ].includes(prop.type)
        )
          continue;
        else value = remap(val);
        cells[propertyIds.get(id)] =
          typeof sanitizeContent === "function"
            ? sanitizeContent(value)
            : value;
      }
      return cells;
    }
    const now = new Date().toISOString();
    const outcome = db.transaction(() => {
      const insertPage = db.prepare(
        "INSERT INTO pages(id,title,type,icon,cover_url,full_width,parent_id,owner_id,sharing,created_at,updated_at,trashed_at,archived_at,locked,revision,inherit_permissions,font,small_text,cover_position) VALUES(?,?,?,?,?,?,NULL,?,'private',?,?,?,?,?,0,1,?,?,?)",
      );
      for (const p of plan.pages)
        insertPage.run(
          pageIds.get(p.id),
          p.title.slice(0, 10000),
          p.type,
          typeof p.icon === "string" ? p.icon.slice(0, 2000) : null,
          remap(p.cover_url, "cover_url") || null,
          p.full_width ? 1 : 0,
          userId,
          now,
          now,
          p.trashed_at ? now : null,
          p.archived_at ? now : null,
          p.locked ? 1 : 0,
          ["default", "serif", "mono"].includes(p.font) ? p.font : "default",
          p.small_text ? 1 : 0,
          Math.max(0, Math.min(100, Number(p.cover_position) || 50)),
        );
      for (const p of plan.pages)
        if (p.parent_id)
          db.prepare("UPDATE pages SET parent_id=? WHERE id=?").run(
            pageIds.get(p.parent_id),
            pageIds.get(p.id),
          );
      for (const p of plan.properties)
        db.prepare(
          "INSERT INTO db_properties(id,database_id,name,type,config,position,is_title) VALUES(?,?,?,?,?,?,?)",
        ).run(
          propertyIds.get(p.id),
          pageIds.get(p.database_id),
          p.name.slice(0, 200),
          p.type === "multiselect" ? "multi_select" : p.type,
          JSON.stringify(remap(json(p.config, {}))),
          Number.isSafeInteger(p.position) ? p.position : 0,
          p.is_title ? 1 : 0,
        );
      for (const r of plan.rows) {
        const parent = pageIds.get(r.database_id);
        db.prepare("UPDATE pages SET parent_id=? WHERE id=?").run(
          parent,
          pageIds.get(r.page_id),
        );
        db.prepare(
          "INSERT INTO db_rows(id,database_id,page_id,cells,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
        ).run(
          rowIds.get(r.id),
          parent,
          pageIds.get(r.page_id),
          JSON.stringify(cellsFor(r.cells)),
          Number.isSafeInteger(r.position) ? r.position : 0,
          now,
          now,
        );
      }
      for (const b of plan.blocks)
        db.prepare(
          "INSERT INTO blocks(id,page_id,type,content,color,position,parent_block_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
        ).run(
          blockIds.get(b.id),
          pageIds.get(b.page_id),
          b.type,
          JSON.stringify(sanitizeContent(remap(json(b.content, b.content)))),
          typeof b.color === "string" ? b.color : null,
          Number.isSafeInteger(b.position) ? b.position : 0,
          b.parent_block_id ? blockIds.get(b.parent_block_id) : null,
          now,
          now,
        );
      runDatabaseSchema(db);
      for (const source of plan.sources || []) {
        if (
          !object(source) ||
          !pageIds.has(source.page_id) ||
          source.id !== source.page_id
        )
          fail("Invalid data source identity");
        db.prepare("UPDATE database_sources SET name=? WHERE id=?").run(
          String(source.name || "Imported source").slice(0, 200),
          pageIds.get(source.page_id),
        );
      }
      const linked = new Set();
      for (const v of plan.views) {
        const databaseId = pageIds.get(v.database_id),
          source = pageIds.get(v.source_id) || databaseId;
        if (
          !db.prepare("SELECT id FROM database_sources WHERE id=?").get(source)
        )
          fail("Saved view source is absent from archive");
        if (source !== databaseId) {
          db.prepare(
            "INSERT OR IGNORE INTO container_sources(container_id,source_id,position) VALUES(?,?,?)",
          ).run(databaseId, source, linked.size);
          linked.add(databaseId + ":" + source);
        }
        const instance =
          v.instance_id === "main"
            ? "main"
            : v.instance_id?.startsWith("block:") &&
                blockIds.has(v.instance_id.slice(6))
              ? "block:" + blockIds.get(v.instance_id.slice(6))
              : blockIds.get(v.instance_id) || "imported-" + v.instance_id;
        const layout = [
          "table",
          "board",
          "calendar",
          "list",
          "gallery",
          "timeline",
          "chart",
          "map",
          "feed",
          "dashboard",
        ].includes(v.layout || v.type)
          ? v.layout || v.type
          : "table";
        db.prepare(
          "INSERT INTO database_views(id,database_id,source_id,instance_id,name,layout,config,filters,sorts,position,created_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          maps.views.get(v.id),
          databaseId,
          source,
          instance,
          String(v.name || "Imported view").slice(0, 200),
          layout,
          JSON.stringify(remap(json(v.config, {}))),
          JSON.stringify(remap(json(v.filters, []))),
          JSON.stringify(remap(json(v.sorts, []))),
          Number.isSafeInteger(v.position) ? v.position : 0,
          userId,
          now,
        );
      }
      for (const link of plan.container_sources || []) {
        const container = pageIds.get(link.container_id),
          source = pageIds.get(link.source_id);
        if (!container || !source) fail("Invalid linked source");
        db.prepare(
          "INSERT OR REPLACE INTO container_sources(container_id,source_id,position) VALUES(?,?,?)",
        ).run(
          container,
          source,
          Number.isSafeInteger(link.position) ? link.position : 0,
        );
      }
      for (const f of plan.forms) {
        if (!pageIds.has(f.database_id)) fail("Invalid form source");
        db.prepare(
          "INSERT INTO database_forms(id,database_id,name,questions,is_open,created_by,created_at) VALUES(?,?,?,?,?,?,?)",
        ).run(
          maps.forms.get(f.id),
          pageIds.get(f.database_id),
          String(f.name || "Imported form").slice(0, 200),
          JSON.stringify(sanitizeContent(remap(json(f.questions, [])))),
          f.is_open ? 1 : 0,
          userId,
          now,
        );
      }
      for (const t of plan.templates)
        db.prepare(
          "INSERT INTO database_templates(id,database_id,name,title,cells,blocks,icon,created_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
        ).run(
          maps.templates.get(t.id),
          pageIds.get(t.database_id),
          String(t.name || "Imported template").slice(0, 200),
          String(t.title || "Untitled").slice(0, 10000),
          JSON.stringify(cellsFor(t.cells)),
          JSON.stringify(sanitizeContent(remap(json(t.blocks, [])))),
          typeof t.icon === "string" ? t.icon : null,
          userId,
          now,
        );
      for (const c of plan.comments)
        db.prepare(
          "INSERT INTO comments(id,page_id,user_id,content,created_at,parent_id,block_id,resolved_at,updated_at,reactions) VALUES(?,?,?,?,?,NULL,?,?,?,'{}')",
        ).run(
          maps.comments.get(c.id),
          pageIds.get(c.page_id),
          userId,
          c.content,
          now,
          c.block_id ? blockIds.get(c.block_id) || null : null,
          c.resolved_at ? now : null,
          now,
        );
      for (const c of plan.comments)
        if (
          c.parent_id &&
          maps.comments.has(c.parent_id) &&
          plan.comments.find((p) => p.id === c.parent_id)?.page_id === c.page_id
        )
          db.prepare("UPDATE comments SET parent_id=? WHERE id=?").run(
            maps.comments.get(c.parent_id),
            maps.comments.get(c.id),
          );
      for (const p of plan.pages) {
        const pid = pageIds.get(p.id);
        indexReferences(
          db,
          pid,
          db.prepare("SELECT * FROM blocks WHERE page_id=?").all(pid),
        );
      }
      for (const asset of staged) {
        fs.renameSync(
          path.join(stage, asset.filename),
          path.join(imageDir, asset.filename),
        );
        written.push(asset.filename);
        const metadata = (plan.assets || []).find(
          (a) => a.filename === asset.name,
        );
        db.prepare(
          "INSERT INTO assets(filename,owner_id,page_id,name,mime,size) VALUES(?,?,?,?,?,?)",
        ).run(
          asset.filename,
          userId,
          pageIds.get(metadata?.page_id) || null,
          String(metadata?.name || asset.name).slice(0, 2000),
          asset.mime,
          asset.size,
        );
      }
      return {
        format: plan.legacy ? "notion-markdown-csv" : "personal-workspace-v1",
        pages: plan.pages.filter((p) => p.type === "page").length,
        databases: plan.pages.filter((p) => p.type === "database").length,
        rows: plan.rows.length,
        blocks: plan.blocks.length,
        images: staged.filter((a) => a.mime.startsWith("image/")).length,
        assets: staged.length,
        views: plan.views.length,
        templates: plan.templates.length,
        comments: plan.comments.length,
        forms: plan.forms.length,
      };
    })();
    if (personWarning)
      warnings.push(
        "Person assignments were mapped to the importing user; original accounts and permissions were not imported.",
      );
    if (plan.comments.length)
      warnings.push(
        "Imported comments are attributed to the importing user; original authorship is not asserted.",
      );
    warnings.push(
      "All imported pages are private and owned by you. Sharing grants, users, sessions and external credentials are never imported.",
    );
    return { ...outcome, ...(rootId ? { rootId: pageIds.get(rootId) } : {}), warnings: [...new Set(warnings)], errors: [] };
  } catch (e) {
    for (const filename of written) {
      try {
        fs.unlinkSync(path.join(imageDir, filename));
      } catch {}
    }
    throw e;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
module.exports = {
  importArchive,
  readArchive,
  parseCSV,
  legacyPlan,
  validatePlan,
  LIMIT_BYTES,
  LIMIT_ENTRIES,
};
