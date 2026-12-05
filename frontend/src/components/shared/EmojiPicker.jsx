import React, { useEffect, useRef, useState } from "react";

const SEARCH_LIMIT = 240;
const emojiInput = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u20e3]/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export default function EmojiPicker({ current, onSelect, onClose }) {
  const [groups, setGroups] = useState(null);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState("Smileys & Emotion");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(SEARCH_LIMIT);
  const ref = useRef(null);
  const grid = useRef(null);
  const input = search.trim();
  const words = input.toLowerCase().split(/\s+/).filter(Boolean);
  const displayed = groups ? (input
    ? Object.values(groups).flat().filter(([glyph, name]) =>
        glyph === input || words.every((word) => name.toLowerCase().includes(word)))
    : groups[category] || []) : [];
  const pastedEmoji = emojiInput.test(input) && [...segmenter.segment(input)].length === 1;
  const choose = (emoji) => { onSelect(emoji); onClose(); };

  useEffect(() => {
    let active = true;
    import("../../data/emoji17.json")
      .then((module) => { if (active) setGroups(module.default); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const outside = (event) => { if (!ref.current?.contains(event.target)) onClose(); };
    const escape = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [onClose]);

  return (
    <div ref={ref} role="dialog" aria-label="Choose page emoji"
      className="absolute z-50 w-72 max-w-[calc(100vw-3rem)] overflow-hidden rounded-xl border border-gray-200 bg-white p-2 shadow-xl dark:border-gray-700 dark:bg-gray-900">
      <input type="search" autoFocus value={search} aria-label="Search emoji by name or paste emoji"
        placeholder="Search or paste an emoji"
        className="w-full rounded bg-gray-100 px-2 py-1.5 text-sm dark:bg-gray-800"
        onChange={(event) => { setSearch(event.target.value); setLimit(SEARCH_LIMIT); if (grid.current) grid.current.scrollTop = 0; }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (pastedEmoji || displayed.length)) {
            event.preventDefault();
            choose(pastedEmoji ? input : displayed[0][0]);
          }
        }} />
      {!input && groups && (
        <select value={category} aria-label="Emoji category"
          className="my-2 w-full rounded bg-gray-100 p-1.5 text-xs dark:bg-gray-800"
          onChange={(event) => { setCategory(event.target.value); setLimit(SEARCH_LIMIT); if (grid.current) grid.current.scrollTop = 0; }}>
          {Object.keys(groups).map((group) => <option key={group}>{group}</option>)}
        </select>
      )}
      {pastedEmoji && (
        <button className="my-1 w-full rounded p-1 text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
          onClick={() => choose(input)}>Use {input}</button>
      )}
      <div ref={grid} className="grid max-h-52 grid-cols-8 gap-0.5 overflow-y-auto py-1">
        {displayed.slice(0, limit).map(([emoji, name]) => (
          <button key={emoji} type="button" title={name} aria-label={name} aria-pressed={emoji === current}
            className="rounded p-0.5 text-xl hover:bg-gray-100 aria-pressed:bg-green-100 dark:hover:bg-gray-800 dark:aria-pressed:bg-green-900"
            onClick={() => choose(emoji)}>{emoji}</button>
        ))}
        {displayed.length > limit && (
          <button className="col-span-8 rounded p-2 text-xs hover:bg-gray-100 dark:hover:bg-gray-800"
            onClick={() => setLimit((value) => value + SEARCH_LIMIT)}>Show more emoji</button>
        )}
        {(!groups || (!displayed.length && !pastedEmoji)) && (
          <p className="col-span-8 p-2 text-xs" role="status">
            {failed ? "Emoji list is unavailable. You can still paste an emoji." : groups ? "No matching emoji." : "Loading emoji…"}
          </p>
        )}
      </div>
      {current && <button className="w-full rounded p-1 text-xs hover:bg-gray-100 dark:hover:bg-gray-800"
        onClick={() => choose("")}>Remove icon</button>}
    </div>
  );
}
