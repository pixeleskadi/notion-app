import React, { useEffect, useState } from "react";
import api from "../../utils/api";
import { useAuth } from "../../context/AuthContext";
export default function CommentsPanel({ pageId, onClose, annotation, onClearAnnotation }) {
  const { user } = useAuth();
  const [comments, setComments] = useState([]),
    [access, setAccess] = useState({}),
    [text, setText] = useState(""),
    [reply, setReply] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [showResolved, setShowResolved] = useState(false);
  const load = async () => {
    const [c, a] = await Promise.all([
      api.get(`/pages/${pageId}/comments`),
      api.get(`/pages/${pageId}/access`),
    ]);
    setComments(c.data.data);
    setAccess(a.data.data);
  };
  useEffect(() => {
    load().catch((e) => setError(e.response?.data?.error || e.message));
  }, [pageId]);
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };
  const patch = (id, body) =>
    run(() => api.patch(`/pages/${pageId}/comments/${id}`, body));
  const render = (c, depth = 0) => (
    <article
      key={c.id}
      className="border-l pl-3 py-2"
      style={{ marginLeft: Math.min(depth, 3) * 12 }}
    >
      <p className="text-xs text-gray-500">
        {c.username} · {new Date(c.created_at).toLocaleString()}
        {c.resolved_at ? " · Resolved" : ""}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm my-2">
        {c.content}
      </p>
      {c.selected_text && <blockquote className="border-l-2 pl-2 text-sm text-gray-500 break-words">{c.selected_text}</blockquote>}
      {c.block_id && (
        <a
          className="text-xs text-blue-600"
          href={`#block-${c.block_id}`}
          onClick={onClose}
        >
          Go to block
        </a>
      )}
      <div className="flex flex-wrap gap-3 text-xs text-gray-500">
        {Object.entries(c.reactions || {})
          .filter(([, ids]) => ids.length)
          .map(([emoji, ids]) => (
            <button
              key={emoji}
              disabled={!access.canComment || busy}
              onClick={() => patch(c.id, { reaction: emoji })}
            >
              {emoji} {ids.length}
            </button>
          ))}
        {access.canComment && (
          <>
            <button disabled={busy} onClick={() => setReply(c)}>
              Reply
            </button>
            <button
              disabled={busy}
              onClick={() => patch(c.id, { resolved: !c.resolved_at })}
            >
              {c.resolved_at ? "Reopen" : "Resolve"}
            </button>
            <button
              disabled={busy}
              onClick={() => patch(c.id, { reaction: "👍" })}
            >
              👍
            </button>
            {c.user_id === user?.id && (
              <button
                disabled={busy}
                onClick={() => {
                  const value = prompt("Edit comment", c.content);
                  if (value?.trim()) patch(c.id, { content: value });
                }}
              >
                Edit
              </button>
            )}
            {(c.user_id === user?.id || access.canManage) && (
              <button
                disabled={busy}
                onClick={() =>
                  run(() => api.delete(`/pages/${pageId}/comments/${c.id}`))
                }
              >
                Delete
              </button>
            )}
          </>
        )}
      </div>
      {comments
        .filter((x) => x.parent_id === c.id)
        .map((x) => render(x, depth + 1))}
    </article>
  );
  return (
    <div
      className="fixed inset-0 z-50 bg-black/30 flex justify-end"
      onClick={onClose}
    >
      <section
        aria-label="Comments"
        className="bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 w-full max-w-lg flex flex-col p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between mb-4">
          <h2 className="font-semibold">Comments</h2>
          <button onClick={onClose}>Close</button>
        </div>
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        <label className="text-sm">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(e) => setShowResolved(e.target.checked)}
          />{" "}
          Show resolved threads
        </label>
        <div className="flex-1 overflow-auto my-4">
          {comments
            .filter((c) => !c.parent_id && (showResolved || !c.resolved_at))
            .map((c) => render(c))}
          {!comments.length && (
            <p className="text-gray-500">No comments yet.</p>
          )}
        </div>
        {access.canComment ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api.post(`/pages/${pageId}/comments`, {
                  content: text,
                  parent_id: reply?.id || null,
                  block_id: reply?.block_id || annotation?.blockId || null,
                  selected_text: !reply ? annotation?.text || null : null,
                });
                setText("");
                setReply(null);
                onClearAnnotation?.();
              });
            }}
          >
            {annotation && !reply && <div className="my-2 text-sm"><blockquote className="border-l-2 pl-2 break-words">{annotation.text}</blockquote><button type="button" className="underline" onClick={onClearAnnotation}>Remove selection</button></div>}
            {reply && (
              <p className="text-xs mb-2">
                Replying to {reply.username}{" "}
                <button type="button" onClick={() => setReply(null)}>
                  Cancel
                </button>
              </p>
            )}
            <textarea
              aria-label="Comment"
              required
              maxLength={5000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a comment"
              className="border rounded p-2 w-full bg-transparent"
            />
            <button
              disabled={busy || !text.trim()}
              className="mt-2 bg-blue-600 text-white rounded px-4 py-2"
            >
              Post comment
            </button>
          </form>
        ) : (
          <p className="text-sm text-gray-500">You have read-only access.</p>
        )}
      </section>
    </div>
  );
}
