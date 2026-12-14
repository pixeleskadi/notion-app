import React, { createContext, useContext, useState, useEffect } from "react";
import api from "../utils/api";
import { forgetOfflineSession, rememberOfflineSession } from "../utils/offlineWorkspace.js";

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
    api
      .get("/auth/me", { skipUnauthorizedRedirect: true })
      .then(({ data }) => {
        rememberOfflineSession(data.data.id, data.data.sessionExpiresAt);
        setUser(data.data);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const acceptSession = ({ token, user, sessionExpiresAt }) => {
    forgetOfflineSession();
    if (token) localStorage.setItem("notion_token", token);
    else localStorage.removeItem("notion_token");
    rememberOfflineSession(user.id, sessionExpiresAt);
    setUser(user);
  };

  const login = async (identifier, password) => {
    try {
      const res = await api.post("/auth/login", { identifier, password, browserSession: true });
      acceptSession(res.data.data);
      return null;
    } catch (error) {
      if (error.response?.status === 401) return "Invalid email, username, or password.";
      return error.response?.data?.error || "Could not reach your workspace. Try again.";
    }
  };
  const register = async (email, password) => {
    try {
      const res = await api.post("/auth/register", { email, password });
      acceptSession(res.data.data);
      return null;
    } catch (error) {
      return error.response?.data?.error || "Could not reach your workspace. Try again.";
    }
  };
  const changeEmail = async (email, currentPassword) => {
    const response = await api.patch("/auth/email", { email, currentPassword });
    setUser(response.data.data);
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
    forgetOfflineSession();
    setUser(null);
    window.location.href = "/login";
  };

  // Don't block the whole app — just pass loading down
  return (
    <AuthContext.Provider value={{ user, login, register, logout, changeEmail, acceptSession, setUser, loading }}>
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
