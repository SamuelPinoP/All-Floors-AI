/**
 * Packs a costume like the outfits: every point hangs on three of the body's, so any body can wear it.
 * node scripts/people/costumes/pack.mjs <folder with <id>.body.json and <id>.wear.json> <target folder> <id…>
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeParts } from "../packs.mjs";

const tools = createRequire(join(process.cwd(), "tools.js"));
const { MeshoptSimplifier } = await import(pathToFileURL(tools.resolve("meshoptimizer")).href);
await MeshoptSimplifier.ready;
const [source, target, ...ids] = process.argv.slice(2);
const read = (text, Type) => { const bytes = Uint8Array.from(Buffer.from(text, "base64")); return new Type(bytes.buffer); };
const UNIT = 4096, TONE = 160, DUST = [0.23, 0.18, 0.125];
const linear = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const round16 = (value) => Math.max(-32768, Math.min(32767, Math.round(value)));

for (const id of ids) {
  const body = JSON.parse(readFileSync(join(source, `${id}.body.json`), "utf8")), wear = JSON.parse(readFileSync(join(source, `${id}.wear.json`), "utf8"));
  const skin = read(body.p, Float32Array), { size, ground } = body, count = wear.parts.reduce((sum, { p }) => sum + Buffer.from(p, "base64").length / 12, 0);
  const refs = new Uint16Array(count * 3), weights = new Int16Array(count * 3), offsets = new Int16Array(count * 3), uv = new Int16Array(count * 2), tone = new Uint8Array(count * 3), layers = [], levels = { near: [], middle: [], far: [] };
  let at = 0;
  for (const part of wear.parts) {
    const p = read(part.p, Float32Array), near = read(part.near, Uint32Array), w = read(part.w, Float32Array), t = read(part.t, Uint32Array), flat = read(part.uv, Float32Array), sky = read(part.sky, Float32Array), rub = read(part.wear, Float32Array), n = p.length / 3, own = linear(part.material.color);
    for (let v = 0; v < n; v++) {
      const best = [0, 1, 2, 3].sort((a, b) => w[v * 4 + b] - w[v * 4 + a]).slice(0, 3), all = best.reduce((sum, k) => sum + w[v * 4 + k], 0), whole = best.map((k) => Math.round(w[v * 4 + k] / all * UNIT));
      whole[0] += UNIT - whole[0] - whole[1] - whole[2];
      best.forEach((k, i) => { refs[(at + v) * 3 + i] = near[v * 4 + k]; weights[(at + v) * 3 + i] = whole[i]; });
      for (let k = 0; k < 3; k++) {
        const lift = k === 1 ? ground : 0, hangs = best.reduce((sum, b, i) => sum + (skin[near[v * 4 + b] * 3 + k] / size + lift) * whole[i] / UNIT, 0);
        offsets[(at + v) * 3 + k] = round16((p[v * 3 + k] / size + lift - hangs) * UNIT);
      }
      const y = p[v * 3 + 1], a = (0.16 + 0.84 * Math.min(1, sky[v] * 1.15) ** 1.3) * (1 + 0.55 * rub[v]), dirt = body.design.toon ? 0 : 0.45 * Math.max(0, 1 - y / 0.55) ** 1.6 * (0.6 + 0.4 * Math.sin(p[v * 3] * 31 + p[v * 3 + 2] * 27));
      for (let k = 0; k < 3; k++) tone[(at + v) * 3 + k] = Math.min(255, Math.round((a * (1 - dirt) + dirt * a * DUST[k] / Math.max(0.03, own[k])) * TONE));
      uv[(at + v) * 2] = round16(flat[v * 2] * UNIT); uv[(at + v) * 2 + 1] = round16(flat[v * 2 + 1] * UNIT);
    }
    const layer = { ...part.material };
    for (const [level, ratio, error] of [["near", 1, 0], ["middle", 0.3, 0.02], ["far", 0.05, 0.2]]) {
      const kept = ratio === 1 ? t : MeshoptSimplifier.simplify(t, p, 3, Math.max(3, Math.floor(t.length * ratio / 3) * 3), error)[0];
      layer[level] = [levels[level].length, kept.length];
      for (const v of kept) levels[level].push(at + v);
    }
    layers.push(layer); at += n;
  }
  const Index = count > 65535 ? Uint32Array : Uint16Array, bytes = writeParts(join(target, `costume-${id}.bin`), { body: skin.length / 3, layers, hides: { shoes: wear.hide.includes("shoes"), below: wear.cut / size + ground, sleeves: wear.sleeves } },
    { refs, weights, offsets, uv, tone, near: Index.from(levels.near), middle: Index.from(levels.middle), far: Index.from(levels.far) });
  console.log(id, `${count} points, ${Object.values(levels).map((l) => l.length / 3).join(" / ")} triangles, ${Math.round(bytes / 1024)} KB`);
}
