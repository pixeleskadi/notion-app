import React, { createContext, useContext, useState, useEffect } from "react";
import api from "../utils/api";

const PageContext = createContext();

export const usePages = () => {
  const ctx = useContext(PageContext);
  if (!ctx) throw new Error("usePages must be used within PageProvider");
  return ctx;
};

export const PageProvider = ({ children }) => {
  const [pages, setPages] = useState([]);

  const fetchPages = async () => {
    try {
      const res = await api.get("/pages");
      setPages(res.data.data || []);
    } catch (e) {
      console.error("fetchPages error", e);
    }
  };

  useEffect(() => {
    fetchPages();
    const refresh = () => fetchPages();
    window.addEventListener("workspace:changed", refresh);
    return () => window.removeEventListener("workspace:changed", refresh);
  }, []);

  const createPage = async (parentId, type, options = {}) => {
    const res = await api.post("/pages", {
      title: "Untitled",
      type,
      parent_id: parentId || null,
      ...options,
    });
    const page = res.data.data;
    setPages((prev) => [...prev, page]);
    return page;
  };

  const updatePage = (id, updates) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updates } : p)),
    );
  };

  const deletePage = async (id) => {
    await api.delete(`/pages/${id}`);
    await fetchPages();
  };

  return (
    <PageContext.Provider
      value={{ pages, createPage, updatePage, deletePage, refetch: fetchPages }}
    >
      {children}
    </PageContext.Provider>
  );
};
