import React, { useEffect, useMemo, useRef } from "react";
import { Columns, GripVertical, Plus } from "lucide-react";
import NestedBlocks from "./NestedBlocks";
import { buildContentForType } from "../../utils/blockContent";
import "./columns.css";

function resizePair(columns, index, delta) {
  const left = columns[index].width || 1;
  const total = left + (columns[index + 1].width || 1);
  const width = Math.max(total * 0.15, Math.min(total * 0.85, left + delta));
  return columns.map((column, i) =>
    i === index ? { ...column, width } :
    i === index + 1 ? { ...column, width: total - width } : column,
  );
}

export default function ColumnsBlock({
  block,
  onUpdate,
  canEdit,
  pageId,
  publicContext,
  depth,
}) {
  const initial = useMemo(() => buildContentForType("columns", ""), [block.id]);
  const content = block.content?.columns?.length >= 2 ? block.content : initial;
  const { columns } = content;
  const container = useRef(null);
  const dragCleanup = useRef(null);
  useEffect(() => () => dragCleanup.current?.(), []);
  const save = (next, layout = content.layout) => canEdit && onUpdate({ ...content, layout, columns: next });

  const resize = (event, index) => {
    event.preventDefault();
    dragCleanup.current?.();
    const elements = [...container.current.querySelectorAll(":scope > [data-column]")];
    const width = elements.reduce((sum, element) => sum + element.getBoundingClientRect().width, 0);
    const total = columns.reduce((sum, column) => sum + (column.width || 1), 0);
    const start = event.clientX;
    let next = columns;
    const paint = (values) => elements.forEach((element, i) => {
      element.style.flexGrow = values[i].width || 1;
    });
    const move = (e) => {
      if (e.pointerId !== event.pointerId) return;
      next = resizePair(columns, index, ((e.clientX - start) / Math.max(1, width)) * total);
      paint(next);
    };
    const up = (e) => {
      if (e.pointerId !== event.pointerId) return;
      dragCleanup.current?.();
      if (e.type === "pointercancel") paint(columns);
      else if (next !== columns) save(next);
    };
    dragCleanup.current = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      dragCleanup.current = null;
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  };

  const merge = (index) => {
    const next = columns.filter((_, i) => i !== index);
    const target = Math.max(0, index - 1);
    const moved = columns[index].blocks || [];
    const kept = next[target].blocks || [];
    next[target] = { ...next[target], blocks: index === 0 ? [...moved, ...kept] : [...kept, ...moved] };
    save(next, next.length === 3 ? content.layout : null);
  };
  const dashboard = () => {
    const next = columns.length === 2
      ? [...columns, { id: crypto.randomUUID(), blocks: [] }]
      : columns;
    save(next.map((column, i) => ({ ...column, width: i === 1 ? 3.5 : 1 })), "dashboard");
  };

  return (
    <div className="workspace-columns">
      <div ref={container} className={`workspace-column-row ${content.layout === "dashboard" ? "workspace-dashboard-columns" : ""}`}>
        {columns.map((column, i) => (
          <React.Fragment key={column.id}>
            <div data-column style={{ flexGrow: column.width || 1 }}>
              <NestedBlocks
                blocks={column.blocks || []}
                canEdit={canEdit}
                pageId={pageId}
                publicContext={publicContext}
                depth={depth}
                column
                moveTargets={columns.flatMap((target, index) =>
                  target.id === column.id ? [] : [{ id: target.id, label: `column ${index + 1}` }],
                )}
                onMove={(blockId, targetId) => {
                  const item = column.blocks.find((child) => child.id === blockId);
                  if (!item) return;
                  save(columns.map((target) => {
                    if (target.id === targetId) return { ...target, blocks: [...(target.blocks || []), item] };
                    if (target.id === column.id) return { ...target, blocks: target.blocks.filter((child) => child.id !== blockId) };
                    return target;
                  }));
                }}
                onChange={(blocks) =>
                  save(columns.map((c) => c.id === column.id ? { ...c, blocks } : c))
                }
              />
            </div>
            {i < columns.length - 1 && (canEdit ? (
              <button
                aria-label={`Resize columns ${i + 1} and ${i + 2}`}
                title="Drag or use arrow keys to resize"
                type="button"
                onPointerDown={(e) => resize(e, i)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault();
                  save(resizePair(columns, i, e.key === "ArrowRight" ? 0.12 : -0.12));
                }}
                className="workspace-column-resize"
              ><GripVertical size={13} /></button>
            ) : <span className="workspace-column-resize" />)}
          </React.Fragment>
        ))}
      </div>
      {canEdit && (
        <div className="workspace-layout-tools">
        {columns.length < 5 && <button type="button" className="workspace-column-add"
          onClick={() => save([...columns, { id: crypto.randomUUID(), width: 1, blocks: [] }], null)}>
          <Plus size={14} /> Add column
        </button>}
        <details className="workspace-column-settings">
          <summary><Columns size={14} /> Layout</summary>
          <div>
            {columns.length <= 3 && <button type="button" onClick={dashboard}>Wide center with two side columns</button>}
            <button type="button" onClick={() => save(columns.map((c) => ({ ...c, width: 1 })), null)}>Equal widths</button>
            {columns.length > 2 && columns.map((column, index) => (
              <button type="button" key={column.id} onClick={() => merge(index)}>
                Merge column {index + 1} {index ? "into the left" : "into the right"}
              </button>
            ))}
          </div>
        </details>
        </div>
      )}
    </div>
  );
}
