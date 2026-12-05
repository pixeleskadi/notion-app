import React, {useEffect,useState} from "react";
import {X} from "lucide-react";
import api from "../../utils/api";
import CellEditor from "./CellEditor";
import {apiError,COMPUTED_TYPES} from "../../utils/databaseValues";

export default function AutomationPanel({databaseId,onClose}) {
  const [jobs,setJobs]=useState([]);
  const [templates,setTemplates]=useState([]);
  const [properties,setProperties]=useState([]);
  const [kind,setKind]=useState("template");
  const [name,setName]=useState("");
  const [templateId,setTemplate]=useState("");
  const [interval,setIntervalValue]=useState("weekly");
  const [start,setStart]=useState("");
  const [trigger,setTrigger]=useState("");
  const [action,setAction]=useState("");
  const [equals,setEquals]=useState(null);
  const [value,setValue]=useState(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const path=`/jobs/database/${databaseId}`;
  const load=()=>api.get(path).then(({data})=>setJobs(data.data));
  useEffect(()=>{
    Promise.all([load(),api.get(`/databases/${databaseId}/templates`),api.get(`/databases/${databaseId}/schema`)])
      .then(([,templateRes,schema])=>{
        setTemplates(templateRes.data.data);
        setProperties(schema.data.data.filter((p)=>!COMPUTED_TYPES.has(p.type) && !["files","person","relation"].includes(p.type)));
      }).catch((e)=>setError(apiError(e)));
  },[databaseId]);
  async function run(fn) {setBusy(true);setError("");try{await fn();await load();}catch(e){setError(apiError(e));}finally{setBusy(false);}}
  const propertyOptions=properties.map((p)=><option value={p.id} key={p.id}>{p.name}</option>);
  const triggerProperty=properties.find((p)=>p.id===trigger);
  const actionProperty=properties.find((p)=>p.id===action);
  return <div className="db-dialog-backdrop"><section className="db-dialog" role="dialog" aria-modal="true" aria-label="Database automations">
    <header><h2>Automations</h2><button aria-label="Close automations" onClick={onClose}><X size={18}/></button></header>
    {error && <p role="alert" className="db-error">{error}</p>}
    <ul className="space-y-2">{jobs.map((job)=><li className="db-card" key={job.id}>
      <div className="flex flex-wrap justify-between gap-2"><strong>{job.name}</strong><button className="db-button" onClick={()=>run(()=>api.delete(path+"/"+job.id))} disabled={busy}>Remove</button></div>
      <p className="db-muted">{job.kind==="template" ? `Repeat ${job.config.interval}` : "Run on matching changes"} · {job.active ? "Active" : "Stopped"}</p>
      {job.due_at && <p className="db-muted">Next run {new Date(job.due_at).toLocaleString()}</p>}
      {job.error && <p className="db-error">{job.error}</p>}
    </li>)}</ul>
    <form className="mt-5 space-y-3" onSubmit={(event)=>{
      event.preventDefault();
      run(async()=>{await api.post(path,{name,kind,config:kind==="template" ? {templateId,interval,start:new Date(start).toISOString()} :
        {triggerProperty:trigger,actionProperty:action,equals,set:value}});setName("");});
    }}>
      <label>Name <input required maxLength={120} value={name} onChange={(event)=>setName(event.target.value)}/></label>
      <label>Automation <select value={kind} onChange={(event)=>setKind(event.target.value)}><option value="template">Repeat a template</option><option value="record">Update a matching record</option></select></label>
      {kind==="template" ? <>
        <label>Template <select required value={templateId} onChange={(event)=>setTemplate(event.target.value)}><option value="">Choose a template</option>{templates.map((t)=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>Interval <select value={interval} onChange={(event)=>setIntervalValue(event.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
        <label>First run <input type="datetime-local" required value={start} onChange={(event)=>setStart(event.target.value)}/></label>
      </> : <>
        <label>When this property changes <select required value={trigger} onChange={(event)=>{setTrigger(event.target.value);setEquals(null)}}><option value="">Choose a property</option>{propertyOptions}</select></label>
        {triggerProperty && <fieldset className="border rounded p-2"><legend>And equals</legend><CellEditor property={triggerProperty} value={equals} onChange={setEquals}/></fieldset>}
        <label>Set this property <select required value={action} onChange={(event)=>{setAction(event.target.value);setValue(null)}}><option value="">Choose a property</option>{propertyOptions}</select></label>
        {actionProperty && <fieldset className="border rounded p-2"><legend>To this value</legend><CellEditor property={actionProperty} value={value} onChange={setValue}/></fieldset>}
      </>}
      <button className="db-button db-primary" disabled={busy || (kind==="template" ? !templateId || !start : !trigger || !action || trigger===action)}>Create automation</button>
    </form>
  </section></div>;
}
