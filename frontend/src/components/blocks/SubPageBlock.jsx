import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePages } from "../../context/PageContext";
import { useDocument } from "./DocumentContext";
import api from "../../utils/api";

function PageLinkBlock({
  block,
  onUpdate,
  canEdit,
  pageId,
  publicContext,
  onCreated,
  linkOptions = [],
}) {
  const targetId = block.content?.subPageId;
  const [target, setTarget] = useState(null);
  const [title, setTitle] = useState("");
  const [editing, setEditing] = useState(!targetId);
  const [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    let active = true;
    setTarget(null);
    if (!targetId) return;
    const request = publicContext
      ? fetch(
          `${import.meta.env.VITE_API_URL || ""}/api/public/pages/${encodeURIComponent(targetId)}`,
        ).then(async (r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
      : api.get(`/pages/${encodeURIComponent(targetId)}`).then((r) => r.data);
    request
      .then((r) => {
        if (active) {
          setTarget(r.data);
          setTitle(r.data.title);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetId, publicContext]);
  const save = async () => {
    if (!canEdit || !title.trim() || busy.current) return;
    busy.current = true;
    setError("");
    try {
      const response = targetId
        ? await api.patch(`/pages/${targetId}`, { title: title.trim() })
        : await api.post("/pages", {
            title: title.trim(),
            type: "page",
            parent_id: pageId,
          });
      const page = response.data.data;
      setTarget(page);
      await onUpdate({ subPageId: page.id });
      setEditing(false);
      await onCreated?.();
    } catch (e) {
      setError(e.response?.data?.error || "Could not save page");
    } finally {
      busy.current = false;
    }
  };
  if (!targetId && !canEdit) return null;
  return (
    <div className="my-1 rounded border border-gray-100 p-2 dark:border-gray-800">
      {linking && canEdit ? (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Existing page to link" value=""
            className="min-w-0 max-w-full rounded border bg-transparent p-1 text-sm"
            onChange={(event) => {
              const subPageId = event.target.value;
              if (!subPageId) return;
              onUpdate({ subPageId });
              setLinking(false);
              setEditing(false);
            }}>
            <option value="">Choose a workspace page</option>
            {linkOptions.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}
          </select>
          <button className="text-sm underline" onClick={() => setLinking(false)}>Cancel</button>
        </div>
      ) : editing && canEdit ? (
        <div className="flex flex-wrap gap-2">
          <input
            autoFocus
            aria-label="Subpage title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
              if (e.key === "Escape") setEditing(false);
            }}
            placeholder="Page title…"
            className="min-w-0 flex-1 bg-transparent text-sm"
          />
          <button
            type="button"
            onClick={save}
            className="text-sm text-blue-600"
          >
            Save page
          </button>
          {!targetId && linkOptions.length > 0 && (
            <button type="button" className="text-xs underline" onClick={() => setLinking(true)}>Link existing page</button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {target ? (
            <Link
              className="flex-1 text-sm font-medium hover:underline"
              to={
                publicContext
                  ? `/public/${target.id}`
                  : target.type === "database"
                    ? `/databases/${target.id}`
                    : `/pages/${target.id}`
              }
            >
              {target.icon || "📄"} {target.title}
            </Link>
          ) : (
            <span className="text-sm text-gray-400">Unavailable page</span>
          )}
          {canEdit && (!targetId || target?.access?.canEdit) && (
            <button
              type="button"
              className="text-xs text-gray-400"
              onClick={() => setEditing(true)}
            >
              {targetId ? "Rename" : "Create page"}
            </button>
          )}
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
function PrivatePageLink(props) {
  const { pages, refetch } = usePages();
  const options = pages.filter((page) => page.id !== props.pageId && !page.archived_at);
  return <PageLinkBlock {...props} linkOptions={options} onCreated={refetch} />;
}
export default function SubPageBlock(props) {
  const context = useDocument();
  const publicContext = props.publicContext ?? context.publicContext;
  return publicContext ? (
    <PageLinkBlock {...props} publicContext canEdit={false} />
  ) : (
    <PrivatePageLink {...props} publicContext={false} />
  );
}
