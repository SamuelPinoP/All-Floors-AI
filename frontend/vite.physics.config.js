// The physics library as a script of its own, for games in which something can fall. A page opened from the disk
// can't load parts of a script later, so it is a plain script that leaves the library in `window.AllFloorsPhysics`.
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const LIBRARY = "@dimforge/rapier3d-deterministic-compat";
const read = (path) => readFileSync(new URL(`node_modules/${LIBRARY}/${path}`, import.meta.url), "utf8");

function licence() {
  return {
    name: "licence",
    generateBundle() {
      const { version, license } = JSON.parse(read("package.json"));
      this.emitFile({ type: "asset", fileName: "PHYSICS LICENSE.txt", source: `physics.js holds ${LIBRARY} ${version} (${license}), unchanged.\nIts source is at https://github.com/dimforge/rapier\n\n${read("LICENSE").trim()}\n` });
    },
  };
}

export default defineConfig({
  plugins: [licence()],
  publicDir: false,
  build: {
    outDir: "dist/game",
    emptyOutDir: false,
    chunkSizeWarningLimit: 3000,
    lib: { entry: "src/game/physicsLibrary.ts", formats: ["iife"], name: "AllFloorsPhysics", fileName: () => "physics.js" },
  },
});
