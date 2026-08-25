import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, repositoryRoot, "");
  const backendUrl = environment.WEB_TYPESCRIPT_BACKEND_URL ?? "http://localhost:3000";
  const port = Number(environment.WEB_DEV_SERVER_PORT ?? "5173");

  return {
    root: "src",
    envDir: repositoryRoot,
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port,
      proxy: {
        "^/api(?:/|$)": {
          target: backendUrl,
          changeOrigin: true
        }
      }
    },
    build: {
      outDir: "../dist",
      emptyOutDir: true
    }
  };
});
