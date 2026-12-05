import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Columns, Database, FileText, Plus } from "lucide-react";
import { usePages } from "../context/PageContext";
import Sidebar from "../components/layout/Sidebar";
import "./workspaceCanvas.css";

const HomePage = () => {
  const { pages, createPage, refetch } = usePages();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const recent = pages
    .filter((page) => !page.archived_at && !page.parent_id)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, 8);

  const handleNew = async (type, options) => {
    setCreating(true);
    setError("");
    try {
      const page = await createPage(null, type, options);
      if (options?.template) await refetch();
      navigate(type === "database" ? `/databases/${page.id}` : `/pages/${page.id}`);
    } catch (e) {
      setError(e.response?.data?.error || "This item couldn’t be created. Try again.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex h-dvh workspace-canvas">
      <Sidebar />
      <main className="ml-64 min-w-0 flex-1 overflow-y-auto workspace-library">
        <div className="workspace-library-inner">
          <header className="workspace-library-heading">
            <h1>Workspace</h1>
            <div className="workspace-library-actions">
              <button disabled={creating} onClick={() => handleNew("page")}><Plus size={15} /> Page</button>
              <button disabled={creating} onClick={() => handleNew("database")}><Database size={15} /> Database</button>
            </div>
          </header>
          <section className="workspace-starter" aria-label="Dashboard starter">
            <div className="workspace-starter-content">
              <Columns size={23} aria-hidden="true" />
              <h2>New dashboard</h2>
              <p>Start with empty, adjustable columns. Add your own pages, tables, databases, and images.</p>
              <button disabled={creating} onClick={() => handleNew("page", {
                title: "Untitled dashboard", template: "dashboard",
              })}>
                Create dashboard <ArrowRight size={16} />
              </button>
            </div>
          </section>
          {error && <p className="db-error" role="alert">{error}</p>}
          <section className="workspace-recents">
            <h2>Recent</h2>
            {recent.length ? recent.map((page) => (
              <button key={page.id} onClick={() => navigate(page.type === "database"
                ? `/databases/${page.id}` : `/pages/${page.id}`)}>
                <span className="workspace-recent-icon" aria-hidden="true">
                  {page.icon || (page.type === "database" ? <Database size={16} /> : <FileText size={16} />)}
                </span>
                <span>{page.title || "Untitled"}</span>
                <span className="workspace-recent-type">{page.type === "database" ? "Database" : "Page"}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            )) : <p>Pages and databases you create or share will appear here.</p>}
          </section>
        </div>
      </main>
    </div>
  );
};

export default HomePage;
