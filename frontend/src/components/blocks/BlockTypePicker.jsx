import React, { useState, useEffect, useRef } from "react";

export const BLOCK_TYPES = [
  { type: "text", label: "Text", icon: "T", desc: "Plain paragraph" },
  { type: "heading1", label: "Heading 1", icon: "H1", desc: "Large heading" },
  { type: "heading2", label: "Heading 2", icon: "H2", desc: "Medium heading" },
  { type: "heading3", label: "Heading 3", icon: "H3", desc: "Small heading" },
  { type: "bullet", label: "Bullet list", icon: "•", desc: "Unordered list" },
  {
    type: "numbered",
    label: "Numbered list",
    icon: "1.",
    desc: "Ordered list",
  },
  { type: "checklist", label: "Checklist", icon: "☑", desc: "To-do items" },
  { type: "toggle", label: "Toggle", icon: "▶", desc: "Collapsible block" },
  { type: "subpage", label: "Page", icon: "📄", desc: "Create a sub-page" },
  { type: "code", label: "Code", icon: "<>", desc: "Code block" },
  { type: "image", label: "Image", icon: "🖼", desc: "Image from URL" },
  { type: "embed", label: "Embed", icon: "🔗", desc: "Embed a URL" },
  { type: "divider", label: "Divider", icon: "—", desc: "Horizontal rule" },
  {
    type: "columns",
    label: "Columns",
    icon: "⋮⋮",
    desc: "2-5 side by side columns",
  },
  {
    type: "inline_database",
    label: "Database view",
    icon: "🗄️",
    desc: "Create or link a live database",
    terms: "linked database table calendar timeline board embed",
  },
  { type: "focus_timer", label: "Focus timer", icon: "◷", desc: "Set a focus session" },
  { type: "quote", label: "Quote", icon: "❞", desc: "Quoted rich text" },
  { type: "callout", label: "Callout", icon: "💡", desc: "Highlighted note" },
  {
    type: "equation",
    label: "Equation",
    icon: "∑",
    desc: "LaTeX math equation",
  },
  {
    type: "toc",
    label: "Table of contents",
    icon: "☷",
    desc: "Links to page headings",
  },
  {
    type: "breadcrumb",
    label: "Breadcrumb",
    icon: "⌁",
    desc: "Parent page navigation",
  },
  {
    type: "file",
    label: "File",
    icon: "📎",
    desc: "Upload or link a file / PDF",
  },
  { type: "audio", label: "Audio", icon: "♪", desc: "Uploaded audio or URL" },
  { type: "video", label: "Video", icon: "▶", desc: "Uploaded video or URL" },
  {
    type: "bookmark",
    label: "Bookmark",
    icon: "🔖",
    desc: "URL with title and description",
  },
  {
    type: "synced",
    label: "Synced block",
    icon: "↔",
    desc: "Reference an existing block",
  },
  {
    type: "table",
    label: "Simple table",
    icon: "▦",
    desc: "Simple table with rows and columns",
  },
];

const prominent = ["table", "inline_database", "columns"];
const ordered = [
  ...prominent.map((type) => BLOCK_TYPES.find((block) => block.type === type)),
  ...BLOCK_TYPES.filter((block) => !prominent.includes(block.type)),
];

const BlockTypePicker = ({ onCreate, onClose, searchOverride }) => {
  const [search, setSearch] = useState(searchOverride ?? "");
  const ref = useRef(null);
  const inputRef = useRef(null);
  const resultsRef = useRef(null);
  const isInline = searchOverride !== undefined; // triggered by / in editor

  useEffect(() => {
    if (searchOverride !== undefined) setSearch(searchOverride);
  }, [searchOverride]);

  useEffect(() => {
    if (!isInline) inputRef.current?.focus();
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [onClose, isInline]);

  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = ordered.filter((block) =>
    words.every((word) =>
      [block.label, block.type, block.terms].some((value) => value?.toLowerCase().includes(word)),
    ),
  );
  useEffect(() => {
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }, [search]);
  const pick = (type) => { onCreate(type); onClose(); };

  return (
    <div
      role="dialog"
      aria-label="Insert block"
      ref={ref}
      className="w-56 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 shadow-xl overflow-hidden"
    >
      {!isInline && (
        <div className="p-2 border-b border-gray-100 dark:border-gray-800">
          <input
            ref={inputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search block types"
            placeholder="Search blocks"
            onKeyDown={(event) => {
              if (event.key === "Enter" && filtered.length) {
                event.preventDefault();
                pick(filtered[0].type);
              }
              if (event.key === "ArrowDown") {
                event.preventDefault();
                resultsRef.current?.querySelector("button")?.focus();
              }
            }}
            className="w-full text-sm bg-transparent outline-none text-gray-700 dark:text-gray-300 placeholder-gray-400"
          />
        </div>
      )}
      <div ref={resultsRef} className="max-h-64 overflow-y-auto py-1">
        {filtered.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-3">No results</p>
        ) : (
          filtered.map((b) => (
            <button
              key={b.type}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(b.type)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const next = event.key === "ArrowDown"
                  ? event.currentTarget.nextElementSibling
                  : event.currentTarget.previousElementSibling || inputRef.current;
                next?.focus();
              }}
              className="w-full flex items-center gap-3 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800 text-left transition-colors"
            >
              <span className="w-7 h-7 flex items-center justify-center rounded bg-gray-100 dark:bg-gray-800 text-xs font-mono shrink-0">
                {b.icon}
              </span>
              <div>
                <div className="text-sm text-gray-700 dark:text-gray-300 font-medium">
                  {b.label}
                </div>
                <div className="text-xs text-gray-400">{b.desc}</div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

export default BlockTypePicker;
