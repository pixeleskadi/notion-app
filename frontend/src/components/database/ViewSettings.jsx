import React, { useState } from "react";
import { X, Plus, Trash2 } from "lucide-react";
import { apiError, PROPERTY_TYPES } from "../../utils/databaseValues";

export const LAYOUTS = [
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
];
const ops = [
  ["equals", "is"],
  ["not_equals", "is not"],
  ["contains", "contains"],
  ["not_contains", "does not contain"],
  ["is_empty", "is empty"],
  ["is_not_empty", "is not empty"],
  ["gt", ">"],
  ["gte", "≥"],
  ["lt", "<"],
  ["lte", "≤"],
  ["before", "before"],
  ["after", "after"],
];
export function FilterGroup({ node, properties, onChange, depth = 0 }) {
  const mode = node?.or ? "or" : "and";
  const children = node?.[mode] || [];
  const replace = (i, next) =>
    onChange({ [mode]: children.map((c, n) => (n === i ? next : c)) });
  const rule = () => ({
    propertyId: properties[0]?.id || "",
    op: "contains",
    value: "",
  });
  return (
    <div className="db-filter-group">
      <div className="flex gap-2 items-center">
        <span className="db-muted">Match</span>
        <select
          aria-label="Filter conjunction"
          value={mode}
          onChange={(e) => onChange({ [e.target.value]: children })}
        >
          <option value="and">All conditions</option>
          <option value="or">Any condition</option>
        </select>
      </div>
      {children.map((child, i) => (
        <div key={i} className="flex items-start gap-2">
          {child.and || child.or ? (
            <div className="flex-1">
              <FilterGroup
                node={child}
                properties={properties}
                depth={depth + 1}
                onChange={(n) => replace(i, n)}
              />
            </div>
          ) : (
            <div className="db-filter-rule flex-1">
              <select
                aria-label="Filter property"
                value={child.propertyId || child.propId || ""}
                onChange={(e) =>
                  replace(i, { ...child, propertyId: e.target.value })
                }
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter operator"
                value={child.op || "contains"}
                onChange={(e) => replace(i, { ...child, op: e.target.value })}
              >
                {ops.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {!["is_empty", "is_not_empty"].includes(child.op) && (
                <input
                  aria-label="Filter value"
                  value={
                    typeof child.value === "boolean"
                      ? String(child.value)
                      : (child.value ?? "")
                  }
                  placeholder="Value"
                  onChange={(e) => {
                    const p = properties.find((p) => p.id === child.propertyId);
                    replace(i, {
                      ...child,
                      value:
                        p?.type === "number"
                          ? e.target.value === ""
                            ? ""
                            : Number(e.target.value)
                          : p?.type === "checkbox"
                            ? e.target.value === "true"
                            : e.target.value,
                    });
                  }}
                />
              )}
            </div>
          )}
          <button
            type="button"
            className="mt-3"
            title="Remove condition"
            onClick={() =>
              onChange({ [mode]: children.filter((_, n) => n !== i) })
            }
          >
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="flex gap-2 mt-2">
        <button
          type="button"
          className="db-button"
          onClick={() => onChange({ [mode]: [...children, rule()] })}
        >
          + Condition
        </button>
        {depth < 3 && (
          <button
            type="button"
            className="db-button"
            onClick={() =>
              onChange({ [mode]: [...children, { or: [rule()] }] })
            }
          >
            + Group
          </button>
        )}
      </div>
    </div>
  );
}
export default function ViewSettings({
  view,
  properties,
  onSave,
  onClose,
  canEdit = true,
}) {
  const [draft, setDraft] = useState({
    ...view,
    config: { ...view.config },
    filters: Array.isArray(view.filters)
      ? { and: view.filters }
      : view.filters || { and: [] },
    sorts: view.sorts || [],
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const config = (key, value) =>
    setDraft((d) => ({ ...d, config: { ...d.config, [key]: value } }));
  const choose = (label, key, types) => (
    <label>
      {label}
      <select
        value={draft.config[key] || ""}
        onChange={(e) => config(key, e.target.value)}
      >
        <option value="">Choose property…</option>
        {properties
          .filter((p) => !types || types.includes(p.type))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </label>
  );
  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
      onClose();
    } catch (e) {
      setError(apiError(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div
      className="db-dialog-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="view-heading"
        className="db-dialog"
      >
        <header>
          <h2 id="view-heading">View settings</h2>
          <button onClick={onClose} aria-label="Close view settings">
            <X size={18} />
          </button>
        </header>
        {error && (
          <p role="alert" className="db-error">
            {error}
          </p>
        )}
        <form onSubmit={save}>
          <fieldset disabled={!canEdit || saving}>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Name
                <input
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              <label>
                Layout
                <select
                  value={draft.type || draft.layout || "table"}
                  onChange={(e) => setDraft({ ...draft, type: e.target.value })}
                >
                  {LAYOUTS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {choose("Group by", "groupBy", [
              "select",
              "status",
              "multi_select",
              "checkbox",
              "person",
              "text",
            ])}
            {choose("Date property", "dateProperty", ["date"])}
            {choose("End date property (optional)", "endDateProperty", [
              "date",
            ])}
            {choose("Map location property", "placeProperty", ["place"])}
            {choose("Card cover property", "coverProperty", ["files", "url"])}
            <label>
              Open pages in
              <select
                value={draft.config.pageOpen || "side"}
                onChange={(e) => config("pageOpen", e.target.value)}
              >
                <option value="side">Side peek</option>
                <option value="center">Center peek</option>
                <option value="full">Full page</option>
              </select>
            </label>
            <label>Visible properties</label>
            <div className="flex flex-wrap gap-2">
              {properties.map((p) => (
                <label key={p.id} className="db-inline-label">
                  <input
                    type="checkbox"
                    checked={
                      !draft.config.visibleProperties ||
                      draft.config.visibleProperties.includes(p.id)
                    }
                    onChange={(e) => {
                      const current =
                        draft.config.visibleProperties ||
                        properties.map((p) => p.id);
                      config(
                        "visibleProperties",
                        e.target.checked
                          ? [...current, p.id]
                          : current.filter((id) => id !== p.id),
                      );
                    }}
                  />
                  {p.name}
                </label>
              ))}
            </div>
            {draft.type === "calendar" && <>{choose("Recurrence rule", "recurrenceProperty", ["text"])}
              <p className="db-muted">Examples: weekly, daily every 2 count 10, monthly until 2027-12-31.</p></>}
            {draft.type === "timeline" && choose("Predecessor relation", "dependencyProperty", ["relation"])}
            {["chart", "dashboard"].includes(draft.type) && (
              <>
                <label>
                  Chart type
                  <select
                    value={draft.config.chartType || "bar"}
                    onChange={(e) => config("chartType", e.target.value)}
                  >
                    <option value="bar">Bar</option>
                    <option value="line">Line</option>
                    <option value="donut">Donut</option>
                  </select>
                </label>
                {choose("Value", "valueProperty", [
                  "number",
                  "formula",
                  "rollup",
                ])}
                <label>
                  Calculate
                  <select
                    value={draft.config.aggregation || "count"}
                    onChange={(e) => config("aggregation", e.target.value)}
                  >
                    {["count", "sum", "average", "min", "max"].map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <h3 className="font-medium mt-5">Filters</h3>
            <FilterGroup
              node={draft.filters}
              properties={properties}
              onChange={(filters) => setDraft({ ...draft, filters })}
            />
            <h3 className="font-medium mt-5">Sorts</h3>
            {draft.sorts.map((s, i) => (
              <div key={i} className="db-filter-rule">
                <select
                  aria-label="Sort property"
                  value={s.propertyId || s.propId || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sorts: draft.sorts.map((v, n) =>
                        n === i ? { ...v, propertyId: e.target.value } : v,
                      ),
                    })
                  }
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Sort direction"
                  value={s.direction || s.dir || "asc"}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sorts: draft.sorts.map((v, n) =>
                        n === i ? { ...v, direction: e.target.value } : v,
                      ),
                    })
                  }
                >
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
                <button
                  type="button"
                  title="Remove sort"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      sorts: draft.sorts.filter((_, n) => n !== i),
                    })
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="db-button"
              onClick={() =>
                setDraft({
                  ...draft,
                  sorts: [
                    ...draft.sorts,
                    { propertyId: properties[0]?.id, direction: "asc" },
                  ],
                })
              }
            >
              <Plus size={13} /> Add sort
            </button>
          </fieldset>
          <footer>
            <button type="button" className="db-button" onClick={onClose}>
              Close
            </button>
            {canEdit && (
              <button disabled={saving} className="db-button db-primary">
                {saving ? "Saving…" : "Save view"}
              </button>
            )}
          </footer>
        </form>
      </section>
    </div>
  );
}
