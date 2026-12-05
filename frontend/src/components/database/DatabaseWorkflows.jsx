import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import api from "../../utils/api";
import CellEditor from "./CellEditor";
import {
  COMPUTED_TYPES,
  apiError,
  changedDatabase,
  rowTitle,
} from "../../utils/databaseValues";
import { usePages } from "../../context/PageContext";

export function TemplatesPanel({
  dbId,
  properties,
  rows,
  onCreate,
  onClose,
  canManage,
  canCreate,
}) {
  const [templates, setTemplates] = useState([]);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("Untitled");
  const [fromPageId, setFromPageId] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(null);
  const [cells, setCells] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = () =>
    api
      .get(`/databases/${dbId}/templates`)
      .then((r) => setTemplates(r.data.data || []))
      .catch((e) => setError(apiError(e)));
  useEffect(() => {
    load();
  }, [dbId]);
  const reset = () => {
    setEditing(null);
    setName("");
    setTitle("Untitled");
    setCells({});
    setBody("");
    setFromPageId("");
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        name,
        title,
        cells,
        ...(fromPageId
          ? { fromPageId }
          : body
            ? {
                blocks: body
                  .split("\n")
                  .map((text, i) => ({
                    id: crypto.randomUUID(),
                    type: "text",
                    content: text,
                    position: i,
                  })),
              }
            : editing
              ? {}
              : { blocks: [] }),
      };
      if (editing)
        await api.patch(`/databases/${dbId}/templates/${editing.id}`, payload);
      else await api.post(`/databases/${dbId}/templates`, payload);
      reset();
      await load();
    } catch (e) {
      setError(apiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="db-dialog-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="templates-heading"
        className="db-dialog"
      >
        <header>
          <h2 id="templates-heading">Page templates</h2>
          <button onClick={onClose} aria-label="Close templates">
            <X size={18} />
          </button>
        </header>
        {error && (
          <p role="alert" className="db-error">
            {error}
          </p>
        )}
        <div className="space-y-2">
          {templates.map((t) => (
            <div key={t.id} className="db-card flex gap-2 items-center">
              <div className="flex-1">
                <strong>{t.name}</strong>
                <p className="db-muted">
                  {t.blocks?.length || 0} content blocks
                </p>
              </div>
              <button
                className="db-button db-primary"
                disabled={busy || !canCreate}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onCreate({}, t.id);
                    onClose();
                  } catch (e) {
                    setError(apiError(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Use
              </button>
              {canManage && (
                <>
                  <button
                    className="db-button"
                    onClick={() => {
                      setEditing(t);
                      setName(t.name);
                      setTitle(t.title);
                      setCells(t.cells || {});
                      setBody("");
                      setFromPageId("");
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="db-button"
                    onClick={async () => {
                      if (!confirm(`Delete template “${t.name}”?`)) return;
                      try {
                        await api.delete(
                          `/databases/${dbId}/templates/${t.id}`,
                        );
                        load();
                      } catch (e) {
                        setError(apiError(e));
                      }
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
        {canManage && (
          <form onSubmit={save} className="mt-5 border-t pt-3">
            <h3 className="font-medium">
              {editing ? "Edit template" : "Create template"}
            </h3>
            <label>
              Template name
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Default page title
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              Copy content and values from an existing item
              <select
                value={fromPageId}
                onChange={(e) => setFromPageId(e.target.value)}
              >
                <option value="">Create with values below</option>
                {rows.map((r) => (
                  <option key={r.id} value={r.page_id}>
                    {rowTitle(r, properties)}
                  </option>
                ))}
              </select>
            </label>
            {!fromPageId && (
              <>
                <label>
                  {editing
                    ? "Replace body with notes (leave blank to keep existing body)"
                    : "Initial page notes"}
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                </label>
                <h4 className="font-medium text-sm">Default properties</h4>
                {properties
                  .filter((p) => !COMPUTED_TYPES.has(p.type) && !p.is_title)
                  .map((p) => (
                    <div key={p.id} className="db-property-row">
                      <span className="db-muted">{p.name}</span>
                      <CellEditor
                        property={p}
                        value={cells[p.id]}
                        onChange={(value) =>
                          setCells((prev) => ({ ...prev, [p.id]: value }))
                        }
                      />
                    </div>
                  ))}
              </>
            )}
            <footer>
              {editing && (
                <button className="db-button" type="button" onClick={reset}>
                  Cancel editing
                </button>
              )}
              <button
                className="db-button db-primary"
                disabled={busy || !name.trim()}
              >
                {busy
                  ? "Saving…"
                  : editing
                    ? "Save template"
                    : "Create template"}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}

export function FormsPanel({
  dbId,
  properties,
  onClose,
  canManage,
  canSubmit,
  onSubmitted,
}) {
  const [links, setLinks] = useState({});
  const linkAction = async (form, action) => {
    const path = `/databases/${dbId}/forms/${form.id}/link`;
    setError("");
    try {
      if (action === "delete") {
        await api.delete(path); setLinks((current) => ({...current, [form.id]:null})); return;
      }
      const result = await (action === "get" ? api.get(path) : api.put(path));
      setLinks((current) => ({...current, [form.id]:result.data.data?.token ?? null}));
    } catch (e) { setError(apiError(e)); }
  };
  const [forms, setForms] = useState([]);
  const [editing, setEditing] = useState(null);
  const [answering, setAnswering] = useState(null);
  const [answers, setAnswers] = useState({});
  const [name, setName] = useState("New form");
  const [questions, setQuestions] = useState([]);
  const [open, setOpen] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState("");
  const [creating, setCreating] = useState(false);
  const supported = properties.filter(
    (p) =>
      !COMPUTED_TYPES.has(p.type) &&
      !["relation", "person", "files"].includes(p.type),
  );
  const load = () =>
    api
      .get(`/databases/${dbId}/forms`)
      .then((r) => setForms(r.data.data || []))
      .catch((e) => setError(apiError(e)));
  useEffect(() => {
    load();
  }, [dbId]);
  const configure = (f) => {
    setCreating(true);
    setEditing(f || null);
    setName(f?.name || "New form");
    setQuestions(
      f?.questions ||
        supported.map((p) => ({
          propertyId: p.id,
          label: p.name,
          required: !!p.is_title,
          description: "",
        })),
    );
    setOpen(f?.open ?? true);
    setSuccess("");
    setError("");
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { name, questions, open };
      if (editing)
        await api.patch(`/databases/${dbId}/forms/${editing.id}`, payload);
      else await api.post(`/databases/${dbId}/forms`, payload);
      setCreating(false);
      await load();
    } catch (e) {
      setError(apiError(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/databases/${dbId}/forms/${answering.id}/submit`, {
        cells: answers,
      });
      setSuccess("Your response was saved as a database page.");
      setAnswering(null);
      setAnswers({});
      changedDatabase(dbId);
      onSubmitted?.();
    } catch (e) {
      setError(apiError(e));
    } finally {
      setBusy(false);
    }
  };
  const patchQuestion = (index, key, value) =>
    setQuestions((q) =>
      q.map((v, i) => (i === index ? { ...v, [key]: value } : v)),
    );
  return (
    <div className="db-dialog-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="forms-heading"
        className="db-dialog"
      >
        <header>
          <h2 id="forms-heading">Workspace forms</h2>
          <button onClick={onClose} aria-label="Close forms">
            <X size={18} />
          </button>
        </header>
        <p className="db-muted">
          Forms collect responses from signed-in people who can add items to
          this database.
        </p>
        {error && (
          <p role="alert" className="db-error">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="db-card">
            {success}
          </p>
        )}
        {answering ? (
          <form className="db-form" onSubmit={submit}>
            <h3 className="text-xl font-medium">{answering.name}</h3>
            {answering.questions.map((q) => {
              const p = properties.find((p) => p.id === q.propertyId);
              return p ? (
                <label key={q.propertyId}>
                  <strong>
                    {q.label}
                    {q.required ? " *" : ""}
                  </strong>
                  {q.description && <p className="db-muted">{q.description}</p>}
                  <CellEditor
                    property={{ ...p, name: q.label }}
                    value={answers[p.id]}
                    onChange={(value) =>
                      setAnswers((a) => ({ ...a, [p.id]: value }))
                    }
                  />
                </label>
              ) : null;
            })}
            <footer>
              <button
                type="button"
                className="db-button"
                onClick={() => setAnswering(null)}
              >
                Back
              </button>
              <button
                className="db-button db-primary"
                disabled={busy || !answering.open}
              >
                {busy ? "Submitting…" : "Submit response"}
              </button>
            </footer>
          </form>
        ) : creating ? (
          <form onSubmit={save}>
            <label>
              Form title
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="db-inline-label">
              <input
                type="checkbox"
                checked={open}
                onChange={(e) => setOpen(e.target.checked)}
              />
              Accept responses
            </label>
            {questions.map((q, i) => (
              <section key={q.propertyId} className="db-card mb-2">
                <div className="flex items-center gap-2">
                  <strong className="flex-1">
                    {properties.find((p) => p.id === q.propertyId)?.name}
                  </strong>
                  <button
                    type="button"
                    aria-label="Move question up"
                    disabled={!i}
                    onClick={() => {
                      const next = [...questions];
                      [next[i - 1], next[i]] = [next[i], next[i - 1]];
                      setQuestions(next);
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Remove question"
                    onClick={() =>
                      setQuestions(questions.filter((_, n) => n !== i))
                    }
                  >
                    ×
                  </button>
                </div>
                <label>
                  Question
                  <input
                    value={q.label}
                    onChange={(e) => patchQuestion(i, "label", e.target.value)}
                  />
                </label>
                <label>
                  Description
                  <input
                    value={q.description || ""}
                    onChange={(e) =>
                      patchQuestion(i, "description", e.target.value)
                    }
                  />
                </label>
                <label className="db-inline-label">
                  <input
                    type="checkbox"
                    checked={q.required}
                    onChange={(e) =>
                      patchQuestion(i, "required", e.target.checked)
                    }
                  />
                  Required
                </label>
              </section>
            ))}
            <label>
              Add question
              <select
                value=""
                onChange={(e) => {
                  const p = properties.find((p) => p.id === e.target.value);
                  if (p)
                    setQuestions([
                      ...questions,
                      {
                        propertyId: p.id,
                        label: p.name,
                        required: false,
                        description: "",
                      },
                    ]);
                }}
              >
                <option value="">Choose property…</option>
                {supported
                  .filter((p) => !questions.some((q) => q.propertyId === p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <footer>
              <button
                type="button"
                className="db-button"
                onClick={() => setCreating(false)}
              >
                Cancel
              </button>
              <button
                className="db-button db-primary"
                disabled={busy || !questions.length}
              >
                Save form
              </button>
            </footer>
          </form>
        ) : (
          <>
            <div className="space-y-2 mt-4">
              {forms.map((f) => (
                <div className="db-card flex items-center gap-2" key={f.id}>
                  <div className="flex-1">
                    <strong>{f.name}</strong>
                    <p className="db-muted">
                      {f.questions.length} questions ·{" "}
                      {f.open ? "Open" : "Closed"}
                    </p>
                  </div>
                  <button
                    className="db-button"
                    disabled={!f.open || !canSubmit}
                    onClick={() => {
                      setAnswering(f);
                      setAnswers({});
                      setSuccess("");
                      setError("");
                    }}
                  >
                    Fill out
                  </button>
                  {canManage && (
                    <>
                      {links[f.id] ? <>
                        <input aria-label={`Public link for ${f.name}`} readOnly value={window.location.origin + "/forms/" + links[f.id]} onFocus={(event) => event.target.select()} />
                        <button className="db-button" onClick={() => linkAction(f,"delete")}>Disable public link</button>
                      </> : links[f.id] === null ? <button className="db-button" disabled={!f.open} onClick={() => {
                        if (confirm("Allow anyone with the link to submit responses?")) linkAction(f,"put");
                      }}>Create public link</button> : <button className="db-button" onClick={() => linkAction(f,"get")}>Public link</button>}
                      <button
                        className="db-button"
                        onClick={() => configure(f)}
                      >
                        Edit
                      </button>
                      <button
                        className="db-button"
                        onClick={async () => {
                          if (
                            !confirm(
                              `Delete form “${f.name}”? Existing response pages will remain.`,
                            )
                          )
                            return;
                          try {
                            await api.delete(
                              `/databases/${dbId}/forms/${f.id}`,
                            );
                            load();
                          } catch (e) {
                            setError(apiError(e));
                          }
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
            {!forms.length && <p className="db-empty">No forms yet.</p>}
            {canManage && (
              <button
                className="db-button mt-4"
                onClick={() => configure(null)}
              >
                + Create form
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export function SourcesPanel({ dbId, sources, onSaved, onClose }) {
  const { pages } = usePages();
  const [existing, setExisting] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async (payload) => {
    setBusy(true);
    setError("");
    try {
      const r = await api.post(`/databases/${dbId}/sources`, payload);
      await onSaved(r.data.data);
      setExisting("");
      setName("");
    } catch (e) {
      setError(apiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="db-dialog-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="sources-heading"
        className="db-dialog"
      >
        <header>
          <h2 id="sources-heading">Data sources</h2>
          <button onClick={onClose} aria-label="Close sources">
            <X size={18} />
          </button>
        </header>
        <p className="db-muted">
          Linked sources share records. Each view selects one source and keeps
          its own layout, filters and sorts.
        </p>
        {error && (
          <p className="db-error" role="alert">
            {error}
          </p>
        )}
        {sources.map((s) => (
          <div key={s.id} className="db-card flex gap-2 items-center mt-2">
            <span className="flex-1">{s.title || s.name}</span>
            {s.id !== dbId && (
              <button
                className="db-button"
                onClick={async () => {
                  if (
                    !confirm(
                      "Unlink this source and its views from this container? Its original data remains.",
                    )
                  )
                    return;
                  try {
                    await api.delete(`/databases/${dbId}/sources/${s.id}`);
                    await onSaved();
                  } catch (e) {
                    setError(apiError(e));
                  }
                }}
              >
                Unlink
              </button>
            )}
          </div>
        ))}
        <label>
          Link existing source
          <select
            value={existing}
            onChange={(e) => setExisting(e.target.value)}
          >
            <option value="">Choose database…</option>
            {pages
              .filter(
                (p) =>
                  p.type === "database" && !sources.some((s) => s.id === p.id),
              )
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
          </select>
        </label>
        <button
          className="db-button"
          disabled={!existing || busy}
          onClick={() => add({ sourceId: existing })}
        >
          Link source
        </button>
        <label>
          New source name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          className="db-button"
          disabled={!name.trim() || busy}
          onClick={() => add({ name })}
        >
          Create source
        </button>
      </section>
    </div>
  );
}
