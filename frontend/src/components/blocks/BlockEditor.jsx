import { clearBlockDraft, loadBlockDraft, storeBlockDraft } from "../../utils/offlineWorkspace.js";
import React, { useEffect, useRef, useState } from "react";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  DragOverlay,
  closestCenter,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import BlockRenderer from "./BlockRenderer";
import BlockTypePicker from "./BlockTypePicker";
import BlockMenu from "./BlockMenu";
import {
  extractHtml,
  buildContentForType,
  colorClasses,
} from "../../utils/blockContent";
import { plainText, cloneBlockContent } from "./editorUtils";
import { DocumentProvider } from "./DocumentContext";
import api from "../../utils/api";
import { canonicalBlocks, createDocumentSaveQueue } from "./documentSaveQueue";

function ColumnDropZone({ blockId, visible }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col::${blockId}` });
  return visible ? (
    <div
      ref={setNodeRef}
      className={`absolute bottom-0 right-0 top-0 z-20 w-1/3 rounded border-2 border-dashed ${isOver ? "border-blue-400 bg-blue-100/50" : "border-transparent"}`}
    >
      {isOver && <span className="text-xs text-blue-600">New column</span>}
    </div>
  ) : null;
}
function SortableBlock({
  block,
  index,
  pageId,
  canEdit,
  onUpdate,
  onDelete,
  onSplit,
  onSlashCommand,
  onTurnInto,
  onColor,
  onDuplicate,
  onInsertBelow,
  onTableTrigger,
  focus,
  dragging,
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: block.id,
    disabled: !canEdit,
  });
  const [menu, setMenu] = useState(false);
  return (
    <div
      id={`block-${block.id}`}
      data-comment-block={block.id}
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.2 : 1,
      }}
      className={`group relative flex scroll-mt-24 items-start gap-1 rounded py-1 workspace-editor-block ${colorClasses(block.color)}`}
    >
      {canEdit && (
        <div className="relative mt-1 shrink-0 workspace-editor-handle">
          <button
            type="button"
            {...attributes}
            {...listeners}
            onClick={() => setMenu(true)}
            aria-label="Block menu or drag to reorder"
            className="cursor-grab p-1 text-gray-300 hover:text-gray-500"
          >
            <GripVertical size={14} />
          </button>
          {menu && (
            <BlockMenu
              block={block}
              pageId={pageId}
              onTurnInto={(type) => onTurnInto(block.id, type)}
              onColor={(color) => onColor(block.id, color)}
              onDuplicate={() => onDuplicate(block.id)}
              onInsertBelow={(type) => onInsertBelow(type, block.id)}
              onDelete={() => onDelete(block.id)}
              onClose={() => setMenu(false)}
            />
          )}
        </div>
      )}
      <div className="relative min-w-0 flex-1">
        <BlockRenderer
          block={block}
          index={index}
          pageId={pageId}
          canEdit={canEdit}
          onUpdate={(content) => onUpdate(block.id, content)}
          onDelete={() => onDelete(block.id)}
          onAddAfter={(split) => onSplit(block, split)}
          onSlashCommand={(type) => onSlashCommand(block, type)}
          onTableTrigger={(count) => onTableTrigger(block.id, count)}
          autoFocus={focus}
        />
        <ColumnDropZone blockId={block.id} visible={dragging && canEdit} />
      </div>
    </div>
  );
}
function columnFirstCollision(args) {
  const { pointerCoordinates, droppableContainers } = args;
  if (!pointerCoordinates)
    return closestCenter({
      ...args,
      droppableContainers: droppableContainers.filter(
        (d) => !String(d.id).startsWith("col::"),
      ),
    });
  for (const d of droppableContainers.filter((d) =>
    String(d.id).startsWith("col::"),
  )) {
    const r = d.rect.current;
    if (
      r &&
      pointerCoordinates.x >= r.left &&
      pointerCoordinates.x <= r.right &&
      pointerCoordinates.y >= r.top &&
      pointerCoordinates.y <= r.bottom
    )
      return [{ id: d.id }];
  }
  return closestCenter({
    ...args,
    droppableContainers: droppableContainers.filter(
      (d) => !String(d.id).startsWith("col::"),
    ),
  });
}

export default function BlockEditor({
  blocks = [],
  setBlocks,
  pageId,
  canEdit,
  publicContext = false,
  remoteRevision,
}) {
  const [picker, setPicker] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [focus, setFocus] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [, tick] = useState(0);
  const current = useRef(blocks);
  const mounted = useRef(true);
  const history = useRef({ past: [], future: [], lastTextAt: 0 });
  const [conflict, setConflict] = useState(false);
  const acknowledged = useRef(blocks);
  const [savedDraft, setSavedDraft] = useState(null);
  const saveQueue = useRef(null);
  if (!saveQueue.current)
    saveQueue.current = createDocumentSaveQueue({
      baseline: blocks,
      allowMerge: true,
      read: () => api.get(`/pages/${pageId}/blocks`).then((r) => r.data),
      write: (snapshot, revision) =>
        api
          .put(`/pages/${pageId}/blocks/batch`, {
            revision,
            blocks: snapshot.map((b, position) => ({
              id: b.id,
              type: b.type,
              content: b.content,
              color: b.color || null,
              parent_block_id: b.parent_block_id || null,
              position,
            })),
          })
          .then((r) => r.data),
      onSaved: (snapshot, saved, { merged, pending, draftConflict } = {}) => {
        acknowledged.current = saved;
        if (draftConflict) return;
        if (current.current === snapshot || (merged && pending)) {
          const next = pending ?? saved;
          current.current = next;
          if (mounted.current) setBlocks?.(next);
        }
        if (current.current === saved) clearBlockDraft(pageId);
        else storeBlockDraft(pageId, { baseline:saved, draft:current.current });
        if (!mounted.current) return;
        if (merged) {
          history.current = { past: [], future: [], lastTextAt: 0 };
          tick((value) => value + 1);
        }
        setError("");
        setConflict(false);
      },
      onError: (e) => {
        if (mounted.current) {
          setConflict(e.response?.status === 409);
          setError(
            e.response?.data?.error ||
              "Changes are not saved. Your draft is still visible; retry before leaving.",
          );
        }
      },
      onSaving: (value) => {
        if (mounted.current) setSaving(value);
      },
    });
  useEffect(() => {
    current.current = blocks;
  }, [blocks]);
  useEffect(() => {
    mounted.current = true;
    current.current = blocks;
    history.current = { past: [], future: [], lastTextAt: 0 };
    return () => {
      mounted.current = false;
    };
  }, [pageId]);
  useEffect(() => {
    if (publicContext || !setBlocks || remoteRevision == null) return;
    saveQueue.current.synchronize(() => current.current, (latest) => {
      if (!mounted.current) return;
      acknowledged.current = latest;
      current.current = latest;
      history.current = { past: [], future: [], lastTextAt: 0 };
      setBlocks(latest);
    }).catch(() => {});
  }, [remoteRevision, pageId, publicContext]);
  useEffect(() => {
    const scroll = () => {
      let id;
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      if (id.startsWith("block-"))
        requestAnimationFrame(() =>
          document
            .getElementById(id)
            ?.scrollIntoView({ block: "center", behavior: "smooth" }),
        );
    };
    scroll();
    window.addEventListener("hashchange", scroll);
    return () => window.removeEventListener("hashchange", scroll);
  }, [blocks, pageId]);
  useEffect(() => {
    const preventLosingDraft = (event) => {
      if (!saving && !error) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLosingDraft);
    return () => window.removeEventListener("beforeunload", preventLosingDraft);
  }, [saving, error]);
  const local = (next) => {
    current.current = next;
    setBlocks?.(next);
  };
  // Serialize full-document mutations. This prevents a slow earlier response
  // from overwriting newer text and makes column moves and undo atomic.
  const persist = (snapshot) => {
    storeBlockDraft(pageId, { baseline:acknowledged.current, draft:snapshot });
    return saveQueue.current.enqueue(snapshot);
  };
  useEffect(() => {
    if (!canEdit || publicContext) return;
    const saved = loadBlockDraft(pageId);
    if (saved?.draft && canonicalBlocks(saved.draft) !== canonicalBlocks(blocks)) setSavedDraft(saved);
    const online = () => {
      if (current.current !== acknowledged.current && canonicalBlocks(current.current) !== canonicalBlocks(acknowledged.current))
        persist(current.current);
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [pageId, canEdit, publicContext]);
  const apply = (next, text = false) => {
    if (!canEdit) return;
    const now = Date.now();
    const h = history.current;
    if (!text || now - h.lastTextAt > 800) {
      h.past.push(JSON.parse(JSON.stringify(current.current)));
      if (h.past.length > 50) h.past.shift();
    }
    h.lastTextAt = text ? now : 0;
    h.future = [];
    local(next);
    tick((x) => x + 1);
    persist(next);
  };
  const travel = (direction) => {
    const h = history.current;
    const from = direction === "undo" ? h.past : h.future;
    const to = direction === "undo" ? h.future : h.past;
    if (!canEdit || !from.length) return;
    to.push(JSON.parse(JSON.stringify(current.current)));
    const next = from.pop();
    local(next);
    tick((x) => x + 1);
    persist(next);
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const dragEnd = ({ active, over }) => {
    setActiveId(null);
    if (!canEdit || !over || active.id === over.id) return;
    const before = current.current;
    const dragged = before.find((b) => b.id === active.id);
    if (!dragged) return;
    if (String(over.id).startsWith("col::")) {
      const targetId = over.id.slice(5);
      const target = before.find((b) => b.id === targetId);
      if (!target || targetId === active.id) return;
      let content;
      if (target.type === "columns") {
        if (target.content?.columns?.length >= 5) return;
        content = {
          ...target.content,
          columns: [
            ...(target.content?.columns || []),
            {
              id: crypto.randomUUID(),
              width: 1,
              blocks: [{ ...dragged, parent_block_id: null }],
            },
          ],
        };
      } else
        content = {
          columns: [
            {
              id: crypto.randomUUID(),
              width: 1,
              blocks: [
                { ...target, id: crypto.randomUUID(), parent_block_id: null },
              ],
            },
            {
              id: crypto.randomUUID(),
              width: 1,
              blocks: [{ ...dragged, parent_block_id: null }],
            },
          ],
        };
      apply(
        before
          .filter((b) => b.id !== active.id)
          .map((b) =>
            b.id === targetId ? { ...b, type: "columns", content } : b,
          ),
      );
      return;
    }
    const a = before.findIndex((b) => b.id === active.id);
    const b = before.findIndex((b) => b.id === over.id);
    if (a >= 0 && b >= 0) apply(arrayMove(before, a, b));
  };
  const create = (type, afterId, split) => {
    if (!canEdit) return;
    setPicker(false);
    const before = current.current;
    const i = afterId
      ? before.findIndex((b) => b.id === afterId)
      : before.length - 1;
    const original = before[i];
    if (
      split &&
      original &&
      ["bullet", "numbered", "checklist"].includes(original.type) &&
      !plainText(split.before) &&
      !plainText(split.after)
    ) {
      apply(
        before.map((b) =>
          b.id === original.id ? { ...b, type: "text", content: "" } : b,
        ),
      );
      return;
    }
    const next = [...before];
    if (split && original)
      next[i] = {
        ...original,
        content:
          original.content && typeof original.content === "object"
            ? { ...original.content, text: split.before }
            : split.before,
      };
    const id = crypto.randomUUID();
    next.splice(i + 1, 0, {
      id,
      type,
      page_id: pageId,
      content: buildContentForType(type, split?.after || ""),
      color: null,
    });
    apply(next);
    setFocus(id);
  };
  const update = (id, content) =>
    apply(
      current.current.map((b) => (b.id === id ? { ...b, content } : b)),
      true,
    );
  const remove = (id) => apply(current.current.filter((b) => b.id !== id));
  const turn = (id, type) =>
    apply(
      current.current.map((b) =>
        b.id === id
          ? { ...b, type, content: buildContentForType(type, extractHtml(b)) }
          : b,
      ),
    );
  const color = (id, color) =>
    apply(current.current.map((b) => (b.id === id ? { ...b, color } : b)));
  const duplicate = (id) => {
    const next = [...current.current];
    const i = next.findIndex((b) => b.id === id);
    if (i >= 0) {
      next.splice(i + 1, 0, {
        ...next[i],
        id: crypto.randomUUID(),
        content: cloneBlockContent(next[i].content),
      });
      apply(next);
    }
  };
  const tableTrigger = (id, count) => {
    const cells = Array.from(
      { length: Math.max(2, Math.min(10, count)) },
      () => "",
    );
    apply(
      current.current.map((b) =>
        b.id === id
          ? {
              ...b,
              type: "table",
              content: {
                hasHeader: true,
                headerRow: {
                  id: crypto.randomUUID(),
                  cells: cells.map((_, i) => `Column ${i + 1}`),
                },
                rows: [{ id: crypto.randomUUID(), cells }],
              },
            }
          : b,
      ),
    );
  };
  const active = blocks.find((b) => b.id === activeId);
  return (
    <DocumentProvider
      value={{
        pageId,
        blocks,
        publicContext,
        updateBlock: canEdit ? update : null,
      }}
    >
      <div data-workspace-uncommitted={saving || error ? "" : undefined} className="min-h-[200px] text-gray-800 dark:text-gray-200">
        {savedDraft && <section className="my-2 border rounded p-2 text-sm" aria-label="Recover local draft">
        <p>A draft from this browser is available.</p>
        {canonicalBlocks(savedDraft.baseline) === canonicalBlocks(acknowledged.current) && <button className="underline mr-3" onClick={()=>{
          current.current = savedDraft.draft;
          setBlocks?.(savedDraft.draft);
          persist(savedDraft.draft);
          setSavedDraft(null);
        }}>Restore and save draft</button>}
        <button className="underline mr-3" onClick={()=>{
          const url=URL.createObjectURL(new Blob([JSON.stringify(savedDraft.draft,null,2)],{type:"application/json"}));
          const link=document.createElement("a");link.href=url;link.download="workspace-draft.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }}>Download draft</button>
        <button className="underline" onClick={()=>setSavedDraft(null)}>Dismiss</button>
      </section>}
      {canEdit && (
          <div className="mb-3 flex items-center gap-3 text-xs text-gray-400">
            <button
              type="button"
              onClick={() => travel("undo")}
              disabled={!history.current.past.length}
              className="disabled:opacity-30"
            >
              Undo edit
            </button>
            <button
              type="button"
              onClick={() => travel("redo")}
              disabled={!history.current.future.length}
              className="disabled:opacity-30"
            >
              Redo edit
            </button>
            <span className="ml-auto" aria-live="polite">
              {saving ? "Saving…" : error ? "Unsaved changes" : "Saved"}
            </span>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mb-3 rounded bg-red-50 p-3 text-sm text-red-700"
          >
            {error}{" "}
            {conflict ? (
              <button
                type="button"
                onClick={() => {
                  const body = new Blob(
                    [JSON.stringify(current.current, null, 2)],
                    {
                      type: "application/json",
                    },
                  );
                  const url = URL.createObjectURL(body);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "unsaved-page-draft.json";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="underline"
              >
                Download unsaved draft
              </button>
            ) : (
              <button
                type="button"
                onClick={() => persist(current.current)}
                className="underline"
              >
                Retry save
              </button>
            )}
          </div>
        )}
        <DndContext
          sensors={sensors}
          collisionDetection={columnFirstCollision}
          onDragStart={({ active }) => setActiveId(active.id)}
          onDragEnd={dragEnd}
        >
          <SortableContext
            items={blocks.map((b) => b.id)}
            strategy={verticalListSortingStrategy}
          >
            {blocks.map((block, index) => (
              <SortableBlock
                key={block.id}
                block={block}
                index={index}
                pageId={pageId}
                canEdit={canEdit}
                onUpdate={update}
                onDelete={remove}
                onSplit={(b, split) =>
                  create(
                    split &&
                      ["bullet", "numbered", "checklist"].includes(b.type)
                      ? b.type
                      : "text",
                    b.id,
                    split,
                  )
                }
                onSlashCommand={(b, type) =>
                  plainText(b.content).trim()
                    ? create(type, b.id)
                    : turn(b.id, type)
                }
                onTurnInto={turn}
                onColor={color}
                onDuplicate={duplicate}
                onInsertBelow={create}
                onTableTrigger={tableTrigger}
                focus={block.id === focus}
                dragging={!!activeId}
              />
            ))}
          </SortableContext>
          <DragOverlay dropAnimation={null}>
            {active && (
              <div className="rounded border bg-white p-3 shadow dark:bg-gray-900">
                {plainText(active.content).slice(0, 80) || active.type}
              </div>
            )}
          </DragOverlay>
        </DndContext>
        {canEdit && (
          <div className="relative mt-3">
            <button
              type="button"
              onClick={() => setPicker(true)}
              className="rounded px-2 py-1 text-sm text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              + Add block
            </button>
            {picker && (
              <BlockTypePicker
                onCreate={(type) => create(type)}
                onClose={() => setPicker(false)}
              />
            )}
          </div>
        )}
      </div>
    </DocumentProvider>
  );
}
