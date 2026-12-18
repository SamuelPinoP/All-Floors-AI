// Build every asset recipe with the browser's TypeScript builders and return
// a digest for each solid and glow mesh. scripts/check_asset_parity.py builds
// the same recipes with Python and compares the digests.
//
// Reads a JSON array of { id, object } from stdin, writes JSON to stdout.

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "frontend", "package.json"));
const esbuild = require("esbuild");

function toSrgb(value) {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

function hexColour(color, index) {
  const channels = [color.getX(index), color.getY(index), color.getZ(index)].map((channel) =>
    Math.min(255, Math.max(0, Math.round(toSrgb(channel) * 255))),
  );
  return channels.map((channel) => channel.toString(16).padStart(2, "0")).join("");
}

function digest(geometry) {
  if (!geometry) return null;
  const position = geometry.getAttribute("position");
  const color = geometry.getAttribute("color");
  const hash = createHash("sha256");
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < position.count; index++) {
    const point = [position.getX(index), position.getY(index), position.getZ(index)];
    const [x, y, z] = point.map((value, axis) => {
      const quantized = Math.round(value * 1000);
      minimum[axis] = Math.min(minimum[axis], quantized);
      maximum[axis] = Math.max(maximum[axis], quantized);
      return quantized;
    });
    hash.update(`${x},${y},${z}:${hexColour(color, index)}\n`);
  }
  return { triangles: position.count / 3, bounds: [...minimum, ...maximum], sha256: hash.digest("hex") };
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const directory = await mkdtemp(path.join(tmpdir(), "p2w-parity-"));
try {
  const outfile = path.join(directory, "assets.mjs");
  await esbuild.build({
    entryPoints: [path.join(root, "frontend", "src", "viewport", "assets.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    logLevel: "silent",
  });
  const { buildAssetGeometry } = await import(pathToFileURL(outfile).href);
  const results = {};
  for (const { id, object } of input) {
    const built = buildAssetGeometry(object);
    results[id] = { solid: digest(built.solid), glow: digest(built.glow) };
  }
  process.stdout.write(JSON.stringify({ results }));
} finally {
  await rm(directory, { recursive: true, force: true });
}
