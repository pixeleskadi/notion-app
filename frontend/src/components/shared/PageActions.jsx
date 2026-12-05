import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../utils/api";
import { usePages } from "../../context/PageContext";
export default function PageActions({ page, setPage }) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState("");
  const { pages, refetch } = usePages(),
    navigate = useNavigate();
  const a = page.access || {};
  const save = async (values) => {
    setError("");
    try {
      const r = await api.patch(`/pages/${page.id}`, values);
      setPage(r.data.data);
      await refetch();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  };
  return (
    <div className="relative">
      <button
        title="Page actions"
        onClick={() => setOpen(!open)}
        className="px-2 py-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        •••
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 p-4 w-72 bg-white dark:bg-gray-900 border rounded-xl shadow-xl space-y-3 text-sm">
          {error && (
            <p role="alert" className="text-red-600">
              {error}
            </p>
          )}
          <label className="block">
            Font
            <select
              disabled={!a.canEdit}
              value={page.font || "default"}
              onChange={(e) => save({ font: e.target.value })}
              className="w-full p-1 border rounded bg-transparent"
            >
              <option value="default">Default</option>
              <option value="serif">Serif</option>
              <option value="mono">Monospace</option>
            </select>
          </label>
          <label className="block">
            <input
              type="checkbox"
              disabled={!a.canEdit}
              checked={!!page.small_text}
              onChange={(e) => save({ small_text: e.target.checked })}
            />{" "}
            Small text
          </label>
          {a.canManage && (
            <button
              className="block"
              onClick={() => save({ locked: !page.locked })}
            >
              {page.locked ? "Unlock page" : "Lock page"}
            </button>
          )}
          <button
            className="block"
            onClick={async () => {
              try {
                const r = await api.post(`/pages/${page.id}/duplicate`);
                await refetch();
                navigate(`/${r.data.data.type === "database" ? "databases" : "pages"}/${r.data.data.id}`);
              } catch (e) {
                setError(e.response?.data?.error || e.message);
              }
            }}
          >
            Duplicate page and subpages
          </button>
          {a.canEdit && (
            <>
              <label className="block">
                Move to
                <select
                  value={page.parent_id || ""}
                  onChange={(e) => save({ parent_id: e.target.value || null })}
                  className="w-full border p-1 rounded bg-transparent"
                >
                  <option value="">Workspace root</option>
                  {pages
                    .filter(
                      (p) =>
                        p.id !== page.id &&
                        p.type !== "database" &&
                        p.access?.canEdit,
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="block"
                onClick={() =>
                  save({ archived_at: page.archived_at ? null : true })
                }
              >
                {page.archived_at ? "Unarchive" : "Archive"}
              </button>
            </>
          )}
          <label className="block">Export page
            <select aria-label="Export page format" className="w-full border rounded bg-transparent" value="" onChange={async(event)=>{
              const format=event.target.value;
              if(!format)return;
              try {
                const response=await api.get(`/export/page/${page.id}/${format}`,{responseType:"blob"});
                const link=document.createElement("a");
                const url=URL.createObjectURL(response.data);
                link.href=url;link.download=(page.title || "workspace-page") + "." + format;link.click();
                setTimeout(()=>URL.revokeObjectURL(url),1000);
              } catch (error) {setError(error.message);}
            }}>
              <option value="">Choose a format</option><option value="html">HTML</option><option value="docx">Word (.docx)</option><option value="pdf">PDF</option>
            </select>
          </label>
          <button className="block" onClick={() => window.print()}>
            Print / save PDF
          </button>
          {a.canManage && (
            <button
              className="block text-red-600"
              onClick={async () => {
                if (!confirm("Move this page and its children to Trash?"))
                  return;
                try {
                  await api.delete(`/pages/${page.id}`);
                  await refetch();
                  navigate("/home");
                } catch (e) {
                  setError(e.response?.data?.error || e.message);
                }
              }}
            >
              Move to Trash
            </button>
          )}
          <button onClick={() => setOpen(false)} className="text-gray-500">
            Close
          </button>
        </div>
      )}
    </div>
  );
}
export function Backlinks({ pageId }) {
  const [links, setLinks] = useState([]);
  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .get(`/pages/${pageId}/backlinks`)
        .then((r) => active && setLinks(r.data.data))
        .catch(() => {});
    load();
    window.addEventListener("workspace:changed", load);
    return () => {
      active = false;
      window.removeEventListener("workspace:changed", load);
    };
  }, [pageId]);
  if (!links.length) return null;
  return (
    <details className="text-sm text-gray-500 mb-5">
      <summary>{links.length} backlinks</summary>
      {links.map((p) => (
        <a
          key={p.id + ":" + p.source_block_id}
          className="block py-1 text-blue-600"
          href={
            (p.type === "database" ? `/databases/${p.id}` : `/pages/${p.id}`) +
            `#block-${p.source_block_id}`
          }
        >
          {p.icon} {p.title}
        </a>
      ))}
    </details>
  );
}
