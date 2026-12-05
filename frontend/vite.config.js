import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import offlineShell from "./offlineShell.js";

export default defineConfig({
  plugins: [react(), offlineShell()],
  server: {
    port: 3000,
    host: true,
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET || "http://127.0.0.1:3001",
        changeOrigin: false,
      },
    },
  },
});
