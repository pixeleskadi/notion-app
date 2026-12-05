import React, { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { usePages } from "../../context/PageContext";
import { useAuth } from "../../context/AuthContext";
import { useSidebarOrg } from "../../context/SidebarOrgContext";
import {
  Moon,
  Sun,
  Plus,
  FileText,
  Database,
  ChevronRight,
  ChevronDown,
  Trash2,
  Upload,
  AlertTriangle,
  Pin,
  Clock,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Search,
  Keyboard,
} from "lucide-react";
import ImportModal from "../shared/ImportModal";
import GlobalSearch from "../shared/GlobalSearch";
import KeyboardShortcutsModal from "../shared/KeyboardShortcutsModal";
import AddToFolderMenu from "./AddToFolderMenu";
import FolderTreeItem from "./FolderTreeItem";
import api from "../../utils/api";

// ─── Regular page tree item (mirrors parent_id nesting) ──────────────────────
const PageTreeItem = ({ page, depth = 0, allPages, onNavigate, onDelete }) => {
  const [expanded, setExpanded] = useState(page.type !== "database");
  const [showMenu, setShowMenu] = useState(false);
  const location = useLocation();
  const children = allPages.filter((p) => p.parent_id === page.id);
  const isActive =
    location.pathname === `/pages/${page.id}` ||
    location.pathname === `/databases/${page.id}`;
  const route =
    page.type === "database" ? `/databases/${page.id}` : `/pages/${page.id}`;

  return (
    <div>
      <div
        className={`group relative flex items-center gap-1 px-2 py-1 rounded cursor-pointer text-sm
          ${isActive ? "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"}`}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
      >
        {children.length > 0 ? (
          <button
            onClick={() => setExpanded(!expanded)}
            className="p-0.5 shrink-0"
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <span className="shrink-0 text-xs">
          {page.icon || (page.type === "database" ? "🗄️" : "📄")}
        </span>
        <span className="flex-1 truncate" onClick={() => onNavigate(route)}>
          {page.title || "Untitled"}
        </span>
        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu((v) => !v);
            }}
            className="p-0.5 text-gray-400 hover:text-blue-500"
            title="Organize"
          >
            <MoreHorizontal size={12} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete(page.id);
            }}
            className="p-0.5 text-gray-400 hover:text-red-500"
          >
            <Trash2 size={11} />
          </button>
        </div>
        {showMenu && (
          <div className="absolute left-full top-0 ml-1">
            <AddToFolderMenu page={page} onClose={() => setShowMenu(false)} />
          </div>
        )}
      </div>
      {expanded &&
        children.map((child) => (
          <PageTreeItem
            key={child.id}
            page={child}
            depth={depth + 1}
            allPages={allPages}
            onNavigate={onNavigate}
            onDelete={onDelete}
          />
        ))}
    </div>
  );
};

