import * as THREE from "three";
import { barkGrain, exportGrowing, growingShape, isLow, type Growing, type GrownShapes, type TreeLooks } from "../forest";
import { drawPictures, pictureMaps, type SurfacePictures } from "../surfacePictures";
import type { BarkKind, TreeDetail } from "../treeShapes";
import { RIBS, wildShape } from "./shapes";

/** One wild thing for a model file. */
export interface WildModel {
  /** Things with the same key are copies of one model. */
  key: string;
  name: string;
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  scale: THREE.Vector3;
  /** Its parts at one level of detail, before `scale`. Copies share their shapes and surfaces. */
  parts: (detail: TreeDetail) => THREE.Mesh[];
  /** Whether it stops who walks into it: all of it, or only its stem. */
  solid: boolean | "stem";
}

/** A thing as `Wild` draws it. */
export interface WildItem { body: Parameters<typeof wildShape>[0]; skin: string; shape: number; matrix: THREE.Matrix4; tint: THREE.Color }

const NAMES: Record<WildItem["body"], string> = { log: "Log", palm: "Palm log", stump: "Stump", driftwood: "Driftwood", cactus: "Cactus", barrel: "Barrel cactus" };
/** Rows of spines in the picture of a rib, and how many of them stand on a cactus one metre tall. */
const ROWS = 4, SPINES = 26, WOOD_PEAK = 2.6;

/** Metres of wood that one picture covers, how bright a kind's brightest wood is, and how far its bumps stand out. */
const LONG = 2, PEAK: Record<BarkKind, number> = { pine: 1.4, broadleaf: 1.58, palm: 2.15, dead: 2.6, oak: 1.5, birch: 2.35 }, DEEP = 0.03;

/** The skin of lying wood as the studio draws it, in pictures that fit round any piece and on top of each other. */
export const woodPictures = (renderer: THREE.WebGLRenderer, kind: BarkKind, side: number) => drawPictures(renderer, side, `
  ${barkGrain(kind)}
  float bark(vec2 at, out vec3 tone) {
    vec3 next; at.y = fract(at.y);
    vec2 p = vec2(abs(fract(at.x) - 0.5) * 2.0, at.y * ${LONG.toFixed(1)});
    // The end of the picture turns into what comes before its start.
    float join = smoothstep(0.7, 1.0, at.y), ridge = barkAt(p, tone), before = barkAt(p - vec2(0.0, ${LONG.toFixed(1)}), next);
    tone = mix(tone, next, join);
    return mix(ridge, before, join);
  }
  vec3 toneAt(vec2 at) { vec3 tone; bark(at, tone); return tone; }
  float high(vec2 at) { vec3 tone; return bark(at, tone); }
  vec3 bumps(vec2 at) {
    vec2 e = vec2(${(1 / side).toFixed(6)}, 0.0);
    vec2 slope = vec2(high(at + e.xy) - high(at - e.xy), (high(at + e.yx) - high(at - e.yx)) / ${LONG.toFixed(1)}) / (2.0 * e.x) * ${DEEP};
    return normalize(vec3(-slope, 1.0)) * 0.5 + 0.5;
  }`, {
  BaseColor: `pow(clamp(toneAt(at) / ${PEAK[kind].toFixed(2)}, 0.0, 1.0), vec3(1.0 / 2.2))`,
  Normal: "bumps(at)",
  ORM: "vec3(mix(0.55, 1.0, high(at)), 0.92, 0.0)",
});

const encoded = (value: number) => Math.round(255 * Math.min(1, Math.max(0, value)) ** (1 / 2.2));
const ease = THREE.MathUtils.smoothstep, mix = THREE.MathUtils.lerp;

function picture(name: string, width: number, height: number, colour: (u: number, v: number) => number[]): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = colour((x + 0.5) / width, (y + 0.5) / height);
    data.set([encoded(r), encoded(g), encoded(b), 255], (y * width + x) * 4);
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.name = name;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** One rib of a cactus: dark in the folds, with pale spines in rows along its edge. */
function ribPicture(tint: THREE.Color) {
  return picture("T_cactus_BaseColor", 64, 64, (u, v) => {
    const rib = Math.cos(u * Math.PI * 2), lit = mix(0.42, 1.12, ease(rib, -1, 0.7));
    const aside = Math.abs(((u + 0.5) % 1) - 0.5), along = Math.abs(((v * ROWS) % 1) - 0.5);
    const spines = Math.max(1 - ease(Math.hypot(aside, along * 0.8), 0.04, 0.17), ease(rib, 0.86, 1) * 0.22);
    return [mix(tint.r * lit, 0.72, spines), mix(tint.g * lit, 0.63, spines), mix(tint.b * lit, 0.42, spines)];
  });
}

