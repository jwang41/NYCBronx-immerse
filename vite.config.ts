import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  // "/" locally and on Lovable; "/heritage-immerse/" when built for GitHub Pages (set in the workflow).
  base: process.env.BASE_PATH || "/",
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  server: {
    port: 8080,
    // Local dev: forward /api to the guide server (server/) running on :8081.
    proxy: { "/api": "http://localhost:8081" },
  },
});
