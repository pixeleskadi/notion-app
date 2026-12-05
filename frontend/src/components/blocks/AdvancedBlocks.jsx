import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import katex from "katex";
import "katex/dist/katex.min.css";
import RichTextEditor from "./RichTextEditor";
import BlockRenderer from "./BlockRenderer";
import { useDocument, DocumentProvider } from "./DocumentContext";
import { plainText, safeUrl, textOf, cloneBlockContent } from "./editorUtils";
import { usePages } from "../../context/PageContext";
import api from "../../utils/api";
import { createDocumentSaveQueue } from "./documentSaveQueue";

const errorMessage = (error) =>
  error.response?.data?.error || error.message || "Could not save";
const publicGet = async (path) => {
  const r = await fetch(
    `${import.meta.env.VITE_API_URL || ""}/api/public${path}`,
  );
  if (!r.ok) throw new Error("Source is unavailable");
  return r.json();
};

export function QuoteBlock({
  block,
  onUpdate,
  onAddAfter,
  onDelete,
  canEdit,
  autoFocus,
  onSlashCommand,
}) {
  return (
    <blockquote className="my-2 border-l-4 border-gray-400 pl-4">
      <RichTextEditor
        content={textOf(block.content)}
        onUpdate={onUpdate}
        onEnter={onAddAfter}
        onDelete={onDelete}
        canEdit={canEdit}
        autoFocus={autoFocus}
        onSlashCommand={onSlashCommand}
        placeholder="Quote…"
      />
    </blockquote>
  );
}
export function CalloutBlock({
  block,
  onUpdate,
  onAddAfter,
  onDelete,
  canEdit,
  autoFocus,
  onSlashCommand,
}) {
  const content =
    typeof block.content === "object" && block.content
      ? block.content
      : { text: textOf(block.content), icon: "💡" };
  return (
    <div className="flex gap-3 rounded-md bg-gray-100 p-4 dark:bg-gray-800">
      {canEdit ? (
        <input
          aria-label="Callout icon"
          value={content.icon || "💡"}
          onChange={(e) => onUpdate({ ...content, icon: e.target.value })}
          className="w-8 bg-transparent text-xl"
          maxLength={12}
        />
      ) : (
        <span className="text-xl">{content.icon || "💡"}</span>
      )}
      <RichTextEditor
        content={content.text || ""}
        onSlashCommand={onSlashCommand}
        onUpdate={(text) => onUpdate({ ...content, text })}
        onEnter={onAddAfter}
        onDelete={onDelete}
        canEdit={canEdit}
        autoFocus={autoFocus}
        className="flex-1 min-w-0"
        placeholder="Callout…"
      />
    </div>
  );
}
export function EquationBlock({ block, onUpdate, canEdit }) {
  const expression =
    typeof block.content === "string"
      ? block.content
      : block.content?.expression || "";
  const [draft, setDraft] = useState(expression);
  useEffect(() => setDraft(expression), [expression]);
  const rendered = useMemo(() => {
    try {
      return {
        html: katex.renderToString(expression, {
          throwOnError: true,
          displayMode: true,
          trust: false,
          maxExpand: 1000,
          strict: "warn",
        }),
      };
    } catch (error) {
      return { error: error.message };
    }
  }, [expression]);
  return (
    <div className="my-3 rounded border border-gray-200 p-3 dark:border-gray-700">
      {canEdit && (
        <textarea
          aria-label="LaTeX equation"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => onUpdate({ expression: draft })}
          placeholder="E = mc^2"
          className="w-full bg-transparent font-mono text-sm"
          rows={2}
        />
      )}
      {rendered.error ? (
        <p role="alert" className="text-sm text-red-600">
          {rendered.error}
        </p>
      ) : (
        <div
          className="overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
      )}
    </div>
  );
}

