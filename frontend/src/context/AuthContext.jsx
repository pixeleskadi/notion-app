import React, { createContext, useContext, useState, useEffect } from "react";
import api from "../utils/api";
import { clearOfflineWorkspace } from "../utils/offlineWorkspace.js";

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("notion_token");
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get("/auth/me")
      .then((res) => setUser(res.data.data))
      .catch(() => {
        localStorage.removeItem("notion_token");
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (username, password) => {
    try {
      const res = await api.post("/auth/login", { username, password });
      const { token, user } = res.data.data;
      clearOfflineWorkspace();
      localStorage.setItem("notion_token", token);
      setUser(user);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    if (!user) return;
    const base = import.meta.env.VITE_API_URL || "";
    const source = new EventSource(base + "/api/events", {
      withCredentials: true,
    });
    source.onmessage = () =>
      window.dispatchEvent(new CustomEvent("workspace:changed"));
    return () => source.close();
  }, [user?.id]);

  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } catch {}
    localStorage.removeItem("notion_token");
    clearOfflineWorkspace();
    setUser(null);
    window.location.href = "/login";
  };

  // Don't block the whole app — just pass loading down
  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {loading ? (
        <div className="min-h-screen flex items-center justify-center bg-white dark:bg-gray-950">
          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
};
