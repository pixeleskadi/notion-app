import React,{useEffect,useState} from "react";
import {X} from "lucide-react";
import api from "../../utils/api";
import {apiError,changedDatabase} from "../../utils/databaseValues";

export default function RecordPolicyPanel({databaseId,onClose}) {
  const [properties,setProperties]=useState([]);
  const [enabled,setEnabled]=useState(false);
  const [rules,setRules]=useState([]);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const path=`/databases/${databaseId}/record-policy`;
  useEffect(()=>{
    Promise.all([api.get(path),api.get(`/databases/${databaseId}/schema`)])
      .then(([settings,schema])=>{setEnabled(settings.data.data.enabled);setRules(settings.data.data.rules);setProperties(schema.data.data.filter((p)=>p.type==="person"))})
      .catch((e)=>setError(apiError(e))).finally(()=>setLoading(false));
  },[databaseId]);
  const update=(index,field,value)=>setRules((current)=>current.map((rule,i)=>i===index ? {...rule,[field]:value} : rule));
  return <div className="db-dialog-backdrop"><section className="db-dialog" role="dialog" aria-modal="true" aria-label="Record access rules">
    <header><h2>Record access rules</h2><button onClick={onClose} aria-label="Close rules"><X size={18}/></button></header>
    {error && <p role="alert" className="db-error">{error}</p>}
    <p className="db-muted">When enabled, members with access to this database must also be listed in a matching Person field. Full access to the database bypasses these rules.</p>
    <form className="mt-4 space-y-3" onSubmit={async (event)=>{
      event.preventDefault();setLoading(true);setError("");
      try{await api.put(path,{enabled,rules});changedDatabase(databaseId);onClose();}
      catch(e){setError(apiError(e));} finally{setLoading(false);}
    }}>
      <label><input type="checkbox" checked={enabled} onChange={(event)=>setEnabled(event.target.checked)} /> Restrict record access</label>
      {enabled && rules.map((rule,index)=><div className="flex flex-wrap gap-2" key={index}>
        <label>Person field <select required value={rule.propertyId} onChange={(event)=>update(index,"propertyId",event.target.value)}><option value="">Select a field</option>{properties.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Maximum access <select value={rule.level} onChange={(event)=>update(index,"level",event.target.value)}><option value="view">View</option><option value="edit">Existing page access</option></select></label>
        <button type="button" className="db-button" onClick={()=>setRules((current)=>current.filter((_,i)=>i!==index))}>Remove</button>
      </div>)}
      {enabled && <button type="button" className="db-button" disabled={rules.length>=20 || !properties.length} onClick={()=>setRules((current)=>[...current,{propertyId:properties[0]?.id || "",level:"view"}])}>Add rule</button>}
      <button className="db-button db-primary" disabled={loading || (enabled && !rules.length)}>Save rules</button>
    </form>
  </section></div>;
}
