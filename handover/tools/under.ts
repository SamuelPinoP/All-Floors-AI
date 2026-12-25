import { readFileSync, readdirSync } from "node:fs";
import { shapeGround, gridHeight } from "/work/b156/frontend/src/viewport/ground/shape";
const dir = "/work/render/previews/";
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
  let p: any; try { p = JSON.parse(readFileSync(dir + f, "utf8")); } catch { continue; }
  p = p.preview ?? p; if (!p.terrain?.heights || !p.objects) continue;
  const s: any = shapeGround(p), n = s.side ?? s.n, size = p.terrain.size ?? p.terrain.size_m; const rows: any[] = [];
  for (const o of p.objects) {
    if (!/building|house|tower|shop|barn|church|cottage|cabin|block/i.test(o.kind + " " + (o.recipe?.name ?? o.recipe ?? "") + " " + o.name)) continue;
    const [w, , d] = o.dimensions ?? o.size ?? [0, 0, 0]; if (!w || w > 200) continue;
    const a = ((o.rotation_y ?? 0)), c = Math.cos(a), t = Math.sin(a); let hi = -1e9, lo = 1e9;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const u = (i / 8 - .5) * w, v = (j / 8 - .5) * d; const y = gridHeight(s.heights, n, size, o.position[0] + u * c + v * t, o.position[2] - u * t + v * c); hi = Math.max(hi, y); lo = Math.min(lo, y); }
    rows.push({ name: o.label, kind: o.kind, buried: +(hi - o.position[1]).toFixed(2), floats: +(o.position[1] - lo).toFixed(2) });
  }
  if (!rows.length) continue; rows.sort((x, y) => y.buried - x.buried);
  console.log(f, rows.length, "buried>0.15:", rows.filter((r) => r.buried > .15).length, "hang>0.5:", rows.filter((r) => r.floats > .5).length, JSON.stringify(rows.slice(0, 1)));
}
