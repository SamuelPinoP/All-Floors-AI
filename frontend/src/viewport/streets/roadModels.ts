import * as THREE from "three";
import type { PlainWalls } from "../buildings/models";
import { WALL_METRES, WALLS, type Wall } from "../buildings/wallSurfaces";
import { crownOf, LIFT, LOOK, roadGeometry, toOther, type Lane, type Section } from "./roads";

/** What the shader paints on each part of a road, as one surface and one colour. */
const SURFACE: Record<number, { name: string; wall: Wall; colour: [number, number, number] }> = {
  [LOOK.town]: { name: "Road", wall: "asphalt", colour: [0.088, 0.090, 0.094] },
  [LOOK.country]: { name: "Country road", wall: "asphalt", colour: [0.135, 0.130, 0.122] },
  [LOOK.kerb]: { name: "Kerb", wall: "plain", colour: [0.36, 0.355, 0.34] },
  [LOOK.walk]: { name: "Pavement", wall: "slabs", colour: [0.33, 0.32, 0.305] },
  [LOOK.shoulder]: { name: "Verge", wall: "gravel", colour: [0.25, 0.21, 0.155] },
};

/** Painted lines and crossings, a centimetre above the asphalt. */
export function markings(lanes: Lane[]): THREE.BufferGeometry | null {
  const position: number[] = [], index: number[] = [];
  lanes.forEach((lane, order) => {
    const { sections, half, town } = lane, length = sections[sections.length - 1].along;
    const at = (along: number): Section => {
      const i = Math.max(1, sections.findIndex((s) => s.along >= along)), a = sections[i - 1], b = sections[i] ?? a, t = Math.min(1, Math.max(0, (along - a.along) / (b.along - a.along || 1)));
      const mix = (key: keyof Section) => a[key] + (b[key] - a[key]) * t;
      return { x: mix("x"), y: mix("y"), z: mix("z"), rx: mix("rx"), rz: mix("rz"), along };
    };
    const clear = (along: number, across = 0) => { const s = at(along); return toOther(lanes, lane, s.x + s.rx * across, s.z + s.rz * across); };
    /** A band along the road between two offsets from its middle. */
    const band = (from: number, to: number, left: number, right: number) => {
      const steps = Math.max(1, Math.ceil((to - from) / 2));
      for (let i = 0; i <= steps; i++) {
        const s = at(from + (to - from) * i / steps), free = toOther(lanes, lane, s.x, s.z), start = position.length / 3;
        for (const across of [left, right]) position.push(s.x + s.rx * across, s.y + order * LIFT + crownOf(half, across / half, free) + 0.012, s.z + s.rz * across);
        if (i) index.push(start - 2, start - 1, start + 1, start - 2, start + 1, start);
      }
    };
    /** Every stretch of the road whose distance to a crossing lies between two values. */
    const where = (nearest: number, furthest: number, across: number, draw: (from: number, to: number) => void) => {
      let from: number | null = null;
      for (let along = 0; along <= length + 0.25; along += 0.25) {
        const far = along <= length ? clear(along, across) : -1, inside = far >= nearest && far <= furthest;
        if (inside && from === null) from = along;
        if (!inside && from !== null) { if (along - from > 0.6) draw(from, along - 0.25); from = null; }
      }
    };
    const dash = town ? { every: 9, long: 3.2, half: 0.07 } : { every: 12, long: 3, half: 0.055 };
    for (let along = 0.4; along + dash.long < length; along += dash.every) {
      if (Math.min(clear(along), clear(along + dash.long)) > (town ? 5.4 : 4)) band(along, along + dash.long, -dash.half, dash.half);
    }
    if (!town) return;
    for (const side of [-1, 1]) where(5.4, Infinity, side * (half - 0.35), (from, to) => band(from, to, side * (half - 0.35) - 0.06, side * (half - 0.35) + 0.06));
    for (let across = -Math.floor((half - 0.6) / 1.1) * 1.1; across <= half - 0.6; across += 1.1) where(1.05, 3.75, across, (from, to) => band(from, to, across - 0.28, across + 0.28));
  });
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(position.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  geometry.setIndex(index);
  return geometry;
}

/** The roads as plain meshes, one for each surface, with their painted lines. */
export function roadModels(lanes: Lane[], surfaces: PlainWalls): THREE.Mesh[] {
  if (!lanes.length) return [];
  const whole = roadGeometry(lanes), { position, normal, way, look } = whole.attributes, corners = new Map<number, number[]>();
  for (let i = 0; i < whole.index!.count; i++) {
    const corner = whole.index!.getX(i), kind = look.getX(corner);
    if (!corners.has(kind)) corners.set(kind, []);
    corners.get(kind)!.push(corner);
  }
  const meshes = [...corners].map(([kind, list]) => {
    const { name, wall, colour } = SURFACE[kind], metres = WALL_METRES[WALLS.indexOf(wall)], flat = kind !== LOOK.kerb && kind !== LOOK.walk;
    const places = new Map<number, number>(), index = list.map((corner) => places.get(corner) ?? (places.set(corner, places.size), places.size - 1)), used = [...places.keys()];
    const geometry = new THREE.BufferGeometry(), set = (key: string, size: number, values: (corner: number) => number[]) => geometry.setAttribute(key, new THREE.Float32BufferAttribute(used.flatMap(values), size));
    set("position", 3, (i) => [position.getX(i), position.getY(i), position.getZ(i)]);
    set("normal", 3, (i) => [normal.getX(i), normal.getY(i), normal.getZ(i)]);
    // Asphalt lies the same way in the whole world; slabs and kerbs follow the road.
    set("uv", 2, (i) => flat ? [position.getX(i) / metres, position.getZ(i) / metres] : [way.getY(i) / metres, (Math.abs(way.getX(i)) + (kind === LOOK.kerb ? position.getY(i) : 0)) / metres]);
    set("color", 3, () => colour);
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, surfaces.get(wall));
    mesh.name = name;
    return mesh;
  });
  whole.dispose();
  const lines = markings(lanes);
  if (lines) {
    const mesh = new THREE.Mesh(lines, new THREE.MeshStandardMaterial({ name: "Road paint", color: new THREE.Color(0.52, 0.51, 0.47), roughness: 0.7 }));
    mesh.name = "Road lines";
    meshes.push(mesh as unknown as (typeof meshes)[number]);
  }
  return meshes;
}