export function MediaBlock({ block, onUpdate, canEdit, pageId }) {
  const content =
    typeof block.content === "object" && block.content
      ? block.content
      : { url: block.content || "" };
  const [draft, setDraft] = useState(content);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setDraft(content), [block.content]);
  const url = safeUrl(content.url);
  const upload = async (file) => {
    if (!file || !canEdit) return;
    setBusy(true);
    setError("");
    const body = new FormData();
    body.append("file", file);
    body.append("pageId", pageId);
    body.append("page_id", pageId);
    try {
      const r = await api.post("/upload/file", body);
      const next = {
        ...draft,
        url: r.data.data.url,
        name: file.name,
        mime: file.type,
      };
      await onUpdate(next);
      setDraft(next);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (draft.url && !safeUrl(draft.url)) {
      setError("Use a valid HTTP(S) URL.");
      return;
    }
    setError("");
    onUpdate(draft);
  };
  return (
    <figure className="my-3 rounded border border-gray-200 p-3 dark:border-gray-700">
      {url && block.type === "audio" && (
        <audio controls src={url} className="w-full" preload="metadata" />
      )}
      {url && block.type === "video" && (
        <video
          controls
          src={url}
          className="max-h-[480px] w-full"
          preload="metadata"
        />
      )}
      {url && block.type === "file" && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 underline"
        >
          📎 {content.name || content.caption || "Open attachment"}
        </a>
      )}
      {url && block.type === "file" && content.mime === "application/pdf" && (
        <iframe
          src={url}
          title={content.name || "PDF attachment"}
          className="mt-2 h-96 w-full"
          sandbox=""
        />
      )}
      {canEdit && (
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            type="url"
            aria-label={`${block.type} URL`}
            value={draft.url || ""}
            onChange={(e) => setDraft({ ...draft, url: e.target.value })}
            onBlur={save}
            className="min-w-0 flex-1 rounded border bg-transparent p-2 text-sm"
            placeholder="https://…"
          />
          <label className="cursor-pointer rounded border px-3 py-2 text-sm">
            {busy ? "Uploading…" : "Upload"}
            <input
              type="file"
              disabled={busy}
              onChange={(e) => upload(e.target.files?.[0])}
              accept={
                block.type === "audio"
                  ? "audio/*"
                  : block.type === "video"
                    ? "video/*"
                    : undefined
              }
              className="hidden"
            />
          </label>
        </div>
      )}
      {canEdit ? (
        <input
          aria-label="Media caption"
          value={draft.caption || ""}
          onChange={(e) => setDraft({ ...draft, caption: e.target.value })}
          onBlur={save}
          placeholder="Caption…"
          className="mt-2 w-full bg-transparent text-sm text-gray-500"
        />
      ) : (
        content.caption && (
          <figcaption className="mt-2 text-sm text-gray-500">
            {content.caption}
          </figcaption>
        )
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {!url && !canEdit && (
        <p className="text-sm text-gray-400">Attachment unavailable</p>
      )}
    </figure>
  );
}
export function BookmarkBlock({ block, onUpdate, canEdit }) {
  const content =
    typeof block.content === "object" && block.content
      ? block.content
      : { url: block.content || "" };
  const [draft, setDraft] = useState(content);
  const [error, setError] = useState("");
  useEffect(() => setDraft(content), [block.content]);
  const url = safeUrl(content.url);
  const save = () => {
    if (draft.url && !safeUrl(draft.url)) {
      setError("Use a valid HTTP(S) URL.");
      return;
    }
    setError("");
    onUpdate(draft);
  };
  const [previewing,setPreviewing]=useState(false);
  const preview=async()=>{
    setPreviewing(true);setError("");
    try{
      const {data}=await api.post("/link-preview",{url:draft.url});
      const next={...draft,...data.data};
      setDraft(next);onUpdate(next);
    }catch(error){setError(error.response?.data?.error || error.message);}
    finally{setPreviewing(false);}
  };
  return (
    <div className="my-2 rounded border border-gray-200 p-3 dark:border-gray-700">
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="block"
        >
          <strong>{content.title || url}</strong>
          {content.description && (
            <p className="text-sm text-gray-500">{content.description}</p>
          )}
          <span className="text-xs text-gray-400">{url}</span>
        </a>
      )}
      {canEdit && (
        <div className="mt-2 space-y-1">
          <button type="button" className="text-sm underline" disabled={previewing || !draft.url} onClick={preview}>{previewing ? "Fetching preview…" : "Fetch link preview"}</button>
          {["url", "title", "description"].map((field) => (
            <input
              key={field}
              aria-label={`Bookmark ${field}`}
              value={draft[field] || ""}
              onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
              onBlur={save}
              placeholder={field === "url" ? "https://…" : field}
              className="w-full bg-transparent p-1 text-sm"
            />
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export function ContentsBlock() {
  const { blocks } = useDocument();
  const headings = [];
  const walk = (items, depth = 0) => {
    if (depth > 12) return;
    for (const b of items || []) {
      if (/^heading[123]$/.test(b.type))
        headings.push({
          id: b.id,
          level: Number(b.type.slice(-1)),
          title: plainText(b.content) || "Untitled heading",
        });
      if (Array.isArray(b.content?.children))
        walk(b.content.children, depth + 1);
      for (const column of b.content?.columns || [])
        walk(column.blocks, depth + 1);
    }
  };
  walk(blocks);
  return (
    <nav
      aria-label="Table of contents"
      className="my-3 rounded border border-gray-100 p-3 dark:border-gray-800"
    >
      {headings.length ? (
        headings.map((h) => (
          <a
            key={h.id}
            href={`#block-${h.id}`}
            onClick={() =>
              document
                .getElementById(`block-${h.id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "center" })
            }
            style={{ paddingLeft: (h.level - 1) * 16 }}
            className="block py-1 text-sm text-gray-500 hover:underline"
          >
            {h.title}
          </a>
        ))
      ) : (
        <p className="text-sm text-gray-400">
          Add headings to show a table of contents.
        </p>
      )}
    </nav>
  );
}
export function BreadcrumbBlock({ pageId }) {
  const { publicContext } = useDocument();
  const [trail, setTrail] = useState([]);
  useEffect(() => {
    let active = true;
    (async () => {
      const result = [];
      const seen = new Set();
      let next = pageId;
      while (next && !seen.has(next) && seen.size < 30) {
        seen.add(next);
        try {
          const r = publicContext
            ? await publicGet(`/pages/${next}`)
            : (await api.get(`/pages/${next}`)).data;
          result.unshift(r.data);
          next = r.data.parent_id;
        } catch {
          break;
        }
      }
      if (active) setTrail(result);
    })();
    return () => {
      active = false;
    };
  }, [pageId, publicContext]);
  return (
    <nav
      aria-label="Page breadcrumbs"
      className="my-2 flex flex-wrap items-center gap-2 text-sm text-gray-500"
    >
      {trail.map((page, i) => (
        <React.Fragment key={page.id}>
          {i > 0 && <span>/</span>}
          <RouterLink
            to={
              publicContext
                ? `/public/${page.id}`
                : page.type === "database"
                  ? `/databases/${page.id}`
                  : `/pages/${page.id}`
            }
          >
            {page.icon} {page.title}
          </RouterLink>
        </React.Fragment>
      ))}
    </nav>
  );
}

function SyncedPicker({ onSelect }) {
  const { pages } = usePages();
  const [pageId, setPageId] = useState("");
  const [blocks, setBlocks] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    setBlocks([]);
    setError("");
    if (!pageId) return;
    api
      .get(`/pages/${pageId}/blocks`)
      .then((r) => setBlocks(r.data.data || []))
      .catch((e) => setError(errorMessage(e)));
  }, [pageId]);
  return (
    <div className="space-y-2 rounded border p-3">
      <label className="block text-sm">
        Source page
        <select
          aria-label="Synced source page"
          value={pageId}
          onChange={(e) => setPageId(e.target.value)}
          className="ml-2 rounded border bg-transparent p-1"
        >
          <option value="">Choose page…</option>
          {pages
            .filter((p) => p.type !== "database")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
        </select>
      </label>
      {blocks
        .filter((b) => b.type !== "synced")
        .map((b) => (
          <button
            type="button"
            key={b.id}
            onClick={() =>
              onSelect({ sourcePageId: pageId, sourceBlockId: b.id })
            }
            className="block w-full rounded p-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            {b.type} · {plainText(b.content).slice(0, 90) || "Untitled block"}
          </button>
        ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function SyncedBlock({ block, onUpdate, canEdit }) {
  const context = useDocument();
  const content =
    typeof block.content === "object" && block.content ? block.content : {};
  const { sourcePageId, sourceBlockId } = content;
  const [source, setSource] = useState(null);
  const [sourceEditable, setSourceEditable] = useState(false);
  const sourceSaveQueue = useRef(null);
  const sourceBlocks = useRef([]);
  const [sourceSaving, setSourceSaving] = useState(false);
  const [error, setError] = useState("");
  const ancestors = context.syncedAncestors || [];
  const sourceKey = `${sourcePageId}:${sourceBlockId}`;
  const cycle = ancestors.includes(sourceKey) || sourceBlockId === block.id;
  useEffect(() => {
    let active = true;
    setSource(null);
    sourceSaveQueue.current = null;
    setSourceEditable(false);
    setError("");
    if (!sourcePageId || !sourceBlockId || cycle || content.detached) return;
    const load = context.publicContext
      ? publicGet(`/pages/${sourcePageId}/blocks`).then((r) => ({
          blocks: r.data,
          editable: false,
        }))
      : Promise.all([
          api.get(`/pages/${sourcePageId}/blocks`),
          api.get(`/pages/${sourcePageId}`),
        ]).then(([b, p]) => ({
          blocks: b.data.data,
          editable: !!p.data.data.access?.canEdit,
        }));
    load
      .then((r) => {
        if (!active) return;
        const b = r.blocks.find((b) => b.id === sourceBlockId);
        if (!b) throw new Error("Source block was removed");
        setSource(b);
        setSourceEditable(r.editable);
        sourceBlocks.current = r.blocks;
        if (!context.publicContext && r.editable)
          sourceSaveQueue.current = createDocumentSaveQueue({
            baseline: r.blocks,
            read: () =>
              api
                .get(`/pages/${sourcePageId}/blocks`)
                .then((response) => response.data),
            write: async (snapshot, revision) => {
              const next = snapshot.find((item) => item.id === sourceBlockId);
              const response = await api.patch(
                `/pages/${sourcePageId}/blocks/${sourceBlockId}`,
                {
                  revision,
                  content: next.content,
                },
              );
              return {
                data: snapshot.map((item) =>
                  item.id === sourceBlockId ? response.data.data : item,
                ),
                revision: response.data.revision,
              };
            },
            onSaved: () => {
              if (active) setError("");
            },
            onError: (e) => {
              if (active) setError(errorMessage(e));
            },
            onSaving: (value) => {
              if (active) setSourceSaving(value);
            },
          });
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [
    sourcePageId,
    sourceBlockId,
    context.publicContext,
    cycle,
    !!content.detached,
  ]);
  if (!sourceBlockId)
    return canEdit && !context.publicContext ? (
      <SyncedPicker onSelect={onUpdate} />
    ) : null;
  if (cycle)
    return <p className="text-sm text-red-600">Circular synced reference</p>;
  const samePageSource =
    sourcePageId === context.pageId
      ? context.blocks?.find((item) => item.id === sourceBlockId)
      : null;
  const save = (next) => {
    if (samePageSource && canEdit && context.updateBlock) {
      context.updateBlock(sourceBlockId, next);
      return;
    }
    if (!sourceSaveQueue.current || !canEdit || !sourceEditable) return;
    setSource((previous) => ({ ...previous, content: next }));
    sourceBlocks.current = sourceBlocks.current.map((item) =>
      item.id === sourceBlockId ? { ...item, content: next } : item,
    );
    sourceSaveQueue.current.enqueue(sourceBlocks.current);
  };
  const unsync = () =>
    onUpdate({
      ...content,
      detached: cloneBlockContent(samePageSource || source),
    });
  const effective = content.detached || samePageSource || source;
  return (
    <div className="my-2 rounded border border-red-200 p-2 dark:border-red-900">
      <div className="mb-2 flex gap-3 text-xs text-gray-500">
        <span>
          {content.detached
            ? "Detached copy"
            : sourceSaving
              ? "Saving original…"
              : "Synced content"}
        </span>
        <RouterLink
          to={
            context.publicContext
              ? `/public/${sourcePageId}#block-${sourceBlockId}`
              : `/pages/${sourcePageId}#block-${sourceBlockId}`
          }
        >
          View original
        </RouterLink>
        {canEdit && source && !content.detached && (
          <button onClick={unsync} className="ml-auto">
            Unsync this copy
          </button>
        )}
      </div>
      {error && !content.detached && (
        <p role="alert" className="text-sm text-red-600">
          {error}{" "}
          {source && (
            <button
              type="button"
              className="underline"
              onClick={() =>
                sourceSaveQueue.current?.enqueue(sourceBlocks.current)
              }
            >
              Retry saving original
            </button>
          )}
        </p>
      )}
      {effective ? (
        <DocumentProvider
          value={{ ...context, syncedAncestors: [...ancestors, sourceKey] }}
        >
          <BlockRenderer
            block={effective}
            canEdit={
              !!(
                canEdit &&
                (content.detached ||
                  (samePageSource && context.updateBlock) ||
                  sourceEditable)
              )
            }
            pageId={content.detached ? context.pageId : sourcePageId}
            onUpdate={(next) =>
              content.detached
                ? onUpdate({
                    ...content,
                    detached: { ...effective, content: next },
                  })
                : save(next)
            }
            onDelete={() => {}}
          />
        </DocumentProvider>
      ) : (
        <p className="text-sm text-gray-400">Loading source…</p>
      )}
    </div>
  );
}
