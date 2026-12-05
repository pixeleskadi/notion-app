import React, { useEffect,useState } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/layout/Sidebar";
import api from "../utils/api";
import { usePages } from "../context/PageContext";

export default function InboxPage() {
  const [items,setItems]=useState({notifications:[],reminders:[]});
  const [text,setText]=useState("");
  const [due,setDue]=useState("");
  const [pageId,setPageId]=useState("");
  const [error,setError]=useState("");
  const {pages}=usePages();
  const reload=()=>api.get("/jobs/inbox").then(({data})=>setItems(data.data)).catch((e)=>setError(e.response?.data?.error || e.message));
  useEffect(()=>{reload(); const timer=setInterval(reload,15000);return()=>clearInterval(timer);},[]);
  async function update(fn) {setError("");try{await fn();await reload();}catch(e){setError(e.response?.data?.error || e.message);}}
  return <div className="flex min-h-screen dark:bg-gray-950 dark:text-gray-100"><Sidebar/><main className="ml-64 flex-1 p-6">
    <h1 className="text-3xl font-semibold">Inbox</h1>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    <form className="mt-6 grid gap-3 max-w-xl" onSubmit={(event)=>{
      event.preventDefault();update(async()=>{await api.post("/jobs/reminders",{content:text,due:new Date(due).toISOString(),pageId:pageId||null});setText("");setDue("");});
    }}>
      <label>Reminder <input className="border rounded px-2 py-1 w-full bg-transparent" required maxLength={1000} value={text} onChange={(event)=>setText(event.target.value)}/></label>
      <label>Remind me at <input className="border rounded px-2 py-1 bg-transparent" type="datetime-local" required value={due} onChange={(event)=>setDue(event.target.value)}/></label>
      <label>Linked page <select className="border rounded px-2 py-1 bg-transparent" value={pageId} onChange={(event)=>setPageId(event.target.value)}><option value="">None</option>{pages.map((p)=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
      <button className="db-button db-primary w-fit">Schedule reminder</button>
    </form>
    <h2 className="text-xl font-medium mt-8">Pending reminders</h2>
    <ul>{items.reminders.map((item)=><li key={item.id} className="py-2 border-b flex flex-wrap gap-2 justify-between"><span>{item.content} · {new Date(item.due_at).toLocaleString()}</span><button onClick={()=>update(()=>api.delete("/jobs/reminders/"+item.id))}>Cancel</button></li>)}</ul>
    {!items.reminders.length && <p className="text-sm text-gray-500">No pending reminders.</p>}
    <h2 className="text-xl font-medium mt-8">Notifications</h2>
    <ul>{items.notifications.map((item)=><li key={item.id} className="py-2 border-b flex flex-wrap gap-2 justify-between">
      {item.page_id ? <Link className="underline" to={`/${pages.find((page)=>page.id===item.page_id)?.type === "database" ? "databases" : "pages"}/${item.page_id}`}>{item.content}</Link> : <span>{item.content}</span>}
      {!item.read_at && <button onClick={()=>update(()=>api.put(`/jobs/inbox/${item.id}/read`))}>Mark read</button>}
    </li>)}</ul>
    {!items.notifications.length && <p className="text-sm text-gray-500">No notifications yet.</p>}
  </main></div>;
}
