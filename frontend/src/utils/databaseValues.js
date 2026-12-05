export const COMPUTED_TYPES = new Set([
  "formula",
  "rollup",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
  "unique_id",
]);
export const PROPERTY_TYPES = [
  "text",
  "number",
  "checkbox",
  "select",
  "status",
  "multi_select",
  "date",
  "person",
  "url",
  "email",
  "phone",
  "files",
  "place",
  "relation",
  "rollup",
  "formula",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
  "unique_id",
];
export const optionsFor = (property) =>
  (property?.config?.options || []).map((option) =>
    typeof option === "string"
      ? { id: option, name: option }
      : {
          id: option.id || option.name,
          name: option.name || option.label || option.id,
          color: option.color,
        },
  );
export const titleProperty = (properties) =>
  properties.find((p) => p.is_title || p.type === "title") || properties[0];
export const rowTitle = (row, properties) =>
  row.page_title || row.cells?.[titleProperty(properties)?.id] || "Untitled";
export const dateStart = (value) =>
  typeof value === "object" && value ? value.start : value;
export const dateEnd = (value) =>
  typeof value === "object" && value ? value.end || value.start : value;
export const localDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const parseDay = (value) => {
  const s = dateStart(value);
  if (!s) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(`${s}T12:00:00`)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const prettyValue = (value, property) => {
  if (value === null || value === undefined || value === "") return "—";
  if (property?.type === "checkbox")
    return value === true || value === 1 || value === "true" ? "✓" : "No";
  if (property?.type === "date") {
    const start = dateStart(value);
    return typeof value === "object" && value.end
      ? `${start} → ${value.end}`
      : String(start || "—");
  }
  if (property?.type === "number" && Number.isFinite(Number(value))) {
    try {
      return new Intl.NumberFormat(
        undefined,
        property.config?.format === "percent"
          ? { style: "percent" }
          : property.config?.format === "currency"
            ? { style: "currency", currency: property.config.currency || "USD" }
            : {},
      ).format(Number(value));
    } catch {
      return String(value);
    }
  }
  if (Array.isArray(value))
    return value
      .map((v) =>
        typeof v === "object"
          ? v.name || v.label || v.username || v.url || ""
          : String(v),
      )
      .join(", ");
  if (typeof value === "object")
    return (
      value.formulaText ?? (value.label ||
      value.name ||
      (value.lat != null && value.lon != null
        ? `${value.lat}, ${value.lon}`
        : JSON.stringify(value)))
    );
  return String(value);
};
export const changedDatabase = (databaseId) =>
  window.dispatchEvent(
    new CustomEvent("database:changed", { detail: { databaseId } }),
  );
export const apiError = (error) =>
  error?.response?.data?.error ||
  error?.message ||
  "The change could not be saved.";
export const safeLink = (url) => {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const u = new URL(url, window.location.origin);
    return ["https:", "http:", "mailto:", "tel:"].includes(u.protocol)
      ? u.href
      : null;
  } catch {
    return null;
  }
};
export const groupRows = (rows, property) => {
  const groups = new Map(optionsFor(property).map((o) => [o.id, []]));
  groups.set("", []);
  for (const row of rows) {
    const value = row.cells?.[property?.id];
    const keys = Array.isArray(value)
      ? value.length
        ? value
        : [""]
      : [value ?? ""];
    for (const key of keys) {
      const k = String(key);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(row);
    }
  }
  return [...groups].map(([value, items]) => ({
    value,
    label:
      optionsFor(property).find((o) => o.id === value)?.name ||
      value ||
      "No value",
    rows: items,
  }));
};

export function aggregateRows(rows, properties, config = {}) {
  const group = properties.find((p) => p.id === config.groupBy);
  const value = properties.find((p) => p.id === config.valueProperty);
  const grouped = new Map();
  for (const row of rows) {
    const raw = group ? row.cells?.[group.id] : "All items";
    const keys = Array.isArray(raw)
      ? raw.length
        ? raw
        : ["No value"]
      : [raw ?? "No value"];
    for (const key of keys) {
      const label = prettyValue(key, group);
      if (!grouped.has(label)) grouped.set(label, []);
      grouped.get(label).push(row);
    }
  }
  return [...grouped].map(([label, items]) => {
    const nums = items
      .map((r) => r.cells?.[value?.id])
      .filter((v) => v !== null && v !== undefined && v !== "")
      .map(Number)
      .filter(Number.isFinite);
    const op = config.aggregation || "count";
    let amount = items.length;
    if (op !== "count") {
      amount = !nums.length
        ? 0
        : op === "sum"
          ? nums.reduce((a, b) => a + b, 0)
          : op === "average"
            ? nums.reduce((a, b) => a + b, 0) / nums.length
            : op === "min"
              ? Math.min(...nums)
              : Math.max(...nums);
    }
    return { label, amount, rows: items };
  });
}
