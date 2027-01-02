import * as THREE from "three";
import type { Preview } from "../../types";
import { dice } from "../dice";
import { planting } from "../groundCover";
import { groundKinds } from "../terrainSurface";
import { BLOOM_COLOUR, BLOOMS } from "./flowers";

const TAU = Math.PI * 2, lerp = THREE.MathUtils.lerp;
type Colour = [number, number, number];

/**
 * The three sorts of grass that the studio draws (plants.ts): soft meadow grass, broad arching blades and fine upright bunches.
 * Each is how tall, wide and bent its blades are, next to soft ones, and the colours of their feet and tips.
 */
const SORTS = {
  Grass_Soft: { build: [1, 1, 0.68], low: [0.33, 0.45, 0.15], high: [0.64, 0.75, 0.28], around: 0.13 },
  Grass_Broad: { build: [1.14, 1.75, 1], low: [0.26, 0.40, 0.16], high: [0.51, 0.68, 0.29], around: 0.11 },
  Grass_Fine: { build: [0.74, 0.62, 0.42], low: [0.40, 0.46, 0.20], high: [0.74, 0.76, 0.40], around: 0.06 },
} as const satisfies Record<string, { build: readonly [number, number, number]; low: Colour; high: Colour; around: number }>;
type Sort = keyof typeof SORTS;

/** A plant's corners for a file: where they are, which way they face, their colour, and how far the wind carries them. */
class Leaf {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private bend: number[] = [];
  private index: number[] = [];

  point(at: THREE.Vector3, face: THREE.Vector3, colour: readonly number[], bend: number) {
    this.position.push(at.x, at.y, at.z);
    this.normal.push(face.x, face.y, face.z);
    this.color.push(...colour.map((value) => Math.min(1, Math.max(0, value))));
    this.bend.push(Math.min(1, bend), 0);
    return this.position.length / 3 - 1;
  }

  face(...corners: number[]) { this.index.push(...corners); }

