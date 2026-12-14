import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api from "../utils/api";
import { useAuth } from "../context/AuthContext";
import Sidebar from "../components/layout/Sidebar";
import BlockEditor from "../components/blocks/BlockEditor";
import { usePages } from "../context/PageContext";
import { useSidebarOrg } from "../context/SidebarOrgContext";
import {
  Share2,
  Sparkles,
  History,
  AlignCenter,
  StretchHorizontal,
  MessageSquare,
} from "lucide-react";
import AIPanel from "../components/shared/AIPanel";
import ShareModal from "../components/shared/ShareModal";
import EmojiPicker from "../components/shared/EmojiPicker";
import CoverImage from "../components/shared/CoverImage";
import VersionHistoryPanel from "../components/shared/VersionHistoryPanel";
import CommentsPanel from "../components/shared/CommentsPanel";
import Breadcrumb from "../components/shared/Breadcrumb";
import PagePresence from "../components/blocks/PagePresence";
import PageActions, { Backlinks } from "../components/shared/PageActions";
import RowProperties from "../components/database/RowProperties";
import "./workspaceCanvas.css";

const PageView = () => {
  const { id: pageId } = useParams();
  const { user } = useAuth();
  const { updatePage, pages } = usePages();
  const { recordVisit, syncPageMeta } = useSidebarOrg();
  const navigate = useNavigate();

  const [page, setPage] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showAI, setShowAI] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const titleRef = useRef(null);
  const [remoteRevision, setRemoteRevision] = useState(null);
  const [annotation, setAnnotation] = useState(null);
  const [selectedText,setSelectedText] = useState(null);
  const bodyRef = useRef(null);
  useEffect(()=>setRemoteRevision(null),[pageId]);
  useEffect(() => {
    const watch = () => {
      const selection=window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) {setSelectedText(null);return;}
      const start=selection.anchorNode?.parentElement;
      const end=selection.focusNode?.parentElement;
      const block=start?.closest("[data-comment-block]");
      const text=selection.toString().trim().slice(0,1000);
      setSelectedText(block && bodyRef.current?.contains(block) && block.contains(end) && text ?
        {blockId:block.dataset.commentBlock,text} : null);
    };
    document.addEventListener("selectionchange",watch);
    return ()=>document.removeEventListener("selectionchange",watch);
  },[pageId]);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.get(`/pages/${pageId}`),
      api.get(`/pages/${pageId}/blocks`),
    ])
      .then(([pageRes, blocksRes]) => {
        setPage(pageRes.data.data);
        setBlocks(blocksRes.data.data || []);
        recordVisit(pageId, pageRes.data.data);
      })
      .catch(() => navigate("/home"))
      .finally(() => setLoading(false));
  }, [pageId]);

  const handleTitleBlur = async () => {
    const newTitle = titleRef.current?.innerText?.trim() || "Untitled";
    if (newTitle !== page?.title) {
      try {
        const res = await api.patch(`/pages/${pageId}`, { title: newTitle });
        setPage(res.data.data);
        updatePage(pageId, { title: newTitle });
        syncPageMeta(pageId, { title: newTitle });
      } catch (e) {
        console.error(e);
      }
    }
  };

  const handleIconUpdate = async (icon) => {
    try {
      const res = await api.patch(`/pages/${pageId}`, { icon });
      setPage(res.data.data);
      updatePage(pageId, { icon });
      syncPageMeta(pageId, { icon });
    } catch (e) {
      console.error(e);
    }
    setShowEmojiPicker(false);
  };

  const handleCoverUpdate = async (cover_url) => {
    try {
      const res = await api.patch(`/pages/${pageId}`, { cover_url });
      setPage(res.data.data);
    } catch (e) {
      console.error(e);
    }
  };

  const handleWidthToggle = async () => {
    const next = !page?.full_width;
    try {
      const res = await api.patch(`/pages/${pageId}`, { full_width: next });
      setPage(res.data.data);
    } catch (e) {
      console.error(e);
    }
  };

  const canEdit = !!page?.access?.canEdit;

  if (loading)
    return (
      <div className="flex h-screen workspace-canvas">
        <Sidebar />
        <div className="ml-64 flex-1 flex items-center justify-center">
          <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );

  return (
    <div className="flex h-dvh workspace-canvas">
      <Sidebar />
      <div className="ml-64 min-w-0 flex-1 overflow-y-auto">
        {/* Top bar */}
        <div className="workspace-page-bar sticky z-10 flex flex-wrap items-center justify-between gap-2">
          {/* Breadcrumb */}
          <Breadcrumb pages={pages} currentPage={page} />

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={handleWidthToggle}
              disabled={!canEdit}
              title={
                page?.full_width
                  ? "Switch to centered width"
                  : "Switch to full width"
              }
              className="flex items-center gap-1 px-2 py-1 text-xs rounded text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              {page?.full_width ? (
                <AlignCenter size={12} />
              ) : (
                <StretchHorizontal size={12} />
              )}
              {page?.full_width ? "Centered" : "Full width"}
            </button>
            <button
              onClick={() => setShowHistory(true)}
              className="flex items-center gap-1 px-2 py-1 text-xs rounded text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              <History size={12} /> History
            </button>
            <button
              onClick={() => setShowComments(true)}
              className="flex items-center gap-1 px-2 py-1 text-xs rounded text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              <MessageSquare size={12} /> Comments
            </button>
            <button
              onClick={() => setShowAI(true)}
              className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-purple-50 text-purple-600 hover:bg-purple-100 dark:bg-purple-900/30 dark:text-purple-300 transition-colors"
            >
              <Sparkles size={12} /> AI
            </button>
            <PageActions page={page} setPage={setPage} />
            <button
              onClick={() => setShowShare(true)}
              className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 transition-colors"
            >
              <Share2 size={12} /> Share
            </button>
          </div>
        </div>

        {/* Cover image */}
        <CoverImage
          pageId={pageId}
          className="workspace-cover"
          position={page?.cover_position}
          onPosition={(value) =>
            api
              .patch(`/pages/${pageId}`, { cover_position: value })
              .then((r) => setPage(r.data.data))
          }
          coverUrl={page?.cover_url}
          canEdit={canEdit}
          onUpdate={handleCoverUpdate}
        />

        {!!page?.locked && (
          <p className="mx-8 mt-4 text-sm text-gray-500">
            This page is locked. Use Page actions to unlock it.
          </p>
        )}
        {page?.archived_at && (
          <p className="mx-8 mt-4 text-sm text-amber-700">Archived page</p>
        )}
        {/* Page content */}
        <div
          className={`workspace-sheet ${page?.full_width ? "workspace-sheet-wide" : ""} ${page?.cover_url ? "workspace-sheet-covered" : ""} ${page?.small_text ? "text-sm" : ""}`}
          style={{
            fontFamily:
              page?.font === "serif"
                ? "Georgia,serif"
                : page?.font === "mono"
                  ? "monospace"
                  : undefined,
          }}
        >
          {/* Icon */}
          <div className="workspace-page-icon relative inline-block">
            <button
              onClick={() => canEdit && setShowEmojiPicker((v) => !v)}
              className={`text-5xl leading-none ${canEdit ? "hover:opacity-70 cursor-pointer transition-opacity" : ""}`}
              aria-label={canEdit ? "Change page icon" : "Page icon"}
              title={canEdit ? "Click to change icon" : ""}
            >
              {page?.icon || "📄"}
            </button>
            {showEmojiPicker && canEdit && (
              <div className="absolute top-14 left-0 z-50">
                <EmojiPicker
                  current={page?.icon}
                  onSelect={handleIconUpdate}
                  onClose={() => setShowEmojiPicker(false)}
                />
              </div>
            )}
          </div>

          {/* Title */}
          <div
            ref={titleRef}
            contentEditable={canEdit}
            suppressContentEditableWarning
            onBlur={handleTitleBlur}
            role="heading"
            aria-level={1}
            className="workspace-page-title outline-none empty:before:content-['Untitled']"
            style={{ minHeight: "2.5rem" }}
          >
            {page?.title}
          </div>

          <Backlinks pageId={pageId} />
          <RowProperties
            key={pageId + "-properties"}
            pageId={pageId}
            canEdit={canEdit}
            onChange={() =>
              api.get(`/pages/${pageId}`).then((r) => setPage(r.data.data))
            }
          />
          {/* Blocks */}
          {selectedText && page?.access?.canComment && <button
            className="text-sm underline mt-2"
            onPointerDown={(event)=>event.preventDefault()}
            onClick={()=>{setAnnotation(selectedText);setShowComments(true)}}
          >Comment on selection</button>}
          <PagePresence pageId={pageId} root={bodyRef} onRemoteChange={setRemoteRevision} />
          <div ref={bodyRef}>
          <BlockEditor
            key={`${pageId}:${editorEpoch}`}
            remoteRevision={remoteRevision}
            blocks={blocks}
            setBlocks={setBlocks}
            pageId={pageId}
            canEdit={canEdit}
          />
          </div>
        </div>
      </div>

      {showAI && (
        <AIPanel
          pageId={pageId}
          blocks={blocks}
          onClose={() => setShowAI(false)}
        />
      )}
      {showShare && (
        <ShareModal
          pageId={pageId}
          page={page}
          setPage={setPage}
          onClose={() => setShowShare(false)}
        />
      )}
      {showComments && (
        <CommentsPanel pageId={pageId} annotation={annotation} onClearAnnotation={()=>setAnnotation(null)} onClose={() => {setShowComments(false);setAnnotation(null)}} />
      )}
      {showHistory && (
        <VersionHistoryPanel
          pageId={pageId}
          currentBlocks={blocks}
          onRestore={(restored) => {
            api.get(`/pages/${pageId}`).then((r) => setPage(r.data.data));
            setBlocks(restored.blocks);
            setEditorEpoch((value) => value + 1);
          }}
          onClose={() => setShowHistory(false)}
        />
      )}
    </div>
  );
};

export default PageView;
