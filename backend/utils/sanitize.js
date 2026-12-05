const sanitize = require("sanitize-html");
function sanitizeHtml(value) {
  return typeof value === "string"
    ? value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
    : value;
}
function sanitizeRichHtml(value) {
  return sanitize(String(value ?? ""), {
    allowedTags: [
      ...sanitize.defaults.allowedTags,
      "span",
      "page-link",
      "mark",
      "s",
      "u",
    ],
    allowedAttributes: {
      ...sanitize.defaults.allowedAttributes,
      a: ["href", "title", "target", "rel"],
      span: ["data-type"],
      "page-link": ["pageid", "title", "type"],
      code: ["class"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false,
    transformTags: {
      a: sanitize.simpleTransform("a", { rel: "noopener noreferrer" }),
    },
  });
}
function safeUrl(value) {
  if (typeof value !== "string" || /[\x00-\x1f]/.test(value)) return "";
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    return ["http:", "https:", "mailto:", "tel:"].includes(
      new URL(value).protocol,
    )
      ? value
      : "";
  } catch {
    return "";
  }
}
function sanitizeContent(value, key = "") {
  if (typeof value === "string")
    return ["url", "src", "href", "cover_url"].includes(key)
      ? safeUrl(value)
      : !key || ["text", "html"].includes(key)
        ? sanitizeRichHtml(value)
        : value;
  if (Array.isArray(value)) return value.map((v) => sanitizeContent(v, key));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !["__proto__", "constructor", "prototype"].includes(k))
        .map(([k, v]) => [k, sanitizeContent(v, k)]),
    );
  return value;
}
function blockText(content) {
  if (typeof content === "string")
    return sanitize(content.replace(/<\/(?:p|div|li|h[1-6]|td|th|tr|blockquote)>|<br\s*\/?>/gi, " $& "), { allowedTags: [], allowedAttributes: {} });
  if (Array.isArray(content)) return content.map(blockText).join(" ");
  if (!content || typeof content !== "object") return "";
  return Object.entries(content)
    .filter(([k]) =>
      [
        "text",
        "html",
        "code",
        "caption",
        "name",
        "label",
        "headers",
        "rows",
        "cells",
        "columns",
        "blocks",
        "children",
        "content",
        "expression",
        "latex",
      ].includes(k),
    )
    .map(([, v]) => blockText(v))
    .join(" ");
}
module.exports = {
  sanitizeHtml,
  sanitizeRichHtml,
  sanitizeContent,
  safeUrl,
  blockText,
};