// ─── Collapsible section wrapper ───────────────────────────────────────────
const Section = ({
  title,
  icon: Icon,
  children,
  defaultOpen = true,
  action,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-1">
      <div className="flex items-center justify-between px-2 py-1 group">
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
        >
          {open ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
          <Icon size={11} />
          {title}
        </button>
        {action}
      </div>
      {open && <div>{children}</div>}
    </div>
  );
};

// ─── Simple flat item row (for Pinned / Recents) ──────────────────────────
const FlatItemRow = ({ item, idKey, onNavigate, extra }) => {
  const route =
    item.type === "database"
      ? `/databases/${item[idKey]}`
      : `/pages/${item[idKey]}`;
  const location = useLocation();
  const isActive = location.pathname === route;
  return (
    <div
      onClick={() => onNavigate(route)}
      className={`group flex items-center gap-2 px-2 py-1 rounded text-sm cursor-pointer
        ${isActive ? "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"}`}
      style={{ paddingLeft: "20px" }}
    >
      <span className="shrink-0 text-xs">
        {item.icon || (item.type === "database" ? "🗄️" : "📄")}
      </span>
      <span className="flex-1 truncate">{item.title || "Untitled"}</span>
      {extra}
    </div>
  );
};

const Sidebar = () => {
  const { pages, createPage, deletePage, refetch } = usePages();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    folders,
    folderItems,
    pinned,
    recents,
    createFolder,
    deleteFolder,
    togglePin,
  } = useSidebarOrg();

  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    return saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [mobileOpen,setMobileOpen]=useState(false);
  useEffect(()=>setMobileOpen(false),[location.pathname]);
  const [showImport, setShowImport] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setMobileOpen(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSearch(true);
        return;
      }
      // "?" opens the shortcuts help — but never while actually typing
      // (page content, inputs, textareas) so it doesn't hijack real text entry.
      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = document.activeElement;
        const tag = el?.tagName;
        const isEditable = el?.isContentEditable;
        if (tag !== "INPUT" && tag !== "TEXTAREA" && !isEditable) {
          e.preventDefault();
          setShowShortcuts(true);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const rootPages = pages.filter((p) => !p.parent_id && !p.archived_at);
  const rootFolders = folders.filter((f) => !f.parent_folder_id);

  const toggleDark = () => {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
    setIsDark(next);
  };

  const handleNew = async (type) => {
    try {
      const page = await createPage(null, type);
      navigate(
        type === "database" ? `/databases/${page.id}` : `/pages/${page.id}`,
      );
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Move this page and its children to Trash?")) return;
    try {
      await deletePage(id);
      navigate("/home");
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateRootFolder = async () => {
    const name = prompt("Folder name:");
    if (name && name.trim()) await createFolder(name.trim());
  };

  const handleCreateSubfolder = async (parentFolderId) => {
    const name = prompt("Sub-folder name:");
    if (name && name.trim()) await createFolder(name.trim(), parentFolderId);
  };

  const handleDeleteFolder = async (folderId) => {
    if (
      !confirm(
        "Delete this folder? Pages inside will not be deleted, just removed from this folder.",
      )
    )
      return;
    await deleteFolder(folderId);
  };

  return (
    <>
    <button type="button" aria-controls="workspace-navigation" aria-expanded={mobileOpen}
      className="md:hidden fixed top-2 left-2 z-40 rounded border bg-white dark:bg-gray-900 px-3 py-2 text-sm"
      onClick={()=>setMobileOpen(!mobileOpen)}>{mobileOpen ? "Close navigation" : "Menu"}</button>
    {mobileOpen && <button className="md:hidden fixed inset-0 z-20 bg-black/30" aria-label="Close navigation drawer" onClick={()=>setMobileOpen(false)} />}
    <aside id="workspace-navigation" aria-label="Workspace navigation" className={`fixed left-0 top-0 bottom-0 w-64 bg-gray-50 dark:bg-gray-900 border-r border-gray-200 dark:border-gray-700 flex-col z-30 md:z-10 md:flex ${mobileOpen ? "flex pt-11" : "hidden"}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-3 border-b border-gray-200 dark:border-gray-700 shrink-0">
        <span className="font-semibold text-sm text-gray-800 dark:text-gray-100">
          📝 My Workspace
        </span>
        <button
          onClick={toggleDark}
          className="p-1 rounded text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pt-2 shrink-0">
        <button
          onClick={() => setShowSearch(true)}
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-gray-400 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 transition-colors"
        >
          <Search size={12} />
          <span className="flex-1 text-left">Search...</span>
          <kbd className="text-[10px] px-1 rounded bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* New buttons */}
      <div className="flex gap-2 px-3 py-2 shrink-0">
        <button
          onClick={() => handleNew("page")}
          className="flex-1 flex items-center gap-1 justify-center text-xs py-1.5 rounded border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-blue-400 hover:text-blue-500 transition-colors"
        >
          <Plus size={11} />
          <FileText size={11} /> Page
        </button>
        <button
          onClick={() => handleNew("database")}
          className="flex-1 flex items-center gap-1 justify-center text-xs py-1.5 rounded border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-blue-400 hover:text-blue-500 transition-colors"
        >
          <Plus size={11} />
          <Database size={11} /> DB
        </button>
      </div>

      {/* Scrollable body: Pinned, Recents, Folders, Page tree */}
      <nav className="flex-1 overflow-y-auto px-1 py-1">
        {/* Pinned */}
        {pinned.length > 0 && (
          <Section title="Pinned" icon={Pin} defaultOpen={true}>
            {pinned.map((item) => (
              <FlatItemRow
                key={item.page_id}
                item={item}
                idKey="page_id"
                onNavigate={navigate}
                extra={
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePin(item.page_id, item, false);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 text-gray-300 hover:text-red-400 shrink-0"
                  >
                    <Pin size={11} className="fill-current" />
                  </button>
                }
              />
            ))}
          </Section>
        )}

        {/* Recents */}
        {recents.length > 0 && (
          <Section title="Recents" icon={Clock} defaultOpen={false}>
            {recents.slice(0, 8).map((item) => (
              <FlatItemRow
                key={item.page_id}
                item={item}
                idKey="page_id"
                onNavigate={navigate}
              />
            ))}
          </Section>
        )}

        {/* Custom folders (MOCs, organization) */}
        <Section
          title="Folders"
          icon={Folder}
          defaultOpen={true}
          action={
            <button
              onClick={handleCreateRootFolder}
              className="opacity-0 group-hover:opacity-100 p-0.5 text-gray-400 hover:text-blue-500 transition-opacity"
            >
              <FolderPlus size={11} />
            </button>
          }
        >
          {rootFolders.length === 0 ? (
            <p className="text-[11px] text-gray-400 px-3 py-1">
              No folders yet — group pages into a MOC, project, or category.
            </p>
          ) : (
            rootFolders.map((folder) => (
              <FolderTreeItem
                key={folder.id}
                folder={folder}
                depth={0}
                allFolders={folders}
                allItems={folderItems}
                onCreateSubfolder={handleCreateSubfolder}
                onDeleteFolder={handleDeleteFolder}
              />
            ))
          )}
        </Section>

        {/* Regular page tree */}
        <Section title="All pages" icon={FileText} defaultOpen={true}>
          {rootPages.length === 0 ? (
            <p className="text-xs text-gray-400 dark:text-gray-500 px-3 py-1">
              No pages yet. Create one above!
            </p>
          ) : (
            rootPages.map((page) => (
              <PageTreeItem
                key={page.id}
                page={page}
                allPages={pages}
                onNavigate={navigate}
                onDelete={handleDelete}
              />
            ))
          )}
        </Section>
      </nav>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-gray-200 dark:border-gray-700 space-y-1 shrink-0">
        <button
          onClick={() => setShowImport(true)}
          className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
        >
          <Upload size={12} /> Import workspace
        </button>
        <button
          onClick={() => setShowShortcuts(true)}
          className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
        >
          <Keyboard size={12} />
          <span className="flex-1 text-left">Keyboard shortcuts</span>
          <kbd className="text-[10px] px-1 rounded bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600">
            ?
          </kbd>
        </button>
        <button onClick={() => navigate("/inbox")} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-gray-800 rounded">Inbox & reminders</button>
        <button onClick={() => navigate("/graph")} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-gray-800 rounded">Workspace graph</button>
        <button
          onClick={() => navigate("/calendar")}
          className="w-full text-left px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 rounded"
        >
          Google Calendar
        </button>
        <button
          onClick={() => navigate("/settings")}
          className="w-full text-left px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 rounded"
        >
          Settings, export & Trash
        </button>
        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-gray-500 dark:text-gray-400 truncate">
            {user?.username}
          </span>
          <button
            onClick={logout}
            className="text-xs text-gray-400 hover:text-red-500 transition-colors"
          >
            Logout
          </button>
        </div>
      </div>

      {showImport && <ImportModal onClose={() => setShowImport(false)} />}
      {showSearch && <GlobalSearch onClose={() => setShowSearch(false)} />}
      {showShortcuts && (
        <KeyboardShortcutsModal onClose={() => setShowShortcuts(false)} />
      )}
    </aside>
    </>
  );
};

export default Sidebar;
