// Builds the player that goes into every exported game: one script, one stylesheet and the page around them.
// `npm run build` runs it after the studio's own build. The backend adds a world to it (game_export.py).
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const here = (path) => new URL(path, import.meta.url);

/** A page opened from the disk may not start a worker from a file beside it, so workers go inside the script. */
function workersInside() {
  const WORKER = /new Worker\(\s*new URL\(\s*"([^"]+)",\s*import\.meta\.url\s*\),\s*\{\s*type:\s*"module"\s*\}\s*\)/g;
  return {
    name: "workers-inside", enforce: "pre",
    transform(code, id) {
      if (!/\.tsx?$/.test(id) || !code.includes("new Worker(")) return;
      const imports = [];
      const inside = code.replace(WORKER, (_, path) => {
        imports.push(`import InsideWorker${imports.length} from "${path}?worker&inline";`);
        return `new InsideWorker${imports.length - 1}()`;
      });
      if (inside.includes("new Worker(")) this.error(`${id} starts a worker that can't go inside a game`);
      return { code: `${imports.join("\n")}\n${inside}`, map: null };
    },
  };
}

/** The page, and the licences of the libraries inside the script, which have to travel with it. */
function pageAndLicences() {
  return {
    name: "page-and-licences",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "page.html", source: readFileSync(here("src/game/page.html"), "utf8") });
      const libraries = [...new Set([...this.getModuleIds()].flatMap((id) => /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1] ?? []))].sort();
      const texts = libraries.map((name) => {
        const { version, license } = JSON.parse(readFileSync(here(`node_modules/${name}/package.json`), "utf8"));
        return `${name} ${version} (${license})\n\n${readFileSync(here(`node_modules/${name}/LICENSE`), "utf8").trim()}\n`;
      });
      this.emitFile({ type: "asset", fileName: "LICENSES.txt", source:
        `This game's player holds All Floors AI and these libraries.\n\n${[
          `All Floors AI (MIT)\n\n${readFileSync(here("../LICENSE"), "utf8").trim()}\n`, ...texts].join(`\n${"-".repeat(72)}\n\n`)}` });
    },
  };
}

export default defineConfig({
  plugins: [workersInside(), react(), pageAndLicences()],
  base: "./",
  publicDir: false,
  worker: { format: "iife" },
  build: {
    outDir: "dist/game",
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: "src/game/main.tsx",
      output: { format: "iife", entryFileNames: "game.js", assetFileNames: "game.[ext]", inlineDynamicImports: true },
    },
  },
});
