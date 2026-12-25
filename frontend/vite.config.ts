/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // design.test.ts reads the real stylesheets.
  test: { css: true },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: false },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        // three.js in its own chunk: it changes less often than the viewport, so browsers keep it cached.
        manualChunks: { three: ["three"] },
      },
    },
  },
});
