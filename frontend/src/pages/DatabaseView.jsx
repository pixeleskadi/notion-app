import React, { useCallback, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Share2, MessageSquare, History } from "lucide-react";
import Sidebar from "../components/layout/Sidebar";
import Breadcrumb from "../components/shared/Breadcrumb";
import PageActions from "../components/shared/PageActions";
import ShareModal from "../components/shared/ShareModal";
import CommentsPanel from "../components/shared/CommentsPanel";
import VersionHistoryPanel from "../components/shared/VersionHistoryPanel";
import DatabaseSurface from "../components/database/DatabaseSurface";
import { usePages } from "../context/PageContext";
import { useSidebarOrg } from "../context/SidebarOrgContext";
import api from "../utils/api";
import AutomationPanel from "../components/database/AutomationPanel";
import RecordPolicyPanel from "../components/database/RecordPolicyPanel";
import DatabaseHistoryPanel from "../components/database/DatabaseHistoryPanel";

export default function DatabaseView() {
  const { id } = useParams();
  const { pages, updatePage } = usePages();
  const { recordVisit } = useSidebarOrg();
  const [database, setDatabase] = useState(null);
  const [panel, setPanel] = useState(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const visited = useRef(null);
  const loaded = useCallback(
    (page) => {
      setDatabase(page);
      setTitle(page.title);
      if (visited.current !== page.id) {
        visited.current = page.id;
        recordVisit(page.id, page);
      }
    },
    [id],
  );
  const saveTitle = async () => {
    if (title === database?.title || !database?.access?.canEdit) return;
    try {
      const r = await api.patch(`/pages/${id}`, {
        title,
        revision: database.revision,
      });
      setDatabase(r.data.data);
      setTitle(r.data.data.title);
      updatePage(id, { title: r.data.data.title });
    } catch (e) {
      setError(e.response?.data?.error || "Could not save title.");
      setTitle(database.title);
    }
  };
  return (
    <div className="flex min-h-screen bg-white dark:bg-gray-950 text-gray-800 dark:text-gray-100">
      <Sidebar />
      <main className="ml-64 flex-1 min-w-0">
        <header className="flex items-center justify-between gap-3 px-6 py-3 border-b border-gray-100 dark:border-gray-800">
          <Breadcrumb pages={pages} currentPage={database} />
          <div className="flex flex-wrap gap-2 justify-end">
            {database && <PageActions page={database} setPage={setDatabase} />}
            {database?.access?.canComment && (
              <button
                className="db-button"
                onClick={() => setPanel("comments")}
              >
                <MessageSquare size={13} /> Comments
              </button>
            )}
            <button className="db-button" onClick={() => setPanel("history")}>
              <History size={13} /> History
            </button>
            {database?.access?.canManage && <>
              <button className="db-button" onClick={()=>setPanel("dataHistory")}>Data history</button>
              <button className="db-button" onClick={()=>setPanel("automations")}>Automations</button>
              <button className="db-button" onClick={()=>setPanel("policy")}>Record rules</button>
            </>}
            {database?.access?.canManage && (
              <button className="db-button" onClick={() => setPanel("share")}>
                <Share2 size={13} /> Share
              </button>
            )}
          </div>
        </header>
        <div className="px-6 md:px-10 py-7">
          <div className="text-4xl mb-3">{database?.icon || "▦"}</div>
          {database?.access?.canEdit ? (
            <input
              aria-label="Database title"
              className="text-3xl font-semibold w-full outline-none bg-transparent"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          ) : (
            <h1 className="text-3xl font-semibold">{title}</h1>
          )}
          {error && (
            <p className="db-error" role="alert">
              {error}
            </p>
          )}
          <DatabaseSurface key={id} dbId={id} onDatabaseLoaded={loaded} />
        </div>
      </main>
      {panel === "share" && database && (
        <ShareModal
          pageId={id}
          page={database}
          setPage={setDatabase}
          onClose={() => setPanel(null)}
        />
      )}{" "}
      {panel === "comments" && (
        <CommentsPanel pageId={id} onClose={() => setPanel(null)} />
      )}{" "}
      {panel === "automations" && <AutomationPanel databaseId={id} onClose={()=>setPanel(null)}/>}
      {panel === "policy" && <RecordPolicyPanel databaseId={id} onClose={()=>setPanel(null)}/>}
      {panel === "dataHistory" && <DatabaseHistoryPanel databaseId={id} onClose={()=>setPanel(null)}/>}
      {panel === "history" && (
        <VersionHistoryPanel
          pageId={id}
          currentBlocks={[]}
          onRestore={() => window.dispatchEvent(new Event("workspace:changed"))}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}
