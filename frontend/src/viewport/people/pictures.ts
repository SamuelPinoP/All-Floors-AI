import * as THREE from "three";
import { pathOf } from "./files";
import type { Portion } from "./build";
import { paintSkin, type Paint } from "./marks";
import { ENDS, HANGING, SOLID, strands, thinEnds } from "./hair";
import { sunThrough } from "../worldShading";

/** Where the relief of skin is read. The head takes the left half of the picture, and more of it than its size asks for. */
const PORES = "vMapUv * (vMapUv.x < 0.531 ? vec2(24.0, 24.0) : vec2(62.0, 62.0))";

/**
 * Skin lets light in: it goes on a little way past the edge of a shadow, reddest there, and glows where light grazes it.
 * Close up it has pores, places that shine less, and it's nowhere quite one colour.
 */
function softenSkin(material: THREE.MeshStandardMaterial, relief: THREE.Texture, sharp = 1) {
  // The relief isn't the material's own bump map, since that would be written into people who are exported.
  const bumps = THREE.ShaderChunk.bumpmap_pars_fragment.replace("#ifdef USE_BUMPMAP", "").replace(/#endif\s*$/, "").replaceAll("vBumpMapUv", `(${PORES})`);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { bumpMap: { value: relief }, bumpScale: { value: 0.8 * sharp } });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <bumpmap_pars_fragment>", bumps)
      .replace("#include <normal_fragment_maps>", "normal = perturbNormalArb(-vViewPosition, normal, dHdxy_fwd(), faceDirection);")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float flush = texture2D(bumpMap, vMapUv * 5.0).b - 0.5, pore = texture2D(bumpMap, ${PORES}).r;
        diffuseColor.rgb *= vec3(1.0 + flush * 0.05, 1.0 - flush * 0.17, 1.0 - flush * 0.17) * (0.90 + 0.13 * pore);`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor *= 0.72 + 0.42 * texture2D(bumpMap, vMapUv * 5.0).b + 0.16 * (1.0 - pore);`)
      .replace("#include <lights_physical_pars_fragment>", THREE.ShaderChunk.lights_physical_pars_fragment.replace("vec3 irradiance = dotNL * directLight.color;", `vec3 irradiance = dotNL * directLight.color;
        vec3 deep = vec3(0.26, 0.09, 0.05);
        vec3 through = saturate((dot(geometryNormal, directLight.direction) + deep) / (1.0 + deep)) * directLight.color;`).replace("reflectedLight.directDiffuse += irradiance * diffuseBRDF", "reflectedLight.directDiffuse += through * diffuseBRDF"))
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        float grazing = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
        reflectedLight.indirectDiffuse *= vec3(1.14, 0.98, 0.93) * (1.0 + grazing * 0.35);
${sunThrough("vec3(1.55, 0.55, 0.32)", 2.6)}`);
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
        reflectedLight.indirectDiffuse *= 1.0 + fuzz * 0.7;
${sunThrough("vec3(1.15, 1.0, 0.82)", 3.4)}`);
  };
  material.customProgramCacheKey = () => "weave";
}

/** Things without a picture of their own, and how rough they are. */
const PLAIN: Record<string, number> = { glasses: 0.28, lenses: 0.04 };
/** It shines, and has no threads. */
const RUBBER = "outfit-raincoat";

/** The pictures that a portion is drawn with, without the ends of their names. */
export const picturesOf = ({ picture, normal, paint }: Pick<Portion, "picture" | "normal" | "paint">) =>
  picture in PLAIN ? [] : [picture, ...paint?.older ? [`skin-${paint.older.picture}`] : [], ...normal ? [`${picture}-normal`] : [], ...picture.startsWith("hair-") ? [`${picture}-flow`] : [], ...picture.startsWith("outfit-") && picture !== RUBBER ? ["hat-cloth", "hat-cloth-normal"] : [], ...picture.startsWith("skin-") ? ["pores"] : []].filter(Boolean);

/** The pictures and materials people share. Each is read the first time somebody needs it. */
export class Pictures {
  private loader = new THREE.TextureLoader();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private textures: THREE.Texture[] = [];
  private common = new Map<string, THREE.Texture>();

  private painting = new Map<string, { material: THREE.MeshStandardMaterial; used: number }>();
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

  /** The skin of one person, with what is painted on it. It goes when their body does. */
  private painted(portion: Portion, geometry: THREE.BufferGeometry): THREE.MeshStandardMaterial {
    const { paint, picture, color } = portion, known = this.painting.get(paint!.key);
    if (known) known.used++;
    const { material } = known ?? this.paintNew(paint!, picture, [color[0], color[1], color[2]]);
    geometry.addEventListener("dispose", () => {
      const own = this.painting.get(paint!.key);
      if (!own || --own.used) return;
      this.painting.delete(paint!.key);
      own.material.map?.dispose();
      own.material.dispose();
    });
    return material;
  }

  private paintNew(paint: Paint, picture: string, tint: [number, number, number]) {
    const plain = this.material({ picture, normal: false, cut: false, twoSided: false }), material = plain.clone(), own = { material, used: 1 };
    softenSkin(material, this.shared("pores", false), 1 - (paint.flat ?? 0));
    this.painting.set(paint.key, own);
    const under = plain.map!, older = paint.older && this.shared(`skin-${paint.older.picture}`, true);
    // Until the pictures are read, the skin shows as it is.
    void this.ready().then(() => {
      const skin = under.image as HTMLImageElement | undefined;
      if (this.painting.get(paint.key) !== own || !skin?.width) return;
      const map = under.clone();
      map.source = new THREE.Source(paintSkin(skin, paint, tint, older?.image as HTMLImageElement | undefined));
      map.needsUpdate = true;
      material.map = map;
      material.needsUpdate = true;
    });
    return own;
  }

  /** What `portion` is drawn with, once it has a shape. */
  surface(portion: Portion, geometry: THREE.BufferGeometry): THREE.MeshStandardMaterial {
    return portion.paint ? this.painted(portion, geometry) : this.material(portion);
  }

  material({ picture, normal, cut, twoSided }: Pick<Portion, "picture" | "normal" | "cut" | "twoSided">): THREE.MeshStandardMaterial {
    const key = `${picture}/${twoSided}`;
    let material = this.materials.get(key);
    if (material) return material;
    const kind = picture.split("-")[0];
    material = new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0, side: twoSided ? THREE.DoubleSide : THREE.FrontSide,
      roughness: { skin: 0.55, eyes: 0.06, hair: 0.62, beard: 0.8, shoes: 0.6, brows: 0.9, lashes: 0.9, hat: 0.82, felt: 0.92, ...PLAIN }[kind] ?? (picture === RUBBER ? 0.36 : 0.88),
    });
    material.name = picture || "people";
    if (picture && !(picture in PLAIN)) material.map = this.read(picture, true);
    if (normal) {
      material.normalMap = this.read(`${picture}-normal`, false);
      material.normalScale.setScalar(1.2);
    }
    if (kind === "skin") softenSkin(material, this.shared("pores", false));
    if (kind === "hair") strands(material, this.read(`${picture}-flow`, false));
    if (kind === "outfit" && picture !== RUBBER) {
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
    for (const { material } of this.painting.values()) { material.map?.dispose(); material.dispose(); }
    this.painting.clear();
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
