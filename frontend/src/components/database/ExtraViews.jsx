import ProviderMap from "./ProviderMap";
import React, { useRef, useState } from "react";
import api from "../../utils/api";
import {
  aggregateRows,
  apiError,
  dateEnd,
  localDate,
  parseDay,
  prettyValue,
  rowTitle,
  safeLink,
} from "../../utils/databaseValues";

export function ListView({ rows, properties, onOpen, config = {} }) {
  const visible = properties.filter((p) =>
    config.visibleProperties?.includes(p.id),
  );
  return (
    <div>
      {rows.map((row) => (
        <div key={row.id} className="db-list-row">
          <button onClick={() => onOpen(row)}>
            ↗ {rowTitle(row, properties)}
          </button>
          {visible.slice(0, 3).map((p) => (
            <span key={p.id} className="db-chip" title={p.name}>
              {prettyValue(row.cells?.[p.id], p)}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
export function GalleryView({ rows, properties, onOpen, config = {} }) {
  const visible = properties.filter((p) =>
    config.visibleProperties?.includes(p.id),
  );
  const cover = properties.find((p) => p.id === config.coverProperty);
  return (
    <div className="db-grid">
      {rows.map((row) => {
        const value = row.cells?.[cover?.id];
        const url = Array.isArray(value) ? value[0]?.url : value;
        return (
          <article key={row.id} className="db-card">
            {safeLink(url) && /^https?:/.test(url) && (
              <img loading="lazy" className="db-card-cover" src={url} alt="" />
            )}
            <button className="db-card-title" onClick={() => onOpen(row)}>
              {rowTitle(row, properties)}
            </button>
            {visible.slice(0, 5).map((p) => (
              <div key={p.id} className="db-property-row">
                <span className="db-muted">{p.name}</span>
                <span>{prettyValue(row.cells?.[p.id], p)}</span>
              </div>
            ))}
          </article>
        );
      })}
    </div>
  );
}

export function TimelineView({
  rows,
  properties,
  onOpen,
  onChange,
  sourceId,
  readOnly,
  config = {},
}) {
  const [anchor, setAnchor] = useState(() => {
    const d = new Date();
    d.setDate(1);
    d.setHours(12, 0, 0, 0);
    return d;
  });
  const [days, setDays] = useState(30);
  const date =
    properties.find((p) => p.id === config.dateProperty) ||
    properties.find((p) => p.type === "date");
  const endProperty = properties.find((p) => p.id === config.endDateProperty);
  const [plan,setPlan]=useState(null);
  const [scheduleError,setScheduleError]=useState("");
  const [scheduling,setScheduling]=useState(false);
  const updateSchedule=async(apply=false)=>{
    setScheduling(true);setScheduleError("");
    try {
      const {data}=await api.post(`/databases/${sourceId}/dependency-schedule`,{
        dependencyProperty:config.dependencyProperty,dateProperty:date?.id,endDateProperty:endProperty?.id,
        apply,preview:plan?.preview,
      });
      setPlan(apply ? null : data.data);
      if(apply) window.dispatchEvent(new CustomEvent("database:changed",{detail:{databaseId:sourceId}}));
    } catch(error){setScheduleError(error.response?.data?.error || error.message);}
    finally{setScheduling(false);}
  };
  const dayMs = 86400000;
  const offset = (d) => (d.getTime() - anchor.getTime()) / dayMs;
  const shift = (delta) =>
    setAnchor(new Date(anchor.getTime() + delta * days * dayMs));
  const resize = (e, row, track) => {
    e.stopPropagation();
    e.preventDefault();
    const start = parseDay(row.cells?.[date.id]);
    if (!start) return;
    const trackRect = track.getBoundingClientRect();
    let end =
      parseDay(
        endProperty
          ? row.cells?.[endProperty.id]
          : dateEnd(row.cells?.[date.id]),
      ) || start;
    const move = (ev) => {
      const n = Math.floor(
        ((ev.clientX - trackRect.left) / trackRect.width) * days,
      );
      end = new Date(anchor.getTime() + Math.max(offset(start), n) * dayMs);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (endProperty) onChange(row.id, endProperty.id, localDate(end));
      else
        onChange(row.id, date.id, {
          ...(typeof row.cells?.[date.id] === "object"
            ? row.cells[date.id]
            : {}),
          start: localDate(start),
          end: localDate(end),
        });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };
  if (!date)
    return <p className="db-empty">Choose a Date property in View settings.</p>;
  return (
    <div>
      <div className="db-toolbar">
        <button className="db-button" onClick={() => shift(-1)}>
          ←
        </button>
        <strong>{anchor.toLocaleDateString()}</strong>
        <button className="db-button" onClick={() => shift(1)}>
          →
        </button>
        <button
          className="db-button"
          onClick={() => setAnchor(new Date(new Date().setHours(12, 0, 0, 0)))}
        >
          Today
        </button>
        <select
          aria-label="Timeline scale"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          <option value={7}>Week</option>
          <option value={30}>Month</option>
          <option value={90}>Quarter</option>
        </select>
        <span className="db-muted">
          Drag a bar's right edge to change its end date.
        </span>
      </div>
      {!readOnly && sourceId && config.dependencyProperty && <div className="py-2">
        <button disabled={scheduling} className="db-button" onClick={()=>updateSchedule()}>Preview dependency schedule</button>
        {scheduleError && <p role="alert" className="db-error">{scheduleError}</p>}
        {plan && <div className="p-3 border rounded">
          <p>{plan.changes.length ? `${plan.changes.length} dates would shift` : "Dates meet all visible dependencies."}</p>
          <ul>{plan.changes.slice(0,20).map((change)=><li key={change.id}>{change.title}: {change.start} → {change.end}</li>)}</ul>
          {!!plan.changes.length && <button disabled={scheduling} className="db-button db-primary" onClick={()=>updateSchedule(true)}>Apply dates</button>}
        </div>}
      </div>}
      <div className="overflow-x-auto">
        <div className="db-timeline">
          <div className="db-timeline-row db-muted">
            <span>Page</span>
            <div className="flex justify-between">
              <span>{localDate(anchor)}</span>
              <span>
                {localDate(new Date(anchor.getTime() + days * dayMs))}
              </span>
            </div>
          </div>
          {rows.map((row) => {
            const start = parseDay(row.cells?.[date.id]),
              end =
                parseDay(
                  endProperty
                    ? row.cells?.[endProperty.id]
                    : dateEnd(row.cells?.[date.id]),
                ) || start;
            const a = start ? Math.max(0, offset(start)) : 0;
            const b = end ? Math.min(days, offset(end) + 1) : 0;
            const visible =
              start && end && offset(start) < days && offset(end) >= 0;
            return (
              <div key={row.id} className="db-timeline-row">
                <button
                  className="text-left truncate pr-3"
                  onClick={() => onOpen(row)}
                >
                  {rowTitle(row, properties)}
                </button>
                <div className="db-timeline-track">
                  {visible ? (
                    <button
                      className="db-timeline-bar"
                      style={{
                        left: `${(a / days) * 100}%`,
                        width: `${(Math.max(1, b - a) / days) * 100}%`,
                      }}
                      onClick={() => onOpen(row)}
                      title={`${localDate(start)} → ${localDate(end)}`}
                    >
                      {rowTitle(row, properties)}
                      {!readOnly && row.access?.canEdit !== false && (
                        <span
                          role="separator"
                          aria-label="Resize end date"
                          style={{
                            position: "absolute",
                            right: 0,
                            top: 0,
                            width: 9,
                            height: "100%",
                            cursor: "ew-resize",
                            background: "#ffffff40",
                          }}
                          onPointerDown={(e) =>
                            resize(
                              e,
                              row,
                              e.currentTarget.parentElement.parentElement,
                            )
                          }
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                    </button>
                  ) : (
                    <span className="db-muted">
                      {start ? "Outside date range" : "No date"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ChartView({ rows, properties, config = {}, onOpen }) {
  const ref = useRef(null);
  const [drill, setDrill] = useState(null);
  const items = aggregateRows(rows, properties, config);
  const colors = [
    "#35764e",
    "#73a285",
    "#a5c5ae",
    "#c8dace",
    "#728f80",
    "#476d66",
  ];
  const width = 800,
    height = 300,
    pad = 45;
  const max = Math.max(1, ...items.map((v) => v.amount)),
    min = Math.min(0, ...items.map((v) => v.amount));
  const y = (v) =>
    height - pad - ((v - min) / (max - min)) * (height - pad * 2);
  const step = (width - pad * 2) / Math.max(items.length, 1);
  const donut = config.chartType === "donut";
  const total = items.reduce((sum, x) => sum + Math.max(0, x.amount), 0);
  let acc = 0;
  const download = () => {
    if (!ref.current) return;
    const blob = new Blob(
      [new XMLSerializer().serializeToString(ref.current)],
      { type: "image/svg+xml" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "database-chart.svg";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="db-chart">
      {donut && items.some((x) => x.amount < 0) ? (
        <p className="db-notice">
          A donut needs nonnegative values. Choose Bar or Line for these values.
        </p>
      ) : (
        <svg
          ref={ref}
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Database chart"
        >
          {donut ? (
            <>
              {items.map((item, i) => {
                const ratio = total ? item.amount / total : 0;
                const offset = acc;
                acc += ratio;
                return (
                  <circle
                    key={item.label}
                    cx={width / 2}
                    cy={height / 2}
                    r={90}
                    fill="none"
                    stroke={colors[i % colors.length]}
                    strokeWidth="45"
                    strokeDasharray={`${Math.max(0, ratio) * 565.487} 565.487`}
                    strokeDashoffset={-offset * 565.487}
                    transform={`rotate(-90 ${width / 2} ${height / 2})`}
                    onClick={() => setDrill(item)}
                    style={{ cursor: "pointer" }}
                  >
                    <title>
                      {item.label}: {item.amount}
                    </title>
                  </circle>
                );
              })}
              <text
                x={width / 2}
                y={height / 2 + 5}
                textAnchor="middle"
                fill="currentColor"
              >
                {Number(total.toFixed(2))}
              </text>
            </>
          ) : (
            <>
              <line
                x1={pad}
                y1={y(0)}
                x2={width - pad}
                y2={y(0)}
                stroke="#a8b8ac"
              />
              {config.chartType === "line" && (
                <polyline
                  points={items
                    .map(
                      (item, i) =>
                        `${pad + step * (i + 0.5)},${y(item.amount)}`,
                    )
                    .join(" ")}
                  fill="none"
                  stroke="#35764e"
                  strokeWidth="3"
                />
              )}
              {items.map((item, i) => (
                <g
                  key={item.label}
                  onClick={() => setDrill(item)}
                  style={{ cursor: "pointer" }}
                >
                  {config.chartType === "line" ? (
                    <circle
                      cx={pad + step * (i + 0.5)}
                      cy={y(item.amount)}
                      r={6}
                      fill={colors[i % colors.length]}
                    />
                  ) : (
                    <rect
                      x={pad + step * i + 5}
                      y={Math.min(y(item.amount), y(0))}
                      width={Math.max(2, step - 10)}
                      height={Math.max(1, Math.abs(y(item.amount) - y(0)))}
                      fill={colors[i % colors.length]}
                    />
                  )}
                  <text
                    x={pad + step * (i + 0.5)}
                    y={
                      item.amount >= 0
                        ? y(item.amount) - 8
                        : y(item.amount) + 15
                    }
                    textAnchor="middle"
                    fill="currentColor"
                    fontSize="11"
                  >
                    {Number(item.amount.toFixed(2))}
                  </text>
                  <text
                    x={pad + step * (i + 0.5)}
                    y={height - 10}
                    textAnchor="middle"
                    fill="currentColor"
                    fontSize="10"
                  >
                    {item.label.slice(0, 14)}
                  </text>
                  <title>
                    {item.label}: {item.amount}
                  </title>
                </g>
              ))}
            </>
          )}
        </svg>
      )}
      <div className="flex flex-wrap gap-2">
        {items.map((item, i) => (
          <button
            key={item.label}
            className="db-chip"
            onClick={() => setDrill(item)}
          >
            <span
              style={{
                width: 8,
                height: 8,
                background: colors[i % colors.length],
              }}
            />
            {item.label}: {Number(item.amount.toFixed(2))}
          </button>
        ))}
      </div>
      <button className="db-button mt-3" onClick={download}>
        Download SVG
      </button>
      {drill && (
        <div className="db-card mt-3">
          <div className="flex justify-between">
            <strong>{drill.label}</strong>
            <button onClick={() => setDrill(null)}>×</button>
          </div>
          {drill.rows.map((row) => (
            <button
              key={row.id}
              className="db-list-row w-full"
              onClick={() => onOpen(row)}
            >
              {rowTitle(row, properties)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MapView({ rows, properties, config = {}, onOpen }) {
  const [zoom, setZoom] = useState(1);
  const place =
    properties.find((p) => p.id === config.placeProperty) ||
    properties.find((p) => p.type === "place");
  const pinned = rows.filter((r) => {
    const v = r.cells?.[place?.id];
    return (
      v &&
      v.lat != null &&
      v.lon != null &&
      Number.isFinite(Number(v.lat)) &&
      Number.isFinite(Number(v.lon))
    );
  });
  const [provider,setProvider]=useState(null);
  const [showTiles,setShowTiles]=useState(false);
  useEffect(()=>{api.get("/locations/config").then(({data})=>setProvider(data.data)).catch(()=>{})},[]);
  const places=pinned.map((row)=>({...row.cells[place.id],id:row.id,title:rowTitle(row,properties),row}));
  return (
    <div>
      <div className="db-toolbar">
        <span className="db-muted">
          Coordinate map · {pinned.length} of {rows.length} items have
          latitude/longitude
        </span>
        <button
          className="db-button"
          onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
        >
          +
        </button>
        <button
          className="db-button"
          onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
        >
          −
        </button>
      </div>
      {provider?.tiles && <button type="button" className="db-button mb-2" onClick={()=>setShowTiles((visible)=>!visible)}>
        {showTiles ? "Use coordinate grid" : "Load map tiles"}
      </button>}
      {showTiles && provider?.tiles && <ProviderMap config={provider} places={places} onOpen={onOpen}/>}
      {showTiles ? null : !place ? (
        <p className="db-empty">Add a Place property to plot locations.</p>
      ) : (
        <div className="db-map">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 900 450"
            style={{
              width: `${zoom * 100}%`,
              maxWidth: "none",
              height: 450 * zoom,
            }}
            role="img"
            aria-label="Location coordinate map"
          >
            <rect width="900" height="450" fill="#eef4ee" />
            {[-180, -120, -60, 0, 60, 120, 180].map((lon) => (
              <g key={lon}>
                <line
                  x1={(lon + 180) * 2.5}
                  y1="0"
                  x2={(lon + 180) * 2.5}
                  y2="450"
                  stroke="#cbd9cc"
                />
                <text
                  x={(lon + 180) * 2.5 + 3}
                  y="18"
                  fill="#6b806f"
                  fontSize="11"
                >
                  {lon}°
                </text>
              </g>
            ))}
            {[-90, -60, -30, 0, 30, 60, 90].map((lat) => (
              <g key={lat}>
                <line
                  x1="0"
                  y1={(90 - lat) * 2.5}
                  x2="900"
                  y2={(90 - lat) * 2.5}
                  stroke="#cbd9cc"
                />
                <text
                  x="5"
                  y={(90 - lat) * 2.5 - 4}
                  fill="#6b806f"
                  fontSize="11"
                >
                  {lat}°
                </text>
              </g>
            ))}
            {pinned.map((row) => {
              const v = row.cells[place.id];
              return (
                <g
                  key={row.id}
                  onClick={() => onOpen(row)}
                  style={{ cursor: "pointer" }}
                >
                  <circle
                    cx={(Number(v.lon) + 180) * 2.5}
                    cy={(90 - Number(v.lat)) * 2.5}
                    r="7"
                    fill="#35764e"
                    stroke="white"
                    strokeWidth="2"
                  />
                  <title>
                    {rowTitle(row, properties)} ·{" "}
                    {v.label || `${v.lat}, ${v.lon}`}
                  </title>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      <p className="db-notice">
        Place coordinates can be entered manually or selected from a configured location provider.
      </p>
      {pinned.map((row) => (
        <button
          key={row.id}
          className="db-chip mr-2 mb-2"
          onClick={() => onOpen(row)}
        >
          {rowTitle(row, properties)} ·{" "}
          {prettyValue(row.cells[place.id], place)}
        </button>
      ))}
    </div>
  );
}

function FeedComments({ pageId, canComment }) {
  const [comments, setComments] = useState([]);
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const load = () =>
    api
      .get(`/pages/${pageId}/comments`)
      .then((r) => setComments(r.data.data || []))
      .catch((e) => setError(apiError(e)));
  React.useEffect(() => {
    load();
  }, [pageId]);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post(`/pages/${pageId}/comments`, { content });
      setContent("");
      await load();
    } catch (e) {
      setError(apiError(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="pt-3">
      {error && <p className="db-row-error">{error}</p>}
      {comments.map((c) => (
        <p key={c.id} className="py-1">
          <strong className="db-muted">{c.username}: </strong>
          {c.content}
        </p>
      ))}
      {canComment && (
        <form className="flex gap-2 mt-2" onSubmit={submit}>
          <input
            aria-label="Comment"
            value={content}
            maxLength={5000}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Add a comment…"
          />
          <button className="db-button" disabled={!content.trim() || saving}>
            Post
          </button>
        </form>
      )}
    </div>
  );
}
export function FeedView({
  rows,
  properties,
  onOpen,
  config = {},
  readOnly = false,
}) {
  const [active, setActive] = useState(null);
  return (
    <div className="max-w-3xl mx-auto py-4 space-y-4">
      {rows.map((row) => (
        <article key={row.id} className="db-card">
          <button className="db-card-title" onClick={() => onOpen(row)}>
            {rowTitle(row, properties)}
          </button>
          {properties
            .filter((p) => config.visibleProperties?.includes(p.id))
            .map((p) => (
              <p key={p.id} className="py-1">
                <span className="db-muted">{p.name}: </span>
                {prettyValue(row.cells?.[p.id], p)}
              </p>
            ))}
          <button
            className="db-button"
            onClick={() => setActive(active === row.id ? null : row.id)}
          >
            Comments
          </button>
          {active === row.id && (
            <FeedComments
              pageId={row.page_id}
              canComment={row.access?.canComment ?? !readOnly}
            />
          )}
        </article>
      ))}
    </div>
  );
}

export function DashboardView({
  rows,
  properties,
  config = {},
  onConfigChange,
  onOpen,
  canEdit,
}) {
  const widgets = config.widgets || [
    { id: "count", type: "count", name: "Items", span: 6 },
    { id: "chart", type: "chart", name: "Overview", span: 6 },
  ];
  const set = (next) => onConfigChange?.({ ...config, widgets: next });
  return (
    <div>
      {canEdit && (
        <div className="db-toolbar">
          <button
            className="db-button"
            onClick={() =>
              set([
                ...widgets,
                {
                  id: `widget-${Date.now()}`,
                  name: "New widget",
                  type: "chart",
                  span: 6,
                },
              ])
            }
          >
            + Chart widget
          </button>
          <button
            className="db-button"
            onClick={() =>
              set([
                ...widgets,
                {
                  id: `widget-${Date.now()}`,
                  name: "Items",
                  type: "list",
                  span: 6,
                },
              ])
            }
          >
            + List widget
          </button>
          <button
            className="db-button"
            onClick={() =>
              set([
                ...widgets,
                {
                  id: `widget-${Date.now()}`,
                  name: "Total",
                  type: "count",
                  span: 4,
                },
              ])
            }
          >
            + Count widget
          </button>
        </div>
      )}
      <div className="db-dashboard">
        {widgets.map((w, i) => (
          <section
            key={w.id}
            className="db-card db-dashboard-widget"
            style={{ gridColumn: `span ${w.span || 6}` }}
          >
            <div className="flex items-center gap-2">
              <strong className="flex-1">{w.name}</strong>
              {canEdit && (
                <>
                  <button
                    title="Move widget left"
                    disabled={i === 0}
                    onClick={() => {
                      const next = [...widgets];
                      [next[i - 1], next[i]] = [next[i], next[i - 1]];
                      set(next);
                    }}
                  >
                    ←
                  </button>
                  <select
                    aria-label="Widget width"
                    value={w.span || 6}
                    onChange={(e) =>
                      set(
                        widgets.map((x) =>
                          x.id === w.id
                            ? { ...x, span: Number(e.target.value) }
                            : x,
                        ),
                      )
                    }
                  >
                    <option value={4}>⅓</option>
                    <option value={6}>½</option>
                    <option value={12}>Full</option>
                  </select>
                  <button
                    title="Duplicate widget"
                    onClick={() =>
                      set([...widgets, { ...w, id: `widget-${Date.now()}` }])
                    }
                  >
                    ⧉
                  </button>
                  <button
                    title="Remove widget"
                    onClick={() => set(widgets.filter((x) => x.id !== w.id))}
                  >
                    ×
                  </button>
                </>
              )}
            </div>
            {w.type === "count" ? (
              <div className="db-dashboard-stat">{rows.length}</div>
            ) : w.type === "list" ? (
              <ListView
                rows={rows.slice(0, 8)}
                properties={properties}
                config={config}
                onOpen={onOpen}
              />
            ) : (
              <ChartView
                rows={rows}
                properties={properties}
                config={{ ...config, ...w.config }}
                onOpen={onOpen}
              />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
