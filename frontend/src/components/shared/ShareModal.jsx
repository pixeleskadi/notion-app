import React, { useEffect, useState } from "react";
import { X, Globe, Lock, Users, Copy, Check } from "lucide-react";
import api from "../../utils/api";
import { useAuth } from "../../context/AuthContext";

const SHARING_OPTIONS = [
  {
    value: "private",
    label: "Private",
    desc: "Owner and explicitly granted users; inherited access may apply",
    Icon: Lock,
  },
  {
    value: "shared",
    label: "Shared",
    desc: "Existing workspace members can edit",
    Icon: Users,
  },
  {
    value: "public",
    label: "Public",
    desc: "Anyone with the link",
    Icon: Globe,
  },
];

const ShareModal = ({ pageId, page, setPage, onClose }) => {
  const { user } = useAuth();
  const [sharing, setSharing] = useState(page?.sharing || "private");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const canManage = !!page?.access?.canManage;
  const sharingOptions = user?.workspaceMember === false && user.id === page?.owner_id
    ? SHARING_OPTIONS.filter(({ value }) => value !== "shared")
    : SHARING_OPTIONS;

  const [grants, setGrants] = useState([]);
  const [users, setUsers] = useState([]);
  const [person, setPerson] = useState("");
  const [role, setRole] = useState("view");
  const [grantBusy, setGrantBusy] = useState(false);
  const grantUrl = `/permissions/${pageId}/permissions`;
  const refreshGrants = async () => setGrants((await api.get(grantUrl)).data.data);
  useEffect(() => {
    if (!canManage) return;
    Promise.all([refreshGrants(), api.get("/auth/users").then((r) => setUsers(r.data.data))])
      .catch((e) => setError(e.response?.data?.error || e.message));
  }, [pageId, canManage]);
  const changeGrant = async (change) => {
    setError(""); setGrantBusy(true);
    try { await change(); await refreshGrants(); }
    catch (e) { setError(e.response?.data?.error || e.message); }
    finally { setGrantBusy(false); }
  };
  const roleOptions = <><option value="view">Can view</option><option value="comment">Can comment</option><option value="edit">Can edit</option><option value="full">Full access</option></>;
  const publicUrl = `${window.location.origin}/public/${pageId}`;

  const save = async (val) => {
    if (!canManage || saving) return;
    setError("");
    setSaving(true);
    try {
      const res = await api.patch(`/pages/${pageId}`, { sharing: val });
      setPage?.(res.data.data);
      setSharing(val);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const copy = () => {
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-800">
          <span className="font-medium text-sm text-gray-800 dark:text-gray-200">
            Share settings
          </span>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <X size={15} />
          </button>
        </div>

        {error && (
          <p role="alert" className="p-4 text-red-600">
            {error}
          </p>
        )}
        {!canManage && (
          <p className="px-4 pt-4 text-sm text-gray-500">
            Full access is required to change sharing.
          </p>
        )}
        {page?.parent_id && (
          <label className="block px-4 pt-4 text-sm">
            <input
              type="checkbox"
              disabled={!canManage || saving}
              checked={!!page.inherit_permissions}
              onChange={async (e) => {
                try {
                  const r = await api.patch(`/pages/${pageId}`, {
                    inherit_permissions: e.target.checked,
                  });
                  setPage?.(r.data.data);
                } catch (err) {
                  setError(err.response?.data?.error || err.message);
                }
              }}
            />{" "}
            Inherit access from parent
          </label>
        )}
        <div className="p-4 space-y-2">
          {sharingOptions.map(({ value, label, desc, Icon }) => (
            <button
              key={value}
              disabled={!canManage || saving}
              onClick={() => save(value)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors text-left
                ${sharing === value ? "border-blue-400 bg-blue-50 dark:bg-blue-900/20 dark:border-blue-500" : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"}`}
            >
              <Icon
                size={15}
                className={
                  sharing === value ? "text-blue-500" : "text-gray-400"
                }
              />
              <div>
                <div
                  className={`text-sm font-medium ${sharing === value ? "text-blue-700 dark:text-blue-300" : "text-gray-700 dark:text-gray-300"}`}
                >
                  {label}
                </div>
                <div className="text-xs text-gray-400">{desc}</div>
              </div>
              {sharing === value && (
                <div className="ml-auto w-2 h-2 rounded-full bg-blue-500" />
              )}
            </button>
          ))}
        </div>

        {canManage && <section className="p-4 border-t space-y-2" aria-label="Direct access">
          <h2 className="font-medium">Direct access</h2>
          {grants.map((grant) => <div key={grant.id} className="flex flex-wrap items-center gap-2">
            <span className="flex-1">{grant.username}</span>
            <select aria-label={`Role for ${grant.username}`} disabled={grantBusy} value={grant.level} onChange={(e) => {
              const level=e.target.value;
              changeGrant(() => api.post(grantUrl,{user_id:grant.user_id,level}));
            }}>{roleOptions}</select>
            <button disabled={grantBusy} onClick={() => changeGrant(() => api.delete(`${grantUrl}/${grant.user_id}`))}>Remove</button>
          </div>)}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => {
            e.preventDefault();
            changeGrant(async () => { await api.post(grantUrl,{user_id:person,level:role}); setPerson(""); });
          }}>
            <select aria-label="Workspace member" value={person} onChange={(e)=>setPerson(e.target.value)}><option value="">Add a person</option>
              {users.filter((user)=>user.id!==page?.owner_id && !grants.some((g)=>g.user_id===user.id)).map((user)=><option key={user.id} value={user.id}>{user.username}</option>)}
            </select>
            <select aria-label="Access level" value={role} onChange={(e)=>setRole(e.target.value)}>{roleOptions}</select>
            <button disabled={!person || grantBusy}>Grant access</button>
          </form>
        </section>}
        {sharing === "public" && (
          <div className="px-4 pb-4">
            <div className="flex items-center gap-2 p-2 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <span className="flex-1 text-xs text-gray-500 truncate">
                {publicUrl}
              </span>
              <button
                onClick={copy}
                className="text-gray-400 hover:text-gray-600 shrink-0"
              >
                {copied ? (
                  <Check size={13} className="text-green-500" />
                ) : (
                  <Copy size={13} />
                )}
              </button>
            </div>
          </div>
        )}

        <div className="px-4 pb-4">
          <button
            onClick={onClose}
            className="w-full py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
          >
            {saving ? "Saving..." : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ShareModal;