/** The rings of the wood where it broke, with cracks from the middle outwards. */
function ringPicture() {
  return picture("T_cut_wood_BaseColor", 128, 128, (u, v) => {
    const x = u * 2 - 1, y = v * 2 - 1, out = Math.hypot(x, y), turn = Math.atan2(y, x);
    const rings = 0.5 + 0.5 * Math.sin(out * 46 + Math.sin(turn * 3 + 1) * 1.3 + Math.sin(turn * 7) * 0.6);
    const cracks = ease(Math.sin(turn * 5 + Math.sin(out * 6) * 0.5), 0.94, 1) * ease(out, 0.1, 0.4);
    const pale = (rings * 0.6 + out * 0.3), dark = (1 - cracks * 0.55) / WOOD_PEAK, edge = ease(out, 0.92, 0.99);
    return [[1.7, 2.6], [1.55, 2.4], [1.35, 2.05]].map(([low, high]) => mix(mix(low, high, pale) * dark, 0.9 / WOOD_PEAK, edge));
  });
}

/** The triangles of a shape that are fresh wood, or the ones that aren't, with places on their own picture. */
function side(geometry: THREE.BufferGeometry, fresh: boolean): THREE.BufferGeometry | null {
  const { position, normal, uv, cut } = geometry.attributes, index = geometry.index!, corners: number[] = [];
  for (let i = 0; i < index.count; i += 3) if (cut.getX(index.getX(i)) > 0.5 === fresh) corners.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  if (!corners.length) return null;
  const used = [...new Set(corners)], place = new Map(used.map((from, to) => [from, to])), made = new THREE.BufferGeometry();
  const pick = (from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => new THREE.Float32BufferAttribute(used.flatMap((i) => [from.getX(i), from.getY(i), from.getZ(i)]), 3);
  made.setAttribute("position", pick(position));
  made.setAttribute("normal", pick(normal));
  made.setAttribute("uv", new THREE.Float32BufferAttribute(used.flatMap((i) => fresh ? [(uv.getX(i) + 1) / 2, (uv.getY(i) + 1) / 2] : [(uv.getX(i) + 1) / 2, uv.getY(i) / LONG]), 2));
  made.setIndex(corners.map((corner) => place.get(corner)!));
  return made;
}

/** The skin of a cactus goes round it once for each rib. */
function ribbed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const { uv, cut } = geometry.attributes, made = new THREE.BufferGeometry();
  made.setAttribute("position", geometry.getAttribute("position"));
  made.setAttribute("normal", geometry.getAttribute("normal"));
  made.setAttribute("uv", new THREE.Float32BufferAttribute(Array.from({ length: uv.count }, (_, i) => [cut.getX(i) * RIBS, uv.getY(i) * SPINES / ROWS]).flat(), 2));
  made.setIndex(geometry.index);
  return made;
}

/** Wild things as models that any 3D program reads: the studio's own shapes, with pictures in place of its shaders. */
export class WildModels {
  private shapes = new Map<string, { skin: THREE.BufferGeometry | null; fresh: THREE.BufferGeometry | null }>();
  private surfaces = new Map<string, THREE.MeshStandardMaterial>();
  private woods = new Map<BarkKind, ReturnType<typeof pictureMaps>>();
  private rings: THREE.Texture | null = null;
  private grown: GrownShapes = new Map();

  /** `looks` are what bushes wear, and `draw` makes the pictures of lying wood. Without it, wood is one colour. */
  constructor(private looks: TreeLooks, private draw: ((kind: BarkKind) => SurfacePictures) | null = null) {}

  /** A cactus comes in a few greens, and wood in as many browns as trees have. */
  private surface(key: string, make: () => THREE.MeshStandardMaterial) {
    if (!this.surfaces.has(key)) this.surfaces.set(key, make());
    return this.surfaces.get(key)!;
  }

