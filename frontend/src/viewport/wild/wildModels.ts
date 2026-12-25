import * as THREE from "three";
import { BARK_LONG, exportGrowing, growingShape, type Growing, type GrownShapes, type TreeLooks } from "../forest";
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
  /** Whether it stops who walks into it. */
  solid: boolean;
}

/** A thing as `Wild` draws it. */
export interface WildItem { body: Parameters<typeof wildShape>[0]; skin: string; shape: number; matrix: THREE.Matrix4; tint: THREE.Color }

const NAMES: Record<WildItem["body"], string> = { log: "Log", palm: "Palm log", stump: "Stump", driftwood: "Driftwood", cactus: "Cactus", barrel: "Barrel cactus" };
/** Rows of spines in the picture of a rib, and how many of them stand on a cactus one metre tall. */
const ROWS = 4, SPINES = 26, WOOD_PEAK = 2.6;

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
  made.setAttribute("uv", new THREE.Float32BufferAttribute(used.flatMap((i) => fresh ? [(uv.getX(i) + 1) / 2, (uv.getY(i) + 1) / 2] : [(uv.getX(i) + 1) / 2, uv.getY(i) / BARK_LONG]), 2));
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
  private rings: THREE.Texture | null = null;
  private grown: GrownShapes = new Map();

  constructor(private looks: TreeLooks) {}

  /** A cactus comes in a few greens, and wood in as many browns as trees have. */
  private surface(key: string, make: () => THREE.MeshStandardMaterial) {
    if (!this.surfaces.has(key)) this.surfaces.set(key, make());
    return this.surfaces.get(key)!;
  }

  private cactus(tint: THREE.Color) {
    const step = new THREE.Color(...tint.toArray().map((value) => Math.round(value * 16) / 16) as [number, number, number]);
    return this.surface(`cactus-${step.getHexString()}`, () => new THREE.MeshStandardMaterial({ name: "Cactus", map: ribPicture(step), roughness: 0.62 }));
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
        if (parts.skin) out.push(new THREE.Mesh(parts.skin, skin === "cactus" ? this.cactus(tint) : this.looks.bark(bark, tint)));
        if (parts.fresh) out.push(new THREE.Mesh(parts.fresh, this.cut(tint)));
        for (const mesh of out) mesh.name = (mesh.material as THREE.Material).name;
        return out;
      },
    };
  }

  /** A bush, which the forest draws. */
  bush(bush: Growing): WildModel {
    return {
      key: `${bush.kind}-${growingShape(bush)}`, name: "Bush", at: bush.at, turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bush.turn),
      scale: new THREE.Vector3(bush.width, bush.height, bush.width), solid: false,
      parts: (detail) => (exportGrowing([{ ...bush, name: "Bush" }], this.looks, detail, this.grown)[0].children as THREE.Mesh[]).slice(),
    };
  }
}

/** Wild things as nodes of one file, each with a name of its own. */
export function wildNodes(models: WildModel[], detail: (model: WildModel) => TreeDetail = ({ solid }) => (solid ? 0 : 1)): THREE.Group[] {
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
