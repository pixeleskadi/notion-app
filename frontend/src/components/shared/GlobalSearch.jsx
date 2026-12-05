import LocalAnswerPanel from "./LocalAnswerPanel";
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, FileText, Database, MessageSquare, Table2 } from 'lucide-react';
import api from '../../utils/api';

const highlightSnippet = (text, term) => {
  if (!term) return text;
  const idx = text.toLowerCase().indexOf(term.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-200 dark:bg-yellow-500/40 text-inherit rounded-sm">
        {text.slice(idx, idx + term.length)}
      </mark>
      {text.slice(idx + term.length)}
    </>
  );
};

const ResultRow = ({ icon, title, subtitle, snippet, term, onClick }) => (
  <button onClick={onClick}
    className="w-full flex items-start gap-2.5 px-3 py-2 text-left rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
    <span className="shrink-0 mt-0.5 text-gray-400">{icon}</span>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <span className="text-sm text-gray-800 dark:text-gray-200 truncate">{title}</span>
        {subtitle && <span className="text-[11px] text-gray-400 shrink-0">{subtitle}</span>}
      </div>
      {snippet && (
        <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
          {highlightSnippet(snippet, term)}
        </p>
      )}
    </div>
  </button>
);

const GlobalSearch = ({ onClose }) => {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({titleOnly:false, phrase:false, type:'', creator:'', after:'', before:'', sort:'relevance'});
  const [users, setUsers] = useState([]);
  const filter = (key, value) => setFilters((current) => ({...current, [key]:value}));
  useEffect(() => { api.get('/auth/users').then((res) => setUsers(res.data.data)).catch(() => {}); }, []);
  const [results, setResults] = useState({ pages: [], blocks: [], rows: [] });
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);
  const debounceRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    if (!query.trim()) { setResults({ pages: [], blocks: [], rows: [] }); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const {data} = await api.get('/search', {
          params: {q:query.trim(), ...filters, before: filters.before ? filters.before + 'T23:59:59.999Z' : undefined},
          signal: controller.signal,
        });
        setResults(data.data);
      } catch {
        if (!controller.signal.aborted) setResults({pages:[], blocks:[], rows:[]});
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(debounceRef.current); controller.abort(); };
  }, [query, filters]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const goTo = (path) => { onClose(); navigate(path); };

  const total = results.pages.length + results.blocks.length + results.rows.length;
  const hasQuery = query.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/30 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-lg mx-4 max-h-[65vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>

        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <Search size={16} className="text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search pages, content, and databases..."
            className="flex-1 text-sm bg-transparent outline-none text-gray-700 dark:text-gray-300 placeholder-gray-400"
          />
          {loading && <div className="h-3.5 w-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0" />}
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0">
            <X size={15} />
          </button>
        </div>

        <details className="px-4 py-2 border-b text-sm">
          <summary className="cursor-pointer">Search filters</summary>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <label><input type="checkbox" checked={filters.titleOnly} onChange={(e)=>filter('titleOnly', e.target.checked)}/> Titles only</label>
            <label><input type="checkbox" checked={filters.phrase} onChange={(e)=>filter('phrase', e.target.checked)}/> Exact phrase</label>
            <label>Page type <select value={filters.type} onChange={(e)=>filter('type',e.target.value)}><option value="">All</option><option value="page">Pages</option><option value="database">Databases</option></select></label>
            <label>Creator <select value={filters.creator} onChange={(e)=>filter('creator',e.target.value)}><option value="">Everyone</option>{users.map((user)=><option key={user.id} value={user.id}>{user.username}</option>)}</select></label>
            <label>Updated after <input type="date" value={filters.after} onChange={(e)=>filter('after',e.target.value)}/></label>
            <label>Updated before <input type="date" value={filters.before} onChange={(e)=>filter('before',e.target.value)}/></label>
            <label>Sort <select value={filters.sort} onChange={(e)=>filter('sort',e.target.value)}><option value="relevance">Relevance</option><option value="updated">Recently updated</option></select></label>
          </div>
        </details>
        <div className="flex-1 overflow-y-auto p-2">
          {hasQuery && <LocalAnswerPanel query={query} onOpen={goTo} />}
          {!hasQuery ? (
            <p className="text-xs text-gray-400 text-center py-8">Start typing to search everything — pages, text, and database properties.</p>
          ) : !loading && total === 0 ? (
            <p className="text-xs text-gray-400 text-center py-8">No results for "{query}"</p>
          ) : (
            <>
              {results.pages.length > 0 && (
                <div className="mb-1">
                  <p className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-gray-400">Pages</p>
                  {results.pages.map(p => (
                    <ResultRow key={p.id}
                      icon={p.icon ? <span className="text-sm">{p.icon}</span> : (p.type === 'database' ? <Database size={14} /> : <FileText size={14} />)}
                      title={p.title || 'Untitled'}
                      term={query}
                      onClick={() => goTo(p.type === 'database' ? `/databases/${p.id}` : `/pages/${p.id}`)}
                    />
                  ))}
                </div>
              )}

              {results.blocks.length > 0 && (
                <div className="mb-1">
                  <p className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-gray-400">Content</p>
                  {results.blocks.map(b => (
                    <ResultRow key={b.id}
                      icon={<MessageSquare size={14} />}
                      title={b.pageTitle}
                      subtitle={b.pageIcon}
                      snippet={b.snippet}
                      term={query}
                      onClick={() => goTo(b.pageType === 'database' ? `/databases/${b.pageId}` : `/pages/${b.pageId}#block-${b.id}`)}
                    />
                  ))}
                </div>
              )}

              {results.rows.length > 0 && (
                <div className="mb-1">
                  <p className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-gray-400">Database rows</p>
                  {results.rows.map(r => (
                    <ResultRow key={r.rowId}
                      icon={<Table2 size={14} />}
                      title={r.rowTitle}
                      subtitle={`${r.databaseTitle} · ${r.propertyName}`}
                      snippet={r.snippet}
                      term={query}
                      onClick={() => goTo(`/pages/${r.pageId}`)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-800 text-[11px] text-gray-400 flex items-center gap-3 shrink-0">
          <span><kbd className="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700">Esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
};

export default GlobalSearch;
