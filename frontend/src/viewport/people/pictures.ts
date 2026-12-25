import * as THREE from "three";
import { pathOf } from "./files";
import type { Portion } from "./build";
import { ENDS, HANGING, SOLID, strands, thinEnds } from "./hair";

/** Skin lets light in: its shadows are warm, and it glows a little where light grazes it. */
function softenSkin(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      float grazing = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
      reflectedLight.indirectDiffuse *= vec3(1.14, 0.98, 0.93) * (1.0 + grazing * 0.35);
      reflectedLight.directDiffuse *= vec3(1.05, 0.985, 0.96);`);
  };
  material.customProgramCacheKey = () => "skin";
}

/** How often the weave repeats across the picture of an outfit. */
const THREADS = 34;

/** Cloth shows its threads close up, and the fuzz on it catches light at the edges. */
function weave(material: THREE.MeshStandardMaterial, threads: THREE.Texture, bumps: THREE.Texture) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { clothThreads: { value: threads }, clothBumps: { value: bumps } });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D clothThreads, clothBumps;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        diffuseColor.rgb *= 0.55 + 0.52 * texture2D(clothThreads, vMapUv * ${THREADS}.0).g;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        #ifdef USE_NORMALMAP_TANGENTSPACE
          normal = normalize(normal + tbn * vec3((texture2D(clothBumps, vMapUv * ${THREADS}.0).xy * 2.0 - 1.0) * 0.45, 0.0));
        #endif`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        float fuzz = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
        reflectedLight.directDiffuse *= 1.0 + fuzz * 0.45;
        reflectedLight.indirectDiffuse *= 1.0 + fuzz * 0.7;`);
  };
  material.customProgramCacheKey = () => "weave";
}

/** The pictures that a portion is drawn with, without the ends of their names. */
export const picturesOf = ({ picture, normal }: Pick<Portion, "picture" | "normal">) =>
  [picture, ...normal ? [`${picture}-normal`] : [], ...picture.startsWith("hair-") ? [`${picture}-flow`] : [], ...picture.startsWith("outfit-") ? ["hat-cloth", "hat-cloth-normal"] : []].filter(Boolean);

/** The pictures and materials people share. Each is read the first time somebody needs it. */
export class Pictures {
  private loader = new THREE.TextureLoader();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private textures: THREE.Texture[] = [];
  private common = new Map<string, THREE.Texture>();

  private reading = 0;
  private waiting: Array<() => void> = [];

  constructor(private sharp = 4) {}

  /** Resolves when every picture asked for so far is read. */
  ready(): Promise<void> {
    return this.reading ? new Promise((resolve) => this.waiting.push(resolve)) : Promise.resolve();
  }

  private read(file: string, colour: boolean): THREE.Texture {
    this.reading++;
    const done = () => { if (!--this.reading) for (const resolve of this.waiting.splice(0)) resolve(); };
    const texture = this.loader.load(pathOf(`${file}.webp`), done, undefined, done);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = this.sharp;
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(texture);
    return texture;
  }

  /** A picture that many materials are drawn with. */
  private shared(file: string, colour: boolean, repeat = 1): THREE.Texture {
    const key = `${file}/${repeat}`;
    let texture = this.common.get(key);
    if (!texture) this.common.set(key, texture = this.read(file, colour));
    texture.repeat.setScalar(repeat);
    return texture;
  }

  material({ picture, normal, cut, twoSided }: Pick<Portion, "picture" | "normal" | "cut" | "twoSided">): THREE.MeshStandardMaterial {
    const key = `${picture}/${twoSided}`;
    let material = this.materials.get(key);
    if (material) return material;
    const kind = picture.split("-")[0];
    material = new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0, side: twoSided ? THREE.DoubleSide : THREE.FrontSide,
      roughness: { skin: 0.55, eyes: 0.06, hair: 0.62, beard: 0.8, shoes: 0.6, brows: 0.9, lashes: 0.9, hat: 0.82 }[kind] ?? 0.88,
    });
    material.name = picture || "people";
    if (picture) material.map = this.read(picture, true);
    if (normal) {
      material.normalMap = this.read(`${picture}-normal`, false);
      material.normalScale.setScalar(1.2);
    }
    if (kind === "skin") softenSkin(material);
    if (kind === "hair") strands(material, this.read(`${picture}-flow`, false));
    if (kind === "outfit") {
      weave(material, this.shared("hat-cloth", true), this.shared("hat-cloth-normal", false));
      // Without bumps of its own, the threads are all there is.
      if (!normal) {
        material.normalMap = this.shared("hat-cloth-normal", false, THREADS);
        material.normalScale.setScalar(0.4);
      }
    }
    if (kind === "beard") strands(material, HANGING);
    if (cut) {
      material.alphaTest = kind === "beard" ? 0.5 : SOLID;
      material.alphaToCoverage = true;
      // A beard is short hairs in many layers: as soft as long hair, they would run together.
      ENDS.set(material, thinEnds(material, kind === "beard" ? 0.3 : 1));
    }
    this.materials.set(key, material);
    return material;
  }

  dispose() {
    for (const material of this.materials.values()) {
      material.dispose();
      ENDS.get(material)?.dispose();
    }
    for (const texture of this.textures) texture.dispose();
  }
}

export function portionGeometry(portion: Portion): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(portion.position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(portion.normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(portion.color, portion.color.length / (portion.position.length / 3)));
  if (portion.uv.length) geometry.setAttribute("uv", new THREE.BufferAttribute(portion.uv, 2));
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(portion.skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(portion.skinWeight, 4, true));
  geometry.setIndex(new THREE.BufferAttribute(portion.index, 1));
  return geometry;
}
