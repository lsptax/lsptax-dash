import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backendUrl = env.VITE_BACKEND_URL || "http://localhost:3000";
  // /client is both a page route and an API prefix: page loads stay with Vite, fetches go to the API.
  const apiUnlessPageLoad = {
    target: backendUrl,
    changeOrigin: true,
    bypass: (req: { headers: { accept?: string } }) =>
      req.headers.accept?.includes("text/html") ? "/index.html" : undefined,
  };

  return {
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      proxy: {
        "/api": { target: backendUrl, changeOrigin: true },
        "/auth": { target: backendUrl, changeOrigin: true },
        "/invoice": { target: backendUrl, changeOrigin: true },
        "/action": { target: backendUrl, changeOrigin: true },
        "/csv": { target: backendUrl, changeOrigin: true },
        "/report": { target: backendUrl, changeOrigin: true },
        "/client-auth": { target: backendUrl, changeOrigin: true },
        "^/client(/|$)": apiUnlessPageLoad,
      },
    },
  };
});
