import React, { useState, useRef } from "react";
import {
  X,
  Upload,
  FileText,
  Database,
  CheckCircle,
  AlertCircle,
} from "lucide-react";
import api from "../../utils/api";
import { usePages } from "../../context/PageContext";

const ImportModal = ({ onClose }) => {
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tables,setTables]=useState([]);
  const [table,setTable]=useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const { refetch } = usePages();

  const handleFile = (f) => {
    if (!f) return;
    if (!/\.(zip|html|docx|pdf|csv|sqlite|sqlite3|db)$/i.test(f.name)) {
      setError("Choose ZIP, HTML, DOCX, PDF, CSV or SQLite.");
      return;
    }
    setFile(f);
    setTables([]);
    setTable("");
    setError(null);
    setResult(null);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files[0]);
  };

  const handleImport = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);

    const formData = new FormData();
    formData.append("file", file);
    if (table) formData.append("table",table);

    try {
      if (/\.(?:sqlite3?|db)$/i.test(file.name) && !tables.length) {
        const res=await api.post("/import/sqlite-tables",formData);
        const names=res.data.data;
        if(!names.length)throw new Error("No ordinary tables were found.");
        setTables(names);setTable(names[0]);return;
      }
      const res = await api.post("/import", formData);
      setResult(res.data.data);
      await refetch(); // Refresh sidebar
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-md mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <div>
            <h2 className="font-semibold text-gray-800 dark:text-gray-100">
              Import workspace
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Workspace ZIP, HTML, DOCX, PDF, CSV or SQLite
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* How to export instructions */}
          <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3 text-xs text-blue-700 dark:text-blue-300 space-y-1">
            <p className="font-medium">How to export from Notion:</p>
            <p>1. Notion → Settings → Settings & members</p>
            <p>
              2. Scroll to <strong>Export all workspace content</strong>
            </p>
            <p>
              3. Format: <strong>Markdown & CSV</strong> → Export
            </p>
            <p>4. Upload the downloaded .zip here</p>
          </div>

          {/* Drop zone */}
          {!result && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors
                ${dragging ? "border-blue-400 bg-blue-50 dark:bg-blue-900/20" : "border-gray-200 dark:border-gray-700 hover:border-blue-300 hover:bg-gray-50 dark:hover:bg-gray-800"}`}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".zip,.html,.docx,.pdf,.csv,.sqlite,.sqlite3,.db"
                className="hidden"
                onChange={(e) => handleFile(e.target.files[0])}
              />
              <Upload size={24} className="mx-auto mb-2 text-gray-400" />
              {file ? (
                <div>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    {file.name}
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {(file.size / 1024).toFixed(1)} KB — ready to import
                  </p>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Drop a supported file here
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    or click to browse
                  </p>
                </div>
              )}
            </div>
          )}

          {!result && !!tables.length && <label className="block text-sm">Table to import <select value={table} onChange={(event)=>setTable(event.target.value)}>{tables.map((name)=><option key={name}>{name}</option>)}</select></label>}
          {/* Error */}
          {error && (
            <div className="flex items-start gap-2 text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-lg p-3 text-sm">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Success result */}
          {result && (
            <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-green-700 dark:text-green-400 font-medium">
                <CheckCircle size={16} />
                Import complete!
              </div>
              <div className="flex gap-4">
                <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                  <FileText size={14} className="text-blue-500" />
                  <span>
                    <strong>{result.pages}</strong> pages imported
                  </span>
                </div>
                <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                  <Database size={14} className="text-purple-500" />
                  <span>
                    <strong>{result.databases}</strong> databases imported
                  </span>
                </div>
              </div>
              {result.warnings?.length > 0 && (
                <div className="text-xs text-orange-600 dark:text-orange-400 space-y-0.5">
                  <p className="font-medium">Import notes:</p>
                  {result.warnings.map((e, i) => (
                    <p key={i}>• {e}</p>
                  ))}
                </div>
              )}
              <p className="text-xs text-gray-400">
                Check your sidebar — all imported items are there.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        {!result && (
          <div className="px-5 pb-5 flex gap-2">
            <button
              onClick={handleImport}
              disabled={!file || loading}
              className="flex-1 py-2 text-sm rounded-lg bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Importing...
                </span>
              ) : (
                file && /\.(?:sqlite3?|db)$/i.test(file.name) && !tables.length ? "Inspect tables" : "Import"
              )}
            </button>
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
          </div>
        )}
        {result && (
          <div className="px-5 pb-5">
            <button
              onClick={onClose}
              className="w-full py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ImportModal;
