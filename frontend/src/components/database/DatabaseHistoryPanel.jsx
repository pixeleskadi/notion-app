import React, {useEffect,useState} from "react";
import api from "../../utils/api";
import {apiError,changedDatabase} from "../../utils/databaseValues";
import {X} from "lucide-react";

export default function DatabaseHistoryPanel({databaseId, onClose}) {
  const [entries,setEntries]=useState([]);
  const [next,setNext]=useState(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function load(cursor) {
    setBusy(true); setError("");
    try {
      const {data}=await api.get(`/databases/${databaseId}/data-history`,{params:{before:cursor || undefined}});
      setEntries((current)=>cursor ? [...current,...data.data] : data.data);
      setNext(data.next);
    } catch (e) { setError(apiError(e)); }
    finally { setBusy(false); }
  }
  useEffect(()=>{load()},[databaseId]);
  async function restore(entry) {
    if (!confirm("Restore the fields changed by this event to their previous values?")) return;
    setBusy(true); setError("");
    try { await api.post(`/databases/${databaseId}/data-history/${entry.id}/restore`); changedDatabase(databaseId); await load(); }
    catch(e){setError(apiError(e)); setBusy(false);}
  }
  return <div className="db-dialog-backdrop"><section className="db-dialog" role="dialog" aria-modal="true" aria-label="Database data history">
    <header><h2>Database data history</h2><button aria-label="Close data history" onClick={onClose}><X size={18}/></button></header>
    {error && <p role="alert" className="db-error">{error}</p>}
    {!busy && !entries.length && <p>No database edits have been recorded.</p>}
    {entries.map((entry)=><details key={entry.id} className="border rounded p-3 my-2">
      <summary>{entry.kind === "property" ? `Property · ${entry.current?.name || entry.previous?.name}` : "Record values"} · {new Date(entry.created_at).toLocaleString()}</summary>
      <div className="grid gap-2 sm:grid-cols-2 my-2">
        <div><strong>Before</strong><pre className="overflow-auto max-h-52 text-xs">{JSON.stringify(entry.previous?.cells ?? entry.previous,null,2)}</pre></div>
        <div><strong>After</strong><pre className="overflow-auto max-h-52 text-xs">{JSON.stringify(entry.current?.cells ?? entry.current,null,2)}</pre></div>
      </div>
      {entry.previous && entry.current && <button disabled={busy} className="db-button" onClick={()=>restore(entry)}>Restore previous values</button>}
    </details>)}
    {next && <button disabled={busy} className="db-button" onClick={()=>load(next)}>Load older changes</button>}
  </section></div>;
}
