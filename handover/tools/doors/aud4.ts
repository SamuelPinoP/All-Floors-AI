import fs from "node:fs";
import { onSolidGround } from "@v/ground/pads";
import { groundHeight } from "@v/playWorld";
import { lanesOf, RoadHeights } from "@v/streets/roads";
import { standOn } from "@v/buildings/buildings";
const dir = process.argv[2], tally: Record<string, any> = {}, worst: any[] = [];
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  const raw = JSON.parse(fs.readFileSync(`${dir}/${file}`, "utf8")), pv = onSolidGround(raw), rh = new RoadHeights(lanesOf(pv.roads, pv.terrain));
  const top = (x: number, z: number) => Math.max(groundHeight(pv.terrain, x, z), rh.at(x, z)?.y ?? -99);
  for (const o of pv.objects) {
    if (o.kind === "building" || o.kind === "person") continue;
    const k = (o as any).prop_kind ?? o.kind, [x, y0, z] = o.position, y = standOn(o as any, (a, b) => rh.at(a, b))?.y ?? y0, [w, , d] = o.size, c = Math.cos(o.rotation_y), s = Math.sin(o.rotation_y);
    const tree = o.kind === "tree", ends = tree ? [[0, 0]] : k === "fence" ? [[-w / 2, 0], [0, 0], [w / 2, 0]] : [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]];
    const feet = (o as any).feet as number[] | undefined; const off = ends.map(([u, v]) => top(x + u * c + v * s, z - u * s + v * c) - y - (feet ? (() => { const at = (u / w + 0.5) * (feet.length - 1), i = Math.min(feet.length - 2, Math.floor(at)); return feet[i] + (feet[i + 1] - feet[i]) * (at - i); })() : 0)), hi = Math.max(...off), lo = Math.min(...off);
    const t = tally[k] ??= { n: 0, sunk: 0, floats: 0, worstSunk: 0, worstFloat: 0 };
    t.n++; if (hi > 0.25) t.sunk++; if (lo < -0.2) t.floats++; t.worstSunk = Math.max(t.worstSunk, hi); t.worstFloat = Math.min(t.worstFloat, lo);
    if (hi > 0.6 || lo < -0.6) worst.push([file, o.id, k, hi.toFixed(2), lo.toFixed(2)].join(" "));
  }
}
for (const [k, t] of Object.entries(tally)) console.log(k.padEnd(16), JSON.stringify(t, (_k, v) => typeof v === "number" ? +v.toFixed(2) : v));
if (process.argv[3]) console.log(worst.slice(0, 40).join("\n"));
