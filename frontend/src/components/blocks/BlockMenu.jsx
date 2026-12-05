import React, { useState, useRef, useEffect } from 'react';
import { RefreshCw, Paintbrush, Link2, Copy, Trash2, ChevronRight, Plus } from 'lucide-react';
import { TURN_INTO_TYPES, BLOCK_COLORS } from '../../utils/blockContent';
import BlockTypePicker from "./BlockTypePicker";
import { useToast } from '../../context/ToastContext';

const TYPE_LABEL = Object.fromEntries(TURN_INTO_TYPES.map(t => [t.type, t.label]));

// Notion-style block context menu — opened by clicking (not dragging) the
// drag handle. Flyout submenus for Turn into / Color, matching the reference.
const BlockMenu = ({ block, pageId, onTurnInto, onColor, onDuplicate, onDelete, onInsertBelow, onClose }) => {
  const [submenu, setSubmenu] = useState(null); // 'turnInto' | 'color' | null
  const ref = useRef(null);
  const { showToast } = useToast();

  useEffect(() => {
    const onClick = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const copyLink = () => {
    const url = `${window.location.origin}/pages/${pageId}#block-${block.id}`;
    navigator.clipboard.writeText(url)
      .then(() => showToast('Link copied to clipboard', 'success'))
      .catch(() => showToast('Could not copy link', 'error'));
    onClose();
  };

  return (
    <div ref={ref} className="absolute z-40 left-0 top-full mt-1 w-52 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1 text-sm">
      <p className="px-3 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-wide text-gray-400">
        {TYPE_LABEL[block.type] || block.type}
      </p>

      {onInsertBelow && (
        <div className="relative">
          <button type="button" onClick={() => setSubmenu(submenu === "insert" ? null : "insert")}
            className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800">
            <Plus size={13} /> Insert below
          </button>
          {submenu === "insert" && <div className="relative mx-1 my-1">
            <BlockTypePicker onCreate={onInsertBelow} onClose={onClose} />
          </div>}
        </div>
      )}

      {/* Turn into */}
      <div className="relative">
        <button
          onMouseEnter={() => setSubmenu('turnInto')}
          onClick={() => setSubmenu(s => s === 'turnInto' ? null : 'turnInto')}
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
          <span className="flex items-center gap-2"><RefreshCw size={13} /> Turn into</span>
          <ChevronRight size={12} className="text-gray-300" />
        </button>
        {submenu === 'turnInto' && (
          <div onMouseLeave={() => setSubmenu(null)}
            className="absolute left-full top-0 ml-1 w-44 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1 max-h-72 overflow-y-auto">
            {TURN_INTO_TYPES.map(t => (
              <button key={t.type} onClick={() => { onTurnInto(t.type); onClose(); }}
                disabled={t.type === block.type}
                className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800 ${t.type === block.type ? 'text-blue-500 font-medium' : 'text-gray-700 dark:text-gray-300'}`}>
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Color */}
      <div className="relative">
        <button
          onMouseEnter={() => setSubmenu('color')}
          onClick={() => setSubmenu(s => s === 'color' ? null : 'color')}
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
          <span className="flex items-center gap-2"><Paintbrush size={13} /> Color</span>
          <ChevronRight size={12} className="text-gray-300" />
        </button>
        {submenu === 'color' && (
          <div onMouseLeave={() => setSubmenu(null)}
            className="absolute left-full top-0 ml-1 w-40 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl py-1">
            {BLOCK_COLORS.map(c => (
              <button key={c.label} onClick={() => { onColor(c.value); onClose(); }}
                className={`w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800 ${(block.color || null) === c.value ? 'text-blue-500 font-medium' : 'text-gray-700 dark:text-gray-300'}`}>
                <span className={`h-3.5 w-3.5 rounded shrink-0 ${c.swatch}`} />
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="my-1 border-t border-gray-100 dark:border-gray-800" />

      <button onClick={copyLink}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
        <Link2 size={13} /> Copy link to block
      </button>
      <button onClick={() => { onDuplicate(); onClose(); }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
        <Copy size={13} /> Duplicate
      </button>

      <div className="my-1 border-t border-gray-100 dark:border-gray-800" />

      <button onClick={() => { onDelete(); onClose(); }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20">
        <Trash2 size={13} /> Delete
      </button>
    </div>
  );
};

export default BlockMenu;
