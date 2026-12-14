import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

function apiPrefix(value = "") {
  const prefix = value.trim();
  if (!prefix) return "";

  const url = URL.parse(prefix);
  if (
    !url || !/^https?:\/\/[^/]/i.test(prefix) ||
    url.username || url.password || /[\\\s?#]/.test(prefix)
  ) {
    throw new Error(
      "VITE_API_URL must be empty or an absolute HTTP(S) URL without credentials, query or fragment.",
    );
  }
  return prefix.replace(/\/+$/, "");
}

export default defineConfig(({ mode }) => {
  const { VITE_API_URL } = loadEnv(mode, import.meta.dirname, "VITE_API_URL");
  return {
    plugins: [react()],
    define: { "import.meta.env.VITE_API_URL": JSON.stringify(apiPrefix(VITE_API_URL)) },
    server: {
      proxy: {
        "/api": "http://127.0.0.1:3000",
        "/health": "http://127.0.0.1:3000",
      },
    },
  };
});
