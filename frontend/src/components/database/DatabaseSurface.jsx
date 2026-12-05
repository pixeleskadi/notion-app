import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Settings2,
  RefreshCw,
  Copy,
  Trash2,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Filter,
} from "lucide-react";
import api from "../../utils/api";
import {
  apiError,
  changedDatabase,
  titleProperty,
} from "../../utils/databaseValues";
import TableView from "./TableView";
import BoardView from "./BoardView";
import CalendarView from "./CalendarView";
import {
  ListView,
  GalleryView,
  TimelineView,
  ChartView,
  MapView,
  FeedView,
  DashboardView,
} from "./ExtraViews";
import PropertyManager from "./PropertyManager";
import ViewSettings, { LAYOUTS } from "./ViewSettings";
import { TemplatesPanel, FormsPanel, SourcesPanel } from "./DatabaseWorkflows";
import PageSidePanel from "../shared/PageSidePanel";
import "./database.css";

const allLayouts = new Set(["chart", "dashboard", "map", "timeline"]);
export default function DatabaseSurface({
  dbId,
  instanceId = "main",
  compact = false,
  readOnly = false,
  onDatabaseLoaded,
}) {
  const navigate = useNavigate();
  const [database, setDatabase] = useState(null);
  const [views, setViews] = useState([]);
  const [sources, setSources] = useState([]);
  const [selectedView, setSelectedView] = useState("");
  const [properties, setProperties] = useState([]);
  const [rows, setRows] = useState([]);
  const [sourceAccess, setSourceAccess] = useState({});
  const [loading, setLoading] = useState(true);
  const [querying, setQuerying] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [querySearch, setQuerySearch] = useState("");
  const [panel, setPanel] = useState(null);
  const [peek, setPeek] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState([]);
  const [newViewName, setNewViewName] = useState("");
  const [newLayout, setNewLayout] = useState("table");
  const [addingView, setAddingView] = useState(false);
  const [showDatabaseTools, setShowDatabaseTools] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const view = views.find((v) => v.id === selectedView) || views[0];
  const sourceId = view?.source_id || dbId;
  const canManage = !!database?.access?.canManage && !readOnly;
  const canEdit =
    sourceAccess.sourceId === sourceId && !!sourceAccess.can_edit && !readOnly;
  const canManageSource =
    sourceAccess.sourceId === sourceId &&
    !!sourceAccess.can_manage &&
    !readOnly;
  const loadMeta = useCallback(async () => {
    try {
      const [p, v, s] = await Promise.all([
        api.get(`/pages/${dbId}`),
        api.get(`/databases/${dbId}/views`, {
          params: { instance_id: instanceId },
        }),
        api.get(`/databases/${dbId}/sources`),
      ]);
      setDatabase(p.data.data);
      setViews(v.data.data || []);
      setSources(s.data.data || []);
      onDatabaseLoaded?.(p.data.data);
      const stored =
        new URLSearchParams(window.location.search).get("view") ||
        localStorage.getItem(`database-view:${dbId}:${instanceId}`);
      setSelectedView((old) =>
        (v.data.data || []).some((x) => x.id === old)
          ? old
          : (v.data.data || []).some((x) => x.id === stored)
            ? stored
            : v.data.data?.[0]?.id || "",
      );
      setError("");
    } catch (e) {
      setError(apiError(e));
    } finally {
      setLoading(false);
    }
  }, [dbId, instanceId]);
  useEffect(() => {
    setLoading(true);
    setDatabase(null);
    setRows([]);
    setSelectedView("");
    setPeek(null);
    loadMeta();
    return () => {
      generation.current++;
    };
  }, [loadMeta]);
  useEffect(() => {
    const t = setTimeout(() => setQuerySearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  const loadRows = useCallback(
    async (cursor = null, append = false) => {
      if (!view) return;
      const request = ++generation.current;
      setQuerying(true);
      try {
        const data = [];
        let current = cursor;
        let count = 0;
        let result;
        do {
          const res = await api.post(`/databases/${dbId}/query`, {
            viewId: view.id,
            search: querySearch,
            cursor: current,
            limit: 100,
          });
          result = res.data;
          data.push(...result.data);
          current = result.next_cursor;
          count++;
        } while (
          allLayouts.has(view.type || view.layout) &&
          current &&
          count < 100
        );
        if (request !== generation.current) return;
        setRows((old) => (append ? [...old, ...data] : data));
        setProperties(result.properties || []);
        setTotal(result.total ?? data.length);
        setNextCursor(current || null);
        setSelected([]);
        setError("");
      } catch (e) {
        if (request === generation.current) setError(apiError(e));
      } finally {
        if (request === generation.current) setQuerying(false);
      }
    },
    [
      dbId,
      sourceId,
      view?.id,
      view?.type,
      JSON.stringify(view?.filters),
      JSON.stringify(view?.sorts),
      querySearch,
    ],
  );
  useEffect(() => {
    loadRows();
  }, [loadRows]);
  useEffect(() => {
    let alive = true;
    setSourceAccess({ can_edit: false, can_manage: false });
    api
      .get(`/databases/${sourceId}/schema`)
      .then((r) => {
        if (alive) {
          setProperties(r.data.data);
          setSourceAccess({ ...r.data.access, sourceId });
        }
      })
      .catch((e) => {
        if (alive) setError(apiError(e));
      });
    return () => {
      alive = false;
    };
  }, [sourceId]);
  useEffect(() => {
    const update = () => loadRows();
    const metadata = () => {
      loadMeta();
      loadRows();
    };
    window.addEventListener("database:changed", update);
    window.addEventListener("workspace:changed", metadata);
    window.addEventListener("focus", metadata);
    return () => {
      window.removeEventListener("database:changed", update);
      window.removeEventListener("workspace:changed", metadata);
      window.removeEventListener("focus", metadata);
    };
  }, [loadRows, loadMeta]);
  const activate = (id) => {
    setSelectedView(id);
    localStorage.setItem(`database-view:${dbId}:${instanceId}`, id);
  };
  const changeCells = async (rowId, cells) => {
    const row = rows.find((r) => r.id === rowId);
    if (!canEdit || row?.access?.canEdit === false) return;
    try {
      await api.patch(`/databases/${sourceId}/rows/${rowId}/cells`, cells);
      changedDatabase(sourceId);
      await loadRows();
    } catch (e) {
      setError(apiError(e));
      throw e;
    }
  };
  const changeCell = (rowId, propertyId, value) =>
    changeCells(rowId, { [propertyId]: value });
  const createRow = async (cells = {}, templateId = null) => {
    if (!canEdit) return;
    const defaults = {};
    const collect = (node) => {
      if (Array.isArray(node)) node.forEach(collect);
      else if (node?.and) node.and.forEach(collect);
      else if (!node?.or && ["equals", "is", "="].includes(node?.op)) {
        const p = properties.find(
          (p) => p.id === (node.propertyId || node.propId),
        );
        if (p && !["formula", "rollup"].includes(p.type))
          defaults[p.id] = node.value;
      }
    };
    collect(view?.filters);
    setBusy(true);
    try {
      const r = await api.post(`/databases/${sourceId}/rows`, {
        cells: { ...defaults, ...cells },
        ...(templateId ? { templateId } : {}),
      });
      changedDatabase(sourceId);
      await loadRows();
      return r.data.data;
    } catch (e) {
      setError(apiError(e));
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const openRow = (row) => {
    if (!row?.page_id) return;
    if (view?.config?.pageOpen === "full") navigate(`/pages/${row.page_id}`);
    else
      setPeek({ pageId: row.page_id, mode: view?.config?.pageOpen || "side" });
  };
  const saveView = async (next) => {
    const r = await api.patch(`/databases/${dbId}/views/${view.id}`, next);
    setViews((v) => v.map((x) => (x.id === view.id ? r.data.data : x)));
    changedDatabase(sourceId);
  };
  const saveConfig = async (config) => {
    try {
      await saveView({ ...view, config });
    } catch (e) {
      setError(apiError(e));
    }
  };
  const addView = async (e) => {
    e.preventDefault();
    if (!canManage) return;
    setBusy(true);
    try {
      const r = await api.post(`/databases/${dbId}/views`, {
        name:
          newViewName.trim() || newLayout[0].toUpperCase() + newLayout.slice(1),
        type: newLayout,
        source_id: sourceId,
        instance_id: instanceId,
        config: {},
        filters: [],
        sorts: [],
      });
      await loadMeta();
      activate(r.data.data.id);
      setAddingView(false);
      setNewViewName("");
    } catch (e) {
      setError(apiError(e));
    } finally {
      setBusy(false);
    }
  };
  const duplicateView = async () => {
    try {
      const r = await api.post(`/databases/${dbId}/views`, {
        ...view,
        id: undefined,
        name: `${view.name} copy`,
        instance_id: instanceId,
      });
      await loadMeta();
      activate(r.data.data.id);
    } catch (e) {
      setError(apiError(e));
    }
  };
  const deleteView = async () => {
    if (!confirm(`Delete view “${view.name}”? Its source data remains.`))
      return;
    try {
      await api.delete(`/databases/${dbId}/views/${view.id}`);
      await loadMeta();
    } catch (e) {
      setError(apiError(e));
    }
  };
  const reorderView = async (index, direction) => {
    const list = [...views];
    if (!list[index + direction]) return;
    [list[index], list[index + direction]] = [
      list[index + direction],
      list[index],
    ];
    try {
      for (let i = 0; i < list.length; i++)
        await api.patch(`/databases/${dbId}/views/${list[i].id}`, {
          position: i,
        });
      setViews(list);
    } catch (e) {
      setError(apiError(e));
    }
  };
  const bulkTrash = async () => {
    if (
      !selected.length ||
      !confirm(
        `Move ${selected.length} selected pages to trash? They can be restored from Trash.`,
      )
    )
      return;
    setBusy(true);
    try {
      for (const id of selected)
        await api.delete(`/databases/${sourceId}/rows/${id}`);
      changedDatabase(sourceId);
      await loadRows();
    } catch (e) {
      setError(apiError(e));
      await loadRows();
    } finally {
      setBusy(false);
    }
  };
  const sourceChanged = async (source) => {
    await loadMeta();
    if (source) {
      const r = await api.post(`/databases/${dbId}/views`, {
        name: source.name || "New source",
        source_id: source.id,
        type: "table",
        instance_id: instanceId,
      });
      await loadMeta();
      activate(r.data.data.id);
    }
    setPanel(null);
  };
  const layout = view?.type || view?.layout || "table";
  const shared = {
    rows,
    properties,
    config: view?.config || {},
    onOpen: openRow,
    onRowClick: openRow,
    onNewRow: createRow,
    onCellChange: changeCell,
    sourceId,
    onCellsChange: changeCells,
    onChange: changeCell,
    readOnly: !canEdit,
  };
  if (loading)
    return <div className="db-surface db-loader">Loading database…</div>;
  return (
    <section className={`db-surface ${compact ? "db-embedded" : ""}`} aria-label={database?.title || "Database"}>
      {compact && (
        <header className="db-embedded-heading">
          <h3>{database?.title || "Database"}</h3>
          <button type="button" className="db-button" onClick={() => navigate(`/databases/${dbId}`)}
            aria-label="Open source database" title="Open source database">
            <ExternalLink size={14} />
          </button>
        </header>
      )}
      {error && (
        <div role="alert" className="db-error flex gap-2">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}
      <div className="db-tabs">
        {views.map((v, i) => (
          <div key={v.id} className="flex items-center gap-0">
            <button
              className={`db-button ${v.id === view?.id ? "active" : ""}`}
              aria-pressed={v.id === view?.id}
              onClick={() => activate(v.id)}
            >
              {v.name}
            </button>
            {canManage && (!compact || showDatabaseTools) && v.id === view?.id && (
              <>
                <button
                  title="Move view left"
                  disabled={!i}
                  onClick={() => reorderView(i, -1)}
                >
                  <ChevronLeft size={11} />
                </button>
                <button
                  title="Move view right"
                  disabled={i === views.length - 1}
                  onClick={() => reorderView(i, 1)}
                >
                  <ChevronRight size={11} />
                </button>
              </>
            )}
          </div>
        ))}
        {canManage && (
          <button
            className="db-button"
            onClick={() => setAddingView(!addingView)}
          >
            <Plus size={13} /> View
          </button>
        )}
      </div>
      {addingView && (
        <form className="db-toolbar" onSubmit={addView}>
          <input
            aria-label="New view name"
            placeholder="View name"
            value={newViewName}
            onChange={(e) => setNewViewName(e.target.value)}
          />
          <select
            aria-label="New view layout"
            value={newLayout}
            onChange={(e) => setNewLayout(e.target.value)}
          >
            {LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <button className="db-button db-primary" disabled={busy}>
            Create view
          </button>
          <button
            className="db-button"
            type="button"
            onClick={() => setAddingView(false)}
          >
            Cancel
          </button>
        </form>
      )}
      <div className="db-toolbar">
        <input
          aria-label="Search database items"
          placeholder="Search items…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: 220 }}
        />
        {view && (
          <button type="button" className="db-button" onClick={() => setPanel("view")}
            aria-label="View settings and filters">
            {compact ? <Filter size={13} /> : <Settings2 size={13} />}
            {compact ? "Filter & sort" : "View settings"}
          </button>
        )}
        {compact && (
          <button type="button" className="db-button" onClick={() => setShowDatabaseTools((show) => !show)}
            aria-label="Database tools" title="Database tools" aria-expanded={showDatabaseTools}>
            <MoreHorizontal size={15} />
          </button>
        )}
        {(!compact || showDatabaseTools) && canManageSource && (
          <button className="db-button" onClick={() => setPanel("properties")}>
            Properties
          </button>
        )}
        {(!compact || showDatabaseTools) && <>
          <button className="db-button" onClick={() => setPanel("templates")}>Templates</button>
          <button className="db-button" onClick={() => setPanel("forms")}>Forms</button>
        </>}
        {(!compact || showDatabaseTools) && canManage && (
          <button className="db-button" onClick={() => setPanel("sources")}>
            Sources
          </button>
        )}
        <button
          className="db-button"
          onClick={() => loadRows()}
          disabled={querying}
          aria-label="Refresh database"
        >
          <RefreshCw size={13} className={querying ? "animate-spin" : ""} />
        </button>
        {canEdit && (
          <button
            className="db-button db-primary ml-auto"
            disabled={busy}
            onClick={() =>
              createRow({})
                .then(openRow)
                .catch(() => {})
            }
          >
            <Plus size={13} /> New
          </button>
        )}
      </div>
      {canManage && view && (!compact || showDatabaseTools) && (
        <div className="flex flex-wrap gap-2 py-2 items-center">
          <span className="db-muted">Source:</span>
          <select
            aria-label="View data source"
            value={sourceId}
            onChange={async (e) => {
              try {
                await saveView({
                  ...view,
                  source_id: e.target.value,
                  filters: [],
                  sorts: [],
                  config: {},
                });
              } catch (e) {
                setError(apiError(e));
              }
            }}
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title || s.name}
              </option>
            ))}
          </select>
          <button
            className="db-button"
            onClick={duplicateView}
            title="Duplicate view"
          >
            <Copy size={12} />
          </button>
          <button
            className="db-button"
            disabled={views.length < 2}
            onClick={deleteView}
            title="Delete view"
          >
            <Trash2 size={12} />
          </button>
          <button
            className="db-button"
            onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.set("view", view.id);
              navigator.clipboard
                .writeText(url.toString())
                .catch(() => setError("Could not copy the view link."));
            }}
          >
            Copy view link
          </button>
        </div>
      )}
      {selected.length > 0 && canEdit && (
        <div className="db-toolbar">
          <strong>{selected.length} selected</strong>
          <button className="db-button" onClick={bulkTrash} disabled={busy}>
            Move to trash
          </button>
          <button className="db-button" onClick={() => setSelected([])}>
            Clear selection
          </button>
        </div>
      )}
      {querying && !rows.length ? (
        <div className="db-loader">Loading items…</div>
      ) : (
        <>
          {layout === "table" && (
            <TableView
              {...shared}
              selected={selected}
              onSelectionChange={setSelected}
              onConfigChange={canManage ? saveConfig : undefined}
              onSort={
                canManage
                  ? async (propertyId) => {
                      const prev = view.sorts?.find(
                        (s) => (s.propertyId || s.propId) === propertyId,
                      );
                      try {
                        await saveView({
                          ...view,
                          sorts: [
                            {
                              propertyId,
                              direction:
                                (prev?.direction || prev?.dir) === "asc"
                                  ? "desc"
                                  : "asc",
                            },
                          ],
                        });
                      } catch (e) {
                        setError(apiError(e));
                      }
                    }
                  : undefined
              }
            />
          )}{" "}
          {layout === "board" && <BoardView {...shared} />}{" "}
          {layout === "calendar" && <CalendarView {...shared} />}{" "}
          {layout === "list" && <ListView {...shared} />}{" "}
          {layout === "gallery" && <GalleryView {...shared} />}{" "}
          {layout === "timeline" && <TimelineView {...shared} />}{" "}
          {layout === "chart" && <ChartView {...shared} />}{" "}
          {layout === "map" && <MapView {...shared} />}{" "}
          {layout === "feed" && <FeedView {...shared} />}{" "}
          {layout === "dashboard" && (
            <DashboardView
              {...shared}
              canEdit={canManage}
              onConfigChange={saveConfig}
            />
          )}{" "}
          {!rows.length && (
            <div className="db-empty">No items match this view.</div>
          )}
        </>
      )}
      <div className="db-toolbar">
        <span className="db-muted">
          {rows.length} of {total} items{querying ? " · refreshing…" : ""}
        </span>
        {nextCursor && (
          <button
            className="db-button"
            disabled={querying}
            onClick={() => loadRows(nextCursor, true)}
          >
            Load more
          </button>
        )}
      </div>
      {panel === "view" && view && (
        <ViewSettings
          view={view}
          properties={properties}
          onSave={saveView}
          canEdit={canManage}
          onClose={() => setPanel(null)}
        />
      )}{" "}
      {panel === "properties" && (
        <PropertyManager
          dbId={sourceId}
          properties={properties}
          setProperties={setProperties}
          onSaved={loadRows}
          canEdit={canManageSource}
          onClose={() => setPanel(null)}
        />
      )}{" "}
      {panel === "templates" && (
        <TemplatesPanel
          dbId={sourceId}
          properties={properties}
          rows={rows}
          onCreate={createRow}
          canManage={canManageSource}
          canCreate={canEdit}
          onClose={() => setPanel(null)}
        />
      )}{" "}
      {panel === "forms" && (
        <FormsPanel
          dbId={sourceId}
          properties={properties}
          canManage={canManageSource}
          canSubmit={canEdit}
          onSubmitted={loadRows}
          onClose={() => setPanel(null)}
        />
      )}{" "}
      {panel === "sources" && (
        <SourcesPanel
          dbId={dbId}
          sources={sources}
          onSaved={sourceChanged}
          onClose={() => setPanel(null)}
        />
      )}{" "}
      {peek && (
        <PageSidePanel
          pageId={peek.pageId}
          mode={peek.mode}
          onClose={() => {
            setPeek(null);
            loadRows();
          }}
        />
      )}
    </section>
  );
}
