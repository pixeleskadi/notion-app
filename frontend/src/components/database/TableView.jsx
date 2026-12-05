import React from "react";
import CellEditor from "./CellEditor";
import { titleProperty } from "../../utils/databaseValues";
export default function TableView({
  rows,
  properties,
  onCellChange,
  onRowClick,
  onNewRow,
  readOnly = false,
  config = {},
  onConfigChange,
  selected = [],
  onSelectionChange,
  onSort,
}) {
  const title = titleProperty(properties);
  const cols = config.visibleProperties
    ? properties.filter(
        (p) => p.id === title?.id || config.visibleProperties.includes(p.id),
      )
    : [...properties];
  const order = config.propertyOrder || properties.map((p) => p.id);
  cols.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const resize = (event, p) => {
    event.preventDefault();
    const x = event.clientX,
      w = config.widths?.[p.id] || 180;
    let width = w;
    const move = (e) => {
      width = Math.max(110, w + e.clientX - x);
      event.target.parentElement.style.width = `${width}px`;
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      onConfigChange?.({
        ...config,
        widths: { ...config.widths, [p.id]: width },
      });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
  };
  const calculate = (p, mode) => {
    const raw = rows.map((r) => r.cells?.[p.id]);
    const values = raw.filter((v) => v !== null && v !== undefined && v !== "");
    const nums = values.map(Number).filter(Number.isFinite);
    if (mode === "count") return rows.length;
    if (mode === "filled") return values.length;
    if (!nums.length) return "—";
    if (mode === "sum") return nums.reduce((a, b) => a + b, 0);
    if (mode === "average")
      return (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2);
    if (mode === "min") return Math.min(...nums);
    if (mode === "max") return Math.max(...nums);
    return "";
  };
  return (
    <div className="db-table-wrap">
      <table className="db-table">
        <thead>
          <tr>
            {!readOnly && onSelectionChange && (
              <th className="db-check-cell">
                <input
                  type="checkbox"
                  aria-label="Select all editable loaded rows"
                  checked={
                    !!rows.length &&
                    rows
                      .filter((r) => r.access?.canEdit !== false)
                      .every((r) => selected.includes(r.id))
                  }
                  onChange={(e) =>
                    onSelectionChange(
                      e.target.checked
                        ? rows
                            .filter((r) => r.access?.canEdit !== false)
                            .map((r) => r.id)
                        : [],
                    )
                  }
                />
              </th>
            )}
            {cols.map((p) => (
              <th
                key={p.id}
                style={{
                  width: config.widths?.[p.id] || 180,
                  minWidth: config.widths?.[p.id] || 150,
                  position: "relative",
                }}
                draggable={!!onConfigChange}
                onDragStart={(e) =>
                  e.dataTransfer.setData("text/property", p.id)
                }
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const source = e.dataTransfer.getData("text/property");
                  if (!source || source === p.id) return;
                  const next = order.filter((id) => id !== source);
                  next.splice(next.indexOf(p.id), 0, source);
                  onConfigChange?.({ ...config, propertyOrder: next });
                }}
              >
                <button
                  onClick={() => onSort?.(p.id)}
                  title="Sort by this property"
                >
                  {p.name} {p.id === title?.id ? "↗" : ""}
                </button>
                {onConfigChange && (
                  <span
                    role="separator"
                    aria-label={`Resize ${p.name}`}
                    onPointerDown={(e) => resize(e, p)}
                    style={{
                      position: "absolute",
                      right: 0,
                      top: 0,
                      height: "100%",
                      width: 7,
                      cursor: "col-resize",
                    }}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {!readOnly && onSelectionChange && (
                <td className="db-check-cell">
                  <input
                    type="checkbox"
                    aria-label={`Select ${row.page_title || "row"}`}
                    checked={selected.includes(row.id)}
                    disabled={row.access?.canEdit === false}
                    onChange={(e) =>
                      onSelectionChange(
                        e.target.checked
                          ? [...selected, row.id]
                          : selected.filter((id) => id !== row.id),
                      )
                    }
                  />
                </td>
              )}
              {cols.map((p) => (
                <td key={p.id}>
                  <div className={p.id === title?.id ? "db-row-title" : ""}>
                    {p.id === title?.id && (
                      <button
                        aria-label={`Open ${row.page_title || "Untitled"}`}
                        className="db-button"
                        onClick={() => onRowClick(row)}
                      >
                        ↗
                      </button>
                    )}
                    <CellEditor
                      compactDate
                      property={p}
                      value={
                        row.cells?.[p.id] ??
                        (p.id === title?.id ? row.page_title : null)
                      }
                      readOnly={readOnly || row.access?.canEdit === false}
                      error={row.formula_errors?.[p.id]}
                      onChange={(value) => onCellChange(row.id, p.id, value)}
                    />
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            {!readOnly && onSelectionChange && <td />}
            {cols.map((p) => (
              <td key={p.id}>
                <select
                  aria-label={`${p.name} summary`}
                  value={config.summaries?.[p.id] || ""}
                  onChange={(e) =>
                    onConfigChange?.({
                      ...config,
                      summaries: {
                        ...config.summaries,
                        [p.id]: e.target.value,
                      },
                    })
                  }
                  disabled={!onConfigChange}
                >
                  <option value="">Calculate…</option>
                  {[
                    "count",
                    "filled",
                    ...(["number", "rollup", "formula"].includes(p.type)
                      ? ["sum", "average", "min", "max"]
                      : []),
                  ].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
                {config.summaries?.[p.id] && (
                  <div className="db-summary">
                    {calculate(p, config.summaries[p.id])} · loaded rows
                  </div>
                )}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
      {!readOnly && onNewRow && (
        <button className="db-button m-2" onClick={() => onNewRow({})}>
          + New row
        </button>
      )}
    </div>
  );
}