  private cactus(tint: THREE.Color) {
    const step = new THREE.Color(...tint.toArray().map((value) => Math.round(value * 16) / 16) as [number, number, number]);
    return this.surface(`cactus-${step.getHexString()}`, () => new THREE.MeshStandardMaterial({ name: "Cactus", map: ribPicture(step), roughness: 0.62 }));
  }

  private bark(kind: BarkKind, tint: THREE.Color) {
    const step = new THREE.Color(...tint.toArray().map((value) => Math.round(value * 24) / 24) as [number, number, number]);
    return this.surface(`bark-${kind}-${step.getHexString()}`, () => {
      if (this.draw && !this.woods.has(kind)) this.woods.set(kind, pictureMaps(`wood_${kind}`, this.draw(kind)));
      return new THREE.MeshStandardMaterial({ name: "Bark", color: this.draw ? step.multiplyScalar(PEAK[kind]) : step, roughness: 0.92, ...this.woods.get(kind) });
    });
  }

  private cut(tint: THREE.Color) {
    const step = new THREE.Color(...tint.toArray().map((value) => Math.round(value * 24) / 24) as [number, number, number]);
    return this.surface(`cut-${step.getHexString()}`, () => new THREE.MeshStandardMaterial({ name: "Cut wood", color: step.multiplyScalar(WOOD_PEAK), map: this.rings ??= ringPicture(), roughness: 0.92 }));
  }

  /** What `Wild` draws by itself. */
  thing({ body, skin, shape, matrix, tint }: WildItem): WildModel {
    const at = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3(), bark = (skin === "drift" ? "dead" : skin) as BarkKind;
    matrix.decompose(at, turn, scale);
    // The lightest level has the fewest shapes, so a model keeps to one of those.
    const which = shape % { log: 4, palm: 2, stump: 4, driftwood: 4, cactus: 5, barrel: 2 }[body];
    return {
      key: `${body}-${skin}-${which}`, name: NAMES[body], at, turn, scale, solid: true,
      parts: (detail) => {
        const key = `${body}-${which}-${detail}`;
        if (!this.shapes.has(key)) {
          const made = wildShape(body, which, detail);
          this.shapes.set(key, skin === "cactus" ? { skin: ribbed(made), fresh: null } : { skin: side(made, false), fresh: side(made, true) });
        }
        const parts = this.shapes.get(key)!, out: THREE.Mesh[] = [];
        if (parts.skin) out.push(new THREE.Mesh(parts.skin, skin === "cactus" ? this.cactus(tint) : this.bark(bark, tint)));
        if (parts.fresh) out.push(new THREE.Mesh(parts.fresh, this.cut(tint)));
        for (const mesh of out) mesh.name = (mesh.material as THREE.Material).name;
        return out;
      },
    };
  }

  /** A bush or a young tree, which the forest draws. */
  bush(bush: Growing): WildModel {
    const name = isLow(bush.kind) ? "Bush" : "Young tree";
    return {
      key: `${bush.kind}-${growingShape(bush)}`, name, at: bush.at, turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bush.turn),
      scale: new THREE.Vector3(bush.width, bush.height, bush.width), solid: isLow(bush.kind) ? false : "stem",
      parts: (detail) => (exportGrowing([{ ...bush, name }], this.looks, detail, this.grown)[0].children as THREE.Mesh[]).slice(),
    };
  }
}

/** The stem of a young tree `tall` metres high, as a shape to collide with. Play stops a walker just as close to it (WildBlocks). */
export const stemOf = (tall: number) => new THREE.CylinderGeometry(0.05, 0.05, tall, 8).translate(0, tall / 2, 0);

/** Wild things as nodes of one file, each with a name of its own. */
export function wildNodes(models: WildModel[], detail: (model: WildModel) => TreeDetail = ({ solid }) => (solid === true ? 0 : 1)): THREE.Group[] {
  const counts = new Map<string, number>();
  return models.map((model) => {
    const group = new THREE.Group(), count = (counts.get(model.name) ?? 0) + 1;
    counts.set(model.name, count);
    group.name = `${model.name} ${count}`;
    group.position.copy(model.at);
    group.quaternion.copy(model.turn);
    group.scale.copy(model.scale);
    group.add(...model.parts(detail(model)));
    return group;
  });
}
