import React, { useState, useRef } from "react";
import { Image, X, RefreshCw, Upload } from "lucide-react";
import uploadImage from "../../utils/uploadImage";

const COVER_PRESETS = [
  "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1200&q=80",
  "https://images.unsplash.com/photo-1501854140801-50d01698950b?w=1200&q=80",
  "https://images.unsplash.com/photo-1518020382113-a7e8fc38eac9?w=1200&q=80",
  "https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1200&q=80",
  "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=1200&q=80",
  "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?w=1200&q=80",
];

const CoverImage = ({
  coverUrl,
  canEdit,
  onUpdate,
  pageId,
  position = 50,
  onPosition,
  className = "",
}) => {
  const [showPicker, setShowPicker] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState("presets");
  const fileRef = useRef(null);

  const handleFile = async (file) => {
    if (!file || !file.type.startsWith("image/")) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, pageId);
      onUpdate(url);
      setShowPicker(false);
    } catch (e) {
      alert("Upload failed: " + e.message);
    } finally {
      setUploading(false);
    }
  };

  if (!coverUrl && !canEdit) return null;

  return (
    <div className={`relative w-full group/cover ${className}`}>
      {coverUrl ? (
        <>
          <div className="workspace-cover-image w-full h-44 overflow-hidden">
            <img
              style={{ objectPosition: `center ${position}%` }}
              src={coverUrl}
              alt="cover"
              className="w-full h-full object-cover"
            />
          </div>
          {canEdit && onPosition && (
            <label className="workspace-cover-position px-4 text-xs text-gray-500">
              Cover position
              <input
                aria-label="Cover position"
                type="range"
                min="0"
                max="100"
                defaultValue={position}
                onPointerUp={(e) => onPosition(Number(e.target.value))}
                onKeyUp={(e) => onPosition(Number(e.target.value))}
              />
            </label>
          )}
          {canEdit && (
            <div className="absolute top-3 right-4 opacity-0 group-hover/cover:opacity-100 group-focus-within/cover:opacity-100 transition-opacity flex gap-2">
              <button
                onClick={() => setShowPicker(true)}
                className="flex items-center gap-1 px-2 py-1 text-xs bg-black/40 hover:bg-black/60 text-white rounded"
              >
                <RefreshCw size={11} /> Change cover
              </button>
              <button
                onClick={() => onUpdate("")}
                className="flex items-center gap-1 px-2 py-1 text-xs bg-black/40 hover:bg-black/60 text-white rounded"
              >
                <X size={11} /> Remove
              </button>
            </div>
          )}
        </>
      ) : canEdit ? (
        <button
          onClick={() => setShowPicker(true)}
          className="w-full py-2 flex items-center justify-center gap-2 text-xs text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:hover:bg-gray-900 transition-colors border-b border-gray-100 dark:border-gray-800"
        >
          <Image size={13} /> Add cover
        </button>
      ) : null}

      {/* Picker modal */}
      {showPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm"
          onClick={() => setShowPicker(false)}
        >
          <div
            className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-md mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-800">
              <span className="font-medium text-sm text-gray-800 dark:text-gray-200">
                Cover image
              </span>
              <button onClick={() => setShowPicker(false)}>
                <X size={15} className="text-gray-400" />
              </button>
            </div>

            {/* Mode tabs */}
            <div className="flex border-b border-gray-100 dark:border-gray-800">
              {["presets", "upload", "url"].map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`flex-1 py-2 text-xs font-medium capitalize transition-colors
                    ${mode === m ? "border-b-2 border-blue-500 text-blue-600" : "text-gray-500 hover:text-gray-700"}`}
                >
                  {m === "presets"
                    ? "🖼 Presets"
                    : m === "upload"
                      ? "⬆ Upload"
                      : "🔗 URL"}
                </button>
              ))}
            </div>

            <div className="p-4">
              {mode === "presets" && (
                <div className="grid grid-cols-3 gap-2">
                  {COVER_PRESETS.map((url, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        onUpdate(url);
                        setShowPicker(false);
                      }}
                      className={`h-16 rounded overflow-hidden border-2 transition-colors
                        ${coverUrl === url ? "border-blue-400" : "border-transparent hover:border-gray-300"}`}
                    >
                      <img
                        src={url}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {mode === "upload" && (
                <div
                  onClick={() => fileRef.current?.click()}
                  className="border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-lg p-8 text-center cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFile(e.target.files[0])}
                  />
                  {uploading ? (
                    <div className="flex flex-col items-center gap-2 text-blue-500">
                      <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                      <span className="text-sm">Uploading...</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-gray-400">
                      <Upload size={20} />
                      <p className="text-sm font-medium text-gray-600 dark:text-gray-300">
                        Click to upload
                      </p>
                      <p className="text-xs">PNG, JPG, WebP up to 20MB</p>
                    </div>
                  )}
                </div>
              )}

              {mode === "url" && (
                <div className="flex gap-2">
                  <input
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 text-sm border border-gray-200 dark:border-gray-700 rounded px-3 py-2 bg-transparent outline-none focus:border-blue-400 text-gray-700 dark:text-gray-300"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && customUrl.trim()) {
                        onUpdate(customUrl.trim());
                        setShowPicker(false);
                      }
                    }}
                  />
                  <button
                    onClick={() => {
                      if (customUrl.trim()) {
                        onUpdate(customUrl.trim());
                        setShowPicker(false);
                      }
                    }}
                    className="px-3 py-2 text-sm bg-blue-500 text-white rounded hover:bg-blue-600"
                  >
                    Set
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CoverImage;
