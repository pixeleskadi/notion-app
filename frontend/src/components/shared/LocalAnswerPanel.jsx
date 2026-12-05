import React,{useState} from "react";
import api from "../../utils/api";

export default function LocalAnswerPanel({query,onOpen}){
  const [payload,setPayload]=useState(null);
  const [picked,setPicked]=useState([]);
  const [question,setQuestion]=useState("");
  const [answer,setAnswer]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function run(action){setBusy(true);setError("");try{await action();}catch(e){setError(e.response?.data?.error || e.message);}finally{setBusy(false);}}
  const path=(item)=>`/${item.type==="database"?"databases":"pages"}/${item.id}${item.blockId ? "#block-"+item.blockId : ""}`;
  return <section className="m-2 p-3 border rounded space-y-2 text-sm" aria-label="Local workspace answer">
    <button className="underline" disabled={busy || !query.trim()} onClick={()=>run(async()=>{
      const {data}=await api.get("/local-ai/sources",{params:{q:query}});
      setPayload({...data.data,query});setQuestion(query);setAnswer(null);setPicked([]);
    })}>Find sources for a local AI answer</button>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {payload && <>
      {!payload.configured && <p>Set up a local Ollama model to generate an answer.</p>}
      {payload.sources.map((item)=><label className="block" key={item.key}>
        <input type="checkbox" checked={picked.includes(item.key)} onChange={(event)=>setPicked((current)=>event.target.checked ? [...current,item.key] : current.filter((key)=>key!==item.key))}/> {item.title}
        <span className="block pl-4 text-gray-500">{item.excerpt}</span>
      </label>)}
      {!payload.sources.length && <p>No matching sources.</p>}
      <form onSubmit={(event)=>{
        event.preventDefault();
        run(async()=>{const {data}=await api.post("/local-ai/answer",{query:payload.query,question,selected:picked});setAnswer(data.data);});
      }}>
        <label>Question <input value={question} required maxLength={2000} onChange={(event)=>setQuestion(event.target.value)} className="bg-transparent border rounded p-1 w-full"/></label>
        <button type="submit" className="db-button mt-2" disabled={busy || !payload.configured || !picked.length}>Ask local model</button>
      </form>
      {answer && <><p className="whitespace-pre-wrap">{answer.answer}</p><ol className="list-decimal pl-5">{answer.sources.map((item)=>
        <li key={item.key}><button className="underline" onClick={()=>onOpen(path(item))}>{item.title}</button></li>)}</ol></>}
    </>}
  </section>;
}
