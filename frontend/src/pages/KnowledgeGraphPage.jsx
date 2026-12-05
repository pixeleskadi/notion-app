import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/layout/Sidebar";
import api from "../utils/api";

export default function KnowledgeGraphPage() {
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [selected, select] = useState("");
  const [query, search] = useState("");
  const [kind, setKind] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api.get("/graph").then(({ data }) => { setGraph(data.data); select(data.data.nodes[0]?.id || ""); })
      .catch((e) => setError(e.response?.data?.error || e.message));
  }, []);
  const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph]);
  const center = nodes.get(selected);
  const connections = graph.edges.filter((edge) =>
    (edge.from === selected || edge.to === selected) && (!kind || edge.kind === kind));
  const address = (node) => `/${node.type === "database" ? "databases" : "pages"}/${node.id}`;
  return <div className="flex min-h-screen dark:bg-gray-950 dark:text-gray-100">
    <Sidebar/>
    <main className="ml-60 flex-1 min-w-0 p-6">
      <h1 className="text-2xl font-semibold">Workspace graph</h1>
      {error && <p role="alert">{error}</p>}
      <div className="grid md:grid-cols-[minmax(12rem,1fr)_3fr] gap-6 mt-5">
        <section aria-label="Pages in graph" className="border rounded p-3">
          <input className="w-full border rounded px-2 py-1 bg-transparent" aria-label="Find a page in the graph" value={query} onChange={(e) => search(e.target.value)} placeholder="Find a page"/>
          <ul className="max-h-[60vh] overflow-y-auto mt-2">{graph.nodes.filter((node) => node.title.toLowerCase().includes(query.toLowerCase())).map((node) =>
            <li key={node.id}><button className={`w-full text-left p-2 rounded ${selected === node.id ? "bg-blue-100 dark:bg-blue-950" : ""}`} onClick={() => select(node.id)}>{node.icon} {node.title}</button></li>)}</ul>
        </section>
        {center && <section className="border rounded p-4" aria-label="Connections">
          <div className="flex flex-wrap gap-4 justify-between">
            <Link className="font-semibold underline" to={address(center)}>{center.icon} {center.title}</Link>
            <label>Connection <select className="border rounded bg-transparent" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All</option>{[...new Set(graph.edges.map((edge) => edge.kind))].sort().map((type) => <option key={type}>{type}</option>)}
            </select></label>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 mt-5">
            {["Incoming", "Outgoing"].map((direction) => <div key={direction}><h2 className="text-sm font-medium">{direction}</h2>
              <ul className="space-y-2 mt-2">{connections.filter((edge) => direction === "Incoming" ? edge.to === selected : edge.from === selected)
                .map((edge) => { const node = nodes.get(direction === "Incoming" ? edge.from : edge.to); return <li key={JSON.stringify(edge)} className="flex gap-2 justify-between items-center p-2 border rounded"><button className="text-left hover:underline" onClick={() => select(node.id)}>{node.icon} {node.title}</button><span className="text-xs text-gray-500">{edge.kind}</span></li>; })}</ul>
            </div>)}
          </div>
          {!connections.length && <p className="mt-4 text-gray-500">No matching connections.</p>}
        </section>}
      </div>
    </main>
  </div>;
}
