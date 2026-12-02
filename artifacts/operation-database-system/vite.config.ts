import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const useLocalClerk = !(
  process.env.USE_EXTERNAL_CLERK === "true" &&
  process.env.VITE_CLERK_PUBLISHABLE_KEY?.trim().startsWith("pk_") &&
  process.env.CLERK_SECRET_KEY?.trim().startsWith("sk_")
);

export default defineConfig({
  root: __dirname,
  plugins: [react(), tailwindcss({ optimize: false })],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@workspace/api-client-react": path.resolve(__dirname, "src/lib/api-client-react.ts"),
      "@assets": path.resolve(__dirname, "..", "..", "attached_assets"),
      ...(useLocalClerk
        ? {
            "@clerk/react/internal": path.resolve(__dirname, "src/lib/clerk-shim.tsx"),
            "@clerk/react": path.resolve(__dirname, "src/lib/clerk-shim.tsx"),
            "@clerk/themes": path.resolve(__dirname, "src/lib/clerk-shim.tsx"),
          }
        : {}),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
    ],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "lucide-react",
      "wouter",
      "sonner",
      "recharts",
      "react-resizable-panels",
      "cmdk",
      "pdf-lib",
      "qr",
    ],
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
  },
});
