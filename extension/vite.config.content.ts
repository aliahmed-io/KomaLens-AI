import { resolve } from "node:path";
import { defineConfig } from "vite";

/**
 * Dedicated self-contained IIFE build for Chrome MV3 content_scripts
 * (Chrome executes content scripts as classic scripts, not ES modules).
 */
export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: resolve(__dirname, "src/content/contentScript.ts"),
      name: "KomaLensContent",
      formats: ["iife"],
      fileName: () => "content.js",
    },
  },
});
