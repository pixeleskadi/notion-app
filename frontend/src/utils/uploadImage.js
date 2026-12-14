const uploadImage = async (file, pageId) => {
  const token = localStorage.getItem("notion_token");
  const formData = new FormData();
  formData.append("file", file);
  if (pageId) formData.append("pageId", pageId);

  const res = await fetch("/api/upload/image", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Upload failed");
  return data.data.url;
};

export default uploadImage;
