import React, { useEffect, useRef, useState } from "react";
import api from "../../utils/api";
import { RelationCell } from "./RelationCell";
import {
  COMPUTED_TYPES,
  apiError,
  optionsFor,
  prettyValue,
  safeLink,
} from "../../utils/databaseValues";

export default function CellEditor({
  value,
  property,
  onChange,
  readOnly = false,
  disabled = false,
  compactDate = false,
  error: formulaError,
}) {
  const cancelBlur = useRef(false);
  const dateDialog = useRef(null);
  const [local, setLocal] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [users, setUsers] = useState([]);
  const [canLookup,setCanLookup]=useState(false);
  const [places,setPlaces]=useState([]);
  const [lookingUp,setLookingUp]=useState(false);
  useEffect(()=>{
    if(property.type==="place" && !readOnly)
      api.get("/locations/config").then(({data})=>setCanLookup(data.data.geocoder)).catch(()=>{});
  },[property.type,readOnly]);
  useEffect(() => setLocal(value ?? ""), [value]);
  useEffect(() => {
    let live = true;
    if (property.type === "person")
      api
        .get("/auth/users")
        .then((r) => {
          if (live) setUsers(r.data.data || []);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [property.type]);
  const locked =
    readOnly ||
    disabled ||
    COMPUTED_TYPES.has(property.type) ||
    property.canEdit === false;
  const commit = async (next) => {
    if (locked || JSON.stringify(next) === JSON.stringify(value ?? "")) return;
    setSaving(true);
    setError("");
    try {
      await onChange(next);
    } catch (e) {
      setLocal(value ?? "");
      setError(apiError(e));
    } finally {
      setSaving(false);
    }
  };
  const empty = value === null || value === undefined || value === "";
  let control;
  if (property.type === "relation")
    control = (
      <RelationCell
        value={value}
        property={property}
        onChange={commit}
        readOnly={locked}
      />
    );
  else if (locked && property.type === "files")
    control = (
      <span>
        {(Array.isArray(value) ? value : []).map((file, i) => (
          <a
            key={i}
            className="underline mr-2"
            href={safeLink(file.url) || undefined}
            target="_blank"
            rel="noopener noreferrer"
          >
            {file.name || "File"}
          </a>
        ))}
      </span>
    );
  else if (locked && property.type === "person")
    control = (
      <span>
        {(Array.isArray(value) ? value : [])
          .map(
            (id) =>
              users.find((u) => u.id === id)?.username || "Unavailable person",
          )
          .join(", ") || "—"}
      </span>
    );
  else if (locked) {
    const link = ["url", "email", "phone"].includes(property.type)
      ? safeLink(
          property.type === "email"
            ? `mailto:${value}`
            : property.type === "phone"
              ? `tel:${value}`
              : value,
        )
      : null;
    control =
      link && !empty ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {prettyValue(value, property)}
        </a>
      ) : (
        <span title={formulaError || ""}>{prettyValue(value, property)}</span>
      );
  } else if (property.type === "checkbox")
    control = (
      <input
        aria-label={property.name}
        type="checkbox"
        checked={value === true || value === 1 || value === "true"}
        disabled={saving}
        onChange={(e) => commit(e.target.checked)}
      />
    );
  else if (["select", "status"].includes(property.type))
    control = (
      <select
        aria-label={property.name}
        value={value ?? ""}
        disabled={saving}
        onChange={(e) => commit(e.target.value || null)}
      >
        <option value="">—</option>
        {optionsFor(property).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    );
  else if (property.type === "multi_select" || property.type === "person") {
    const opts =
      property.type === "person"
        ? users.map((u) => ({ id: u.id, name: u.username }))
        : optionsFor(property);
    const current = Array.isArray(value) ? value : value ? [value] : [];
    control = (
      <div className="flex flex-wrap gap-1">
        {current.map((id) => (
          <button
            type="button"
            className="db-chip"
            key={id}
            onClick={() => commit(current.filter((x) => x !== id))}
            title="Remove"
          >
            {opts.find((o) => o.id === id)?.name ||
              (property.type === "person" ? "Unavailable person" : id)}{" "}
            ×
          </button>
        ))}
        <select
          aria-label={`Add ${property.name}`}
          value=""
          disabled={saving}
          onChange={(e) => {
            if (e.target.value) commit([...current, e.target.value]);
          }}
        >
          <option value="">+ Choose</option>
          {opts
            .filter((o) => !current.includes(o.id))
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </div>
    );
  } else if (property.type === "date") {
    const data =
      typeof local === "object" && local
        ? local
        : { start: local || "", end: null };
    const inputValue = (date) => (date || "").slice(0, data.includeTime ? 16 : 10);
    const update = (key, val) => {
      const offset = data.includeTime ? (data[key] || "").match(/(?:Z|[+-]\d{2}:\d{2})$/)?.[0] || "" : "";
      setLocal({ ...data, [key]: val ? val + offset : null });
    };
    control = (
      <div className="space-y-1 w-full">
        <input
          aria-label={`${property.name} start`}
          type={data.includeTime ? "datetime-local" : "date"}
          value={inputValue(data.start)}
          disabled={saving}
          onChange={(e) => update("start", e.target.value)}
          onBlur={() => commit(data.start ? data : null)}
        />
        {data.end != null && (
          <input
            aria-label={`${property.name} end`}
            type={data.includeTime ? "datetime-local" : "date"}
            value={inputValue(data.end)}
            disabled={saving}
            onChange={(e) => update("end", e.target.value)}
            onBlur={() => commit(data.start ? data : null)}
          />
        )}
        <div className="flex gap-2 text-xs">
          <label>
            <input
              type="checkbox"
              checked={data.end != null}
              onChange={(e) => {
                const next = {
                  ...data,
                  end: e.target.checked ? data.start || "" : null,
                };
                setLocal(next);
                if (next.start) commit(next);
              }}
            />{" "}
            Range
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!data.includeTime}
              onChange={(e) => {
                const next = {
                  ...data,
                  includeTime: e.target.checked,
                  start:
                    (data.start || "").slice(0, 10) +
                    (e.target.checked && data.start ? "T09:00" : ""),
                  end: data.end
                    ? data.end.slice(0, 10) + (e.target.checked ? "T09:00" : "")
                    : data.end,
                };
                setLocal(next);
                if (next.start) commit(next);
              }}
            />{" "}
            Time
          </label>
        </div>
      </div>
    );
  } else if (property.type === "place") {
    const place =
      typeof local === "object" && local
        ? local
        : { label: typeof local === "string" ? local : "", lat: "", lon: "" };
    const field = (key, placeholder) => (
      <input
        aria-label={`${property.name} ${key}`}
        placeholder={placeholder}
        value={place[key] ?? ""}
        type={key === "label" ? "text" : "number"}
        step="any"
        onChange={(e) => setLocal({ ...place, [key]: e.target.value })}
      />
    );
    control = (
      <div className="space-y-1">
        {field("label", "Place name")}
        <div className="flex gap-1">
          {field("lat", "Latitude")}
          {field("lon", "Longitude")}
        </div>
        <button
          type="button"
          className="db-button"
          disabled={saving}
          onClick={() =>
            commit({
              label: place.label,
              ...(place.lat != null && place.lat !== ""
                ? { lat: Number(place.lat) }
                : {}),
              ...(place.lon != null && place.lon !== ""
                ? { lon: Number(place.lon) }
                : {}),
            })
          }
        >
          Save place
        </button>
        {canLookup && !locked && <button type="button" className="db-button" disabled={lookingUp || String(place.label || "").trim().length<3} onClick={async()=>{
          setLookingUp(true);setError("");setPlaces([]);
          try {const {data}=await api.post("/locations/lookup",{query:place.label});setPlaces(data.data);}
          catch(error){setError(apiError(error));}
          finally{setLookingUp(false);}
        }}>{lookingUp ? "Searching…" : "Look up place"}</button>}
        {places.map((match)=><button type="button" className="db-chip" key={match.lat+":"+match.lon} onClick={()=>{
          setLocal(match);setPlaces([]);commit(match);
        }}>{match.label}</button>)}

      </div>
    );
  } else if (property.type === "files") {
    const files = Array.isArray(value) ? value : [];
    control = (
      <div className="space-y-1">
        {files.map((f, i) => (
          <div key={`${f.url}-${i}`} className="flex gap-2">
            <a
              href={safeLink(f.url) || "#"}
              target="_blank"
              rel="noopener noreferrer"
              className="underline truncate"
            >
              {f.name || f.url}
            </a>
            <button
              type="button"
              aria-label="Remove file link"
              onClick={() => commit(files.filter((_, n) => n !== i))}
            >
              ×
            </button>
          </div>
        ))}
        <input
          aria-label={`Add ${property.name} URL`}
          type="url"
          placeholder="Paste file URL, then Enter"
          value={typeof local === "string" ? local : ""}
          onChange={(e) => setLocal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (safeLink(local)) {
                commit([
                  ...files,
                  { name: local.split("/").pop() || "File", url: local },
                ]);
                setLocal("");
              }
            }
          }}
        />
      </div>
    );
  } else
    control = (
      <input
        aria-label={property.name}
        type={
          property.type === "number"
            ? "number"
            : property.type === "email"
              ? "email"
              : property.type === "phone"
                ? "tel"
                : property.type === "url"
                  ? "url"
                  : "text"
        }
        step={property.type === "number" ? "any" : undefined}
        value={
          typeof local === "string" || typeof local === "number" ? local : ""
        }
        disabled={saving}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => {
          if (cancelBlur.current) {
            cancelBlur.current = false;
            return;
          }
          commit(
            property.type === "number"
              ? local === ""
                ? null
                : Number(local)
              : local,
          );
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") {
            cancelBlur.current = true;
            setLocal(value ?? "");
            e.currentTarget.blur();
          }
        }}
      />
    );
  if (compactDate && property.type === "date" && !locked) {
    return (
      <div className="db-cell">
        <button type="button" className="db-cell-date"
          aria-label={`Edit ${property.name}: ${empty ? "empty" : prettyValue(value, property)}`}
          onClick={() => dateDialog.current?.showModal()}>
          {empty ? "—" : prettyValue(value, property)}
        </button>
        <dialog ref={dateDialog} className="db-date-dialog" aria-label={`Edit ${property.name}`}>
          <header>
            <strong>{property.name}</strong>
            <button type="button" className="db-button" onClick={() => dateDialog.current.close()}>Done</button>
          </header>
          {control}
          {error && <p role="alert" className="db-row-error">{error}</p>}
        </dialog>
      </div>
    );
  }
  return (
    <div>
      <div className={`db-cell ${saving ? "opacity-50" : ""}`}>{control}</div>
      {(error || formulaError) && (
        <p role="alert" className="db-row-error">
          {error || formulaError}
        </p>
      )}
    </div>
  );
}
