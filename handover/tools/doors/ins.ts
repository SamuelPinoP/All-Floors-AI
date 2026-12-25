import fs from "node:fs";
import { insideOf } from "/work/all-floors-ai/frontend/src/viewport/buildings/rooms";
import { planOf } from "/work/all-floors-ai/frontend/src/viewport/buildings/plan";
import { raise } from "/work/all-floors-ai/frontend/src/viewport/buildings/buildings";
import { Shape } from "/work/all-floors-ai/frontend/src/viewport/buildings/shape";
const files = process.argv.slice(2); let total = 0, none = 0; const why: Record<string, number> = {}; const kinds: Record<string, number> = {};
let time = 0, plan_t = 0, shell = 0, tris = { base: 0, inside: 0, stuff: 0 };
for (const f of files) { const p = JSON.parse(fs.readFileSync(f, "utf8")); for (const o of p.objects) if (o.kind === "building") {
  total++; const plan = planOf(o), i = insideOf(o); if (!i) { none++; const k = `${plan.look} door=${plan.door} ${o.size.map((v: number) => v.toFixed(1)).join("x")} f${plan.floors}`; why[k] = (why[k] ?? 0) + 1; }
  else { if (files.length < 3) console.log(o.id, plan.look, i.rooms.map((r) => `${r.use}${r.name ? ":" + r.name : ""} ${(r.x1 - r.x0).toFixed(1)}x${(r.z1 - r.z0).toFixed(1)} [${r.pieces.map((q) => q.kind).join(",")}]`).join(" | ")); for (const r of i.rooms) kinds[r.use] = (kinds[r.use] ?? 0) + 1; }
  let t = performance.now(), s = new Shape(); insideOf({ ...o }); plan_t += performance.now() - t; t = performance.now(); raise(s, o, 2, false, undefined, false, undefined, false); shell += performance.now() - t; t = performance.now(); s = new Shape(); raise(s, o, 2); time += performance.now() - t; const c = s.counts; tris.base += c.walls; tris.inside += c.inside; tris.stuff += c.stuff;
} }
console.log({ total, none, why, kinds, ms: time / total, plan: plan_t / total, shell: shell / total, tris: Object.fromEntries(Object.entries(tris).map(([k, v]) => [k, Math.round(v / total)])) });
