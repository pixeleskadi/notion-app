import React, { useState, useEffect } from "react";
import { Link } from "lucide-react";
import { resolveEmbed } from "../../utils/embeds.js";
import { safeUrl } from "./editorUtils";

const EmbedBlock = ({ block, onUpdate, onDelete, canEdit }) => {
  const init =
    typeof block.content === "object" && block.content !== null
      ? block.content
      : { url: block.content ?? "" };
  const [val, setVal] = useState(init);
  const [editingUrl, setEditingUrl] = useState(!init.url);

  useEffect(() => {
    const c =
      typeof block.content === "object" && block.content !== null
        ? block.content
        : { url: block.content ?? "" };
    setVal(c);
    setEditingUrl(!c.url);
  }, [block.content]);

  const save = (next) => {
    if (!next.url || safeUrl(next.url, { embed: true })) onUpdate(next);
  };
  const embed = safeUrl(val.url, { embed:true }) ? resolveEmbed(val.url) : null;
  const [loaded,setLoaded]=useState(false);
  useEffect(()=>setLoaded(false),[embed?.url]);

  return (
    <div className="my-2">
      {embed && !editingUrl ? (
        <div className="group relative rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700">
          {loaded ? <iframe
            src={embed.url}
            title={embed.title}
            className="w-full h-64 border-0"
            sandbox="allow-scripts allow-forms allow-popups"
            referrerPolicy="no-referrer"
          /> : <button type="button" className="block w-full text-left px-4 py-8" onClick={()=>setLoaded(true)}>Load {embed.title}</button>}
          {!loaded && <a href={val.url} target="_blank" rel="noopener noreferrer" className="block px-4 pb-3 text-sm underline">Open source link</a>}
          {canEdit && (
            <button
              onClick={() => setEditingUrl(true)}
              className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 bg-black/50 text-white text-xs px-2 py-1 rounded"
            >
              Change URL
            </button>
          )}
        </div>
      ) : canEdit ? (
        <div className="border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-gray-400">
            <Link size={16} />
            <span className="text-sm">Embed URL</span>
          </div>
          <input
            value={val.url}
            onChange={(e) => setVal({ url: e.target.value })}
            onBlur={() => {
              if (val.url) setEditingUrl(false);
              save(val);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setEditingUrl(false);
                save(val);
              }
            }}
            placeholder="https://..."
            autoFocus
            className="w-full text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded px-2 py-1 outline-none focus:border-blue-400 text-gray-700 dark:text-gray-300"
          />
        </div>
      ) : (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 text-gray-400 text-sm text-center">
          No embed
        </div>
      )}
    </div>
  );
};
export default EmbedBlock;