  finish(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry(), many = this.position.length / 3;
    for (const [name, values, size] of [["position", this.position, 3], ["normal", this.normal, 3], ["color", this.color, 3], ["uv1", this.bend, 2], ["uv2", new Array(many * 2).fill(0), 2]] as const) {
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    }
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** One bunch of grass: `tall` is how high a tall blade of soft grass is here, `dry` how much of it is straw. */
export function grassBunch(sort: Sort, tall: number, dry: number, blades: number, joints: number): THREE.BufferGeometry {
  const { build: [high, wide, bent], low, high: tipped, around } = SORTS[sort], random = dice(sort.length * 977 + 5), leaf = new Leaf(), all = random() * TAU;
  for (let blade = 0; blade < blades; blade++) {
    // The same chances whatever its detail, so a lighter copy is the same bunch with fewer blades.
    const [turn, far, size, droop, broad, own, old] = Array.from({ length: 7 }, random), aim = new THREE.Vector2(Math.cos(turn * TAU), Math.sin(turn * TAU));
    const root = new THREE.Vector3(aim.x, 0, aim.y).multiplyScalar(around * Math.sqrt(far)), lean = aim.clone().add(new THREE.Vector2(Math.cos(all), Math.sin(all)).multiplyScalar(0.5)).normalize();
    const height = tall * high * lerp(0.5, 1.1, size), arch = bent * lerp(0.3, 1, droop), out = height * arch * 0.75, over = Math.min(out / height, 1.5);
    const knee = new THREE.Vector3(lean.x * out * 0.24, height * lerp(0.62, 0.92, arch), lean.y * out * 0.24), end = new THREE.Vector3(lean.x * out, height * (1 - 0.3 * arch - 0.3 * over * over), lean.y * out);
    const side = new THREE.Vector3(-lean.y, 0, lean.x).applyAxisAngle(new THREE.Vector3(0, 1, 0), (own - 0.5) * 1.6), straw = old > 0.95 - dry * 0.32;
    const corners: number[] = [], thick = 0.0052 * wide * lerp(0.75, 1.2, broad) * Math.sqrt(40 / Math.max(blades, 12));
    for (let joint = 0; joint <= joints; joint++) {
      const t = joint / joints, at = root.clone().addScaledVector(knee, 2 * t * (1 - t)).addScaledVector(end, t * t), along = knee.clone().multiplyScalar(1 - t).addScaledVector(end.clone().sub(knee), t).normalize();
      const face = along.cross(side).normalize(), half = thick * (1 - t ** 2.3) * lerp(0.68, 1, Math.min(1, t / 0.3));
      if (face.y < 0) face.negate();
      // Grass is lit as the meadow it belongs to, more than blade by blade.
      face.lerp(new THREE.Vector3(0, 1, 0), 0.5).normalize();
      const shade = lerp(0.3, 1, THREE.MathUtils.smoothstep(t, 0, 0.6)), pale = straw ? 0.9 : dry * lerp(0.35, 0.75, t);
      const colour = ([0.70, 0.61, 0.38] as const).map((dead, c) => lerp(lerp(low[c], tipped[c], t * 0.75 + size * 0.25), dead, pale) ** 2 * shade);
      for (const way of joint === joints ? [0] : [-1, 1]) corners.push(leaf.point(at.clone().addScaledVector(side, way * half), face, colour, t * t));
    }
    for (let i = 0; i < corners.length - 3; i += 2) leaf.face(corners[i], corners[i + 1], corners[i + 2], corners[i + 1], corners[i + 3], corners[i + 2]);
    const [a, b, c] = corners.slice(-3);
    leaf.face(a, b, c);
  }
  return leaf.finish();
}

/** One of the studio's flowers with its petals in a colour. */
export function bloom(kind: keyof typeof BLOOMS, petals: THREE.Color): THREE.BufferGeometry {
  const { attributes: { position, face, dye, core }, index } = BLOOMS[kind](), leaf = new Leaf(), at = new THREE.Vector3(), out = new THREE.Vector3(), rgb = petals.toArray();
  for (let i = 0; i < position.count; i++) {
    const share = dye.getW(i);
    // A flower's head moves as one with the place on its stem that carries it.
    leaf.point(at.fromBufferAttribute(position, i), out.fromBufferAttribute(face, i), [dye.getX(i), dye.getY(i), dye.getZ(i)].map((own, c) => own * lerp(1, rgb[c], share)), (Math.max(0, core.getY(i)) / 0.6) ** 2);
  }
  leaf.face(...Array.from(index!.array));
  return leaf.finish();
}

/** The grass and flowers that grow in a world, as models to scatter, from the finest level to the lightest. */
export function meadowModels(preview: Preview): { name: string; levels: THREE.Mesh[][] }[] {
  if (preview.terrain_material) return [];
  const land = groundKinds(preview).kinds.map(({ theme, preset }) => planting(theme, preset)).filter((one) => one !== null), grass = Math.max(0, ...land.map((one) => one.grass));
  if (!grass) return [];
  const look = (name: string) => new THREE.MeshStandardMaterial({ name, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), green = look("Grass"), petal = look("Flower");
  const dry = Math.min(...land.map((one) => one.dry)), flowers = land.map((one) => one.flowers).sort((a, b) => b.length - a.length)[0];
  return [
    ...(Object.keys(SORTS) as Sort[]).map((name) => ({ name, levels: [[40, 5], [16, 3], [7, 2]].map(([blades, joints]) => [new THREE.Mesh(grassBunch(name, grass, dry, blades, joints), green)]) })),
    ...flowers.length ? (Object.keys(BLOOMS) as (keyof typeof BLOOMS)[]).map((kind) => ({
      name: `Flower_${kind[0].toUpperCase()}${kind.slice(1)}`, levels: [[new THREE.Mesh(bloom(kind, new THREE.Color(flowers[BLOOM_COLOUR[kind]])), petal)]],
    })) : [],
  ];
}
