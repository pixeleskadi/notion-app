import React, { useState, useRef } from 'react';
import { X, Sparkles, Copy, Check } from 'lucide-react';

const COMMANDS = [
  { id: 'summarize', label: 'Summarize' },
  { id: 'rewrite', label: 'Rewrite' },
  { id: 'expand', label: 'Expand' },
  { id: 'translate', label: 'Translate' },
  { id: 'ask', label: 'Ask' },
];

const AIPanel = ({ pageId, blocks = [], onClose }) => {
  const [command, setCommand] = useState('summarize');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = async () => {
    setLoading(true);
    setResult('');

    // Build content from page blocks
    const pageContent = blocks.map(b => {
      if (typeof b.content === 'string') return b.content;
      if (b.content?.text) return b.content.text;
      return '';
    }).filter(Boolean).join('\n') || 'No page content.';

    const token = localStorage.getItem('notion_token');
    try {
      const apiBase = import.meta.env.VITE_API_URL || '';
      const res = await fetch(`${apiBase}/api/ai/assist`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ command, content: pageContent, question, pageId })
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.text) setResult(r => r + data.text);
              if (data.error) setResult('Error: ' + data.error);
            } catch {}
          }
        }
      }
    } catch (e) {
      setResult('Error: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const copy = () => {
    navigator.clipboard.writeText(result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/30 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white dark:bg-gray-900 rounded-t-xl sm:rounded-xl shadow-2xl w-full sm:w-[420px] max-h-[80vh] flex flex-col"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400">
            <Sparkles size={15} />
            <span className="font-medium text-sm">AI Assistant</span>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"><X size={15} /></button>
        </div>

        <div className="p-4 flex gap-2 flex-wrap border-b border-gray-100 dark:border-gray-800">
          {COMMANDS.map(c => (
            <button key={c.id} onClick={() => setCommand(c.id)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors
                ${command === c.id ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
              {c.label}
            </button>
          ))}
        </div>

        {command === 'ask' && (
          <div className="px-4 pt-3">
            <textarea
              value={question}
              onChange={e => setQuestion(e.target.value)}
              placeholder="Ask a question about this page..."
              className="w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 bg-transparent text-gray-800 dark:text-gray-200 placeholder-gray-400 outline-none focus:border-purple-400 resize-none"
              rows={2}
            />
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-3 min-h-[80px]">
          {loading && (
            <div className="flex items-center gap-2 text-gray-400 text-sm">
              <div className="w-3 h-3 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
              Thinking...
            </div>
          )}
          {result && (
            <div className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{result}</div>
          )}
          {!result && !loading && (
            <p className="text-xs text-gray-400 text-center mt-2">Run a command to see results</p>
          )}
        </div>

        <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-800 flex gap-2">
          <button onClick={run} disabled={loading || (command === 'ask' && !question.trim())}
            className="flex-1 py-2 text-sm rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
            {loading ? 'Running...' : 'Run'}
          </button>
          {result && (
            <button onClick={copy} className="px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800">
              {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AIPanel;
