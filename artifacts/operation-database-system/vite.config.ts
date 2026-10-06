import path from "path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
const rawPort = process.env.PORT || "5000";
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}
const basePath = process.env.BASE_PATH || "/";
// Replit-only dev helpers are loaded lazily and only for `vite dev`, so a
// production build (CI, Docker) never depends on them being installed.
const isServe = process.argv.some((a) => a === "dev" || a === "serve") || !process.argv.some((a) => a === "build" || a === "preview");
const runtimeErrorOverlay = isServe
  ? await import("@replit/vite-plugin-runtime-error-modal").then((m) => m.default()).catch(() => null)
  : null;

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    ...(runtimeErrorOverlay ? [runtimeErrorOverlay] : []),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({ root: path.resolve(import.meta.dirname, "..") }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@workspace/api-client-react": path.resolve(
        import.meta.dirname,
        "src/lib/api-client-react.ts",
      ),
      "@assets": path.resolve(
        import.meta.dirname,
        "..",
        "..",
        "attached_assets",
      ),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/api": {
        target: process.env.API_SERVER_URL || "http://127.0.0.1:8080",
        changeOrigin: true,
        secure: false,
      },
    },
    fs: { strict: true },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/api": {
        target: process.env.API_SERVER_URL || "http://127.0.0.1:8080",
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
