import axios from "axios";
import { captureOfflineResponse, offlineResponse, forgetOfflineSession } from "./offlineWorkspace.js";

// When VITE_API_URL is empty, use relative URL — nginx proxies /api to backend
const baseURL = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL + "/api"
  : "/api";

const api = axios.create({ baseURL, withCredentials: true });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("notion_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => {
    captureOfflineResponse(response);
    return response;
  },
  (error) => {
    const cached = offlineResponse(error);
    if (cached) return cached;
    if (error.response?.status === 401) {
      forgetOfflineSession();
      localStorage.removeItem("notion_token");
      if (!error.config?.skipUnauthorizedRedirect &&
          !["/login", "/signup"].includes(window.location.pathname) &&
          !window.location.pathname.startsWith("/public/"))
        window.location.href = "/login";
    }
    return Promise.reject(error);
  },
);

export default api;
