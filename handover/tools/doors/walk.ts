import fs from "node:fs";
import * as THREE from "three";
import { insideOf } from "@v/buildings/rooms";
import { planOf } from "@v/buildings/plan";
import { onSolidGround } from "@v/ground/pads";
import { PlayStage } from "@v/playStage";
import { lanesOf, RoadHeights } from "@v/streets/roads";
import { advance, standing } from "@v/walker";
import { hitsRock } from "@v/scenery/rockPlaces";
import { hitsClutter } from "@v/streets/clutter";
import { canWalk, groundHeight, hitsObject, landAt } from "@v/playWorld";
const [part, parts, ...files] = process.argv.slice(2); const res = { doors: 0, in: 0, out: 0, start: 0 }; const bad: string[] = []; let worst = 0;
files.filter((_, i) => i % +parts === +part).forEach((f) => { const world = onSolidGround(JSON.parse(fs.readFileSync(f, "utf8")));
  const roads = new RoadHeights(lanesOf(world.roads ?? [], world.terrain));
  for (const b of world.objects) { const inside = insideOf(b); if (!inside) continue;
    const near = { ...world, objects: world.objects.filter((o) => Math.hypot(o.position[0] - b.position[0], o.position[2] - b.position[2]) < 30 + Math.max(...o.size)) };
    const stage = new PlayStage(near, { say() {}, items() {}, win() {}, sendPlayer() {}, trouble(t) { bad.push(t); } }, { at: (x, z) => roads.at(x, z), shape: => null }, => false, => ({ meshes: [], glows: [] }), => new THREE.Texture(), { draw: => [], hide() {} });
    const cos = Math.cos(b.rotation_y), sin = Math.sin(b.rotation_y), at = (x: number, z: number) => ({ x: b.position[0] + cos * x + sin * z, z: b.position[2] - sin * x + cos * z });
    for (const door of inside.doors) { res.doors++; const name = `${f.split("/").pop()} ${b.id} ${planOf(b).look} ${door.kind}`;
      let start = null; for (const [ahead, side] of [[3.2, 0], [2.4, 0], [3.2, 1.8], [3.2, -1.8], [2, 1.6], [2, -1.6], [1.5, 0]]) { const p = at(door.x + side, door.z + ahead); if (canWalk(p, stage.world, undefined, landAt(stage.world, p.x, p.z))) { start = p; break; } }
      if (!start) { res.start++; bad.push(`${name}: something stands in front`); continue; }
      let walk = standing(start.x, start.z); const go = (to: { x: number; z: number }, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 30) { const dx = to.x - walk.x, dz = to.z - walk.z, d = Math.hypot(dx, dz); if (d < 0.25) return true; const feet = (walk.floor ?? landAt(stage.world, walk.x, walk.z)) + walk.jump.height, wish = { x: dx / d * 3, z: dz / d * 3 }; walk = stage.update(1 / 30, walk, feet, wish); walk = advance(walk, wish.x, wish.z, false, 1 / 30, stage.world); } return false; };
      const blame = => { const h = hereAt(); const ahead = [0.2, 0.4].map((k) => { const q = at(door.x + (h.x - door.x) * 0.8, h.z - k); const hit = near.objects.filter((o) => hitsObject(q, o, undefined, walk.floor)); return hit.map((o) => `${o.kind}:${o.prop_kind ?? ""}:${o.id}`).join(",") || (hitsRock(q, near) ? "rock" : hitsClutter(q, near) ? "clutter" : `ground ${(groundHeight(world.terrain, q.x, q.z) - (walk.floor ?? 0)).toFixed(2)}`); }); return ahead.join(" / "); };
      const hereAt = => { const dx = walk.x - b.position[0], dz = walk.z - b.position[2]; return { x: cos * dx - sin * dz, z: sin * dx + cos * dz }; };
      const here = => { const dx = walk.x - b.position[0], dz = walk.z - b.position[2]; return { x: cos * dx - sin * dz, z: sin * dx + cos * dz }; };
      let okIn = false; for (const side of [0, 1.7, -1.7, 3, -3]) { const p = at(door.x + side, door.z + (side ? 2 : 3.2)); if (side && !canWalk(p, stage.world, undefined, landAt(stage.world, p.x, p.z))) continue; walk = standing(p.x, p.z); go(at(door.x, door.z + 1.2), 4); go(at(door.x, door.z + 0.9), 2); okIn = go(at(door.x, door.z - 1.3), 6); if (okIn) { if (side) { res.start++; if (process.env.SIDE) bad.push(`${name}: from the side ${side}`); } break; } }
      if (okIn) { res.in++; worst = Math.max(worst, Math.abs((walk.floor ?? 0) - b.position[1] - inside.floor)); } else { const h = here(); bad.push(`${name}: stuck at ${(h.x - door.x).toFixed(2)},${(h.z - door.z).toFixed(2)} floor ${(walk.floor! - b.position[1]).toFixed(2)} ${blame()}`); continue; }
      go(at(door.x, door.z - 0.7), 2); if (go(at(door.x, door.z + 1.6), 6)) res.out++; else { const h = here(); bad.push(`${name}: can't leave ${(h.x - door.x).toFixed(2)},${(h.z - door.z).toFixed(2)} ${near.objects.filter((o) => o !== b && hitsObject(at(h.x, h.z + 0.3), o, undefined, walk.floor)).map((o) => o.prop_kind ?? o.kind)} rock ${hitsRock(at(h.x, h.z + 0.3), near)} clutter ${hitsClutter(at(h.x, h.z + 0.3), near)}`); }
    } stage.dispose(); } });
console.log(JSON.stringify(res), "floor off", worst.toFixed(3)); console.log(bad.slice(0, 25).join("\n"), bad.length);
