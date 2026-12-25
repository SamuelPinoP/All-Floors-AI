import * as THREE from "three";
import type { Preview } from "../../types";
import { openModel, type Model } from "../models/library";
import type { Quality } from "../quality";
import { GROUND_SURFACES, type TerrainSurface } from "../terrainSurface";
import { rocksOf, type Rock, type RockModel } from "./rockPlaces";

/** How many times its own size away a rock changes to a lighter copy, and where it is too small to see. */
const REACH = [15, 60, 300];

interface Batch { model: Model; levels: THREE.InstancedMesh[] }

/**
 * The sculpted rock, with what the ground around it does to it: the same grain as the cliffs up
 * close, snow, sand or moss on its flat tops, and a dark wet edge at the water.
 */
function rockMaterial(model: Model, surface: TerrainSurface, fine: boolean): THREE.MeshStandardMaterial {
  const source = model.material, material = new THREE.MeshStandardMaterial({
    map: source.map, normalMap: source.normalMap, roughnessMap: source.roughnessMap, aoMap: source.aoMap, roughness: 1, metalness: 0,
  });
  material.name = source.name;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, surface.uniforms);
    shader.vertexShader = "varying vec3 vGroundAt;\nvarying vec3 vGroundUp;\n" + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vGroundAt = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
      vGroundUp = mat3(modelMatrix) * mat3(instanceMatrix) * normal;`);
    shader.fragmentShader = `${fine ? "#define GROUND_DETAILED\n" : ""}${GROUND_SURFACES}
      float rockCover = 0.0, rockWet = 0.0, rockRough = 0.9;
      vec3 rockGrain = vec3(0.0);
      vec3 rockSurface(vec3 carved, float shade, float away) {
        vec3 at = vGroundAt, up = normalize(vGroundUp), dx = dFdx(at), dy = dFdy(at);
        float weight[7], broad, local, beyond, woods;
        // What the ground here would be if it were level.
        groundWeights(at, vec3(0.0, 1.0, 0.0), weight, broad, local, beyond, woods);
        vec4 colour; vec3 bump; vec2 finish;
        // Desert rock was sculpted in its own reds; grey rock takes the colour of this world's cliffs.
        vec3 tint = groundTint[2], tone = carved * mix(tint * tint, vec3(1.0), groundBase == 3 ? 0.8 : 0.0) * mix(0.92, 1.12, broad);
        float near = 1.0 - smoothstep(6.0, 34.0, away);
        #ifdef GROUND_DETAILED
        if (near > 0.0) {
          // Grain finer than the sculpted pictures can hold.
          groundSteep(2, at * 4.7, dx * 4.7, dy * 4.7, up, 0.0, colour, bump, finish);
          tone *= mix(1.0, clamp(dot(colour.rgb, vec3(0.3333)) * 1.95, 0.55, 1.5), near * 0.75);
          rockGrain = (bump - up * dot(bump, up)) * near * 0.55;
        }
        #endif
        float flatness = up.y + (groundNoise(at.xz * 2.3 + at.y) - 0.5) * 0.35 + (groundNoise(at.xz * 9.0) - 0.5) * 0.16;
        float snow = weight[4] * smoothstep(0.42, 0.66, flatness);
        float sand = weight[3] * smoothstep(0.72, 0.92, flatness) * 0.75;
        // Moss likes level, shaded and damp places near green ground.
        float moss = (weight[0] + weight[5]) * smoothstep(0.50, 0.86, flatness) * smoothstep(0.42, 0.66, broad * 0.45 + local * 0.55 + (1.0 - shade) * 0.5) * float(groundBase == 0);
        if (moss > 0.01) {
          float tuft = groundNoise(at.xz * 26.0 + at.y * 17.0) * 0.6 + groundNoise(at.zx * 71.0) * 0.4;
          vec3 green = mix(vec3(0.055, 0.075, 0.018), vec3(0.17, 0.20, 0.055), tuft) * groundTint[0] * groundMeadow(broad, local);
          float grown = smoothstep(0.25, 0.75, moss * 1.25 + (tuft - 0.5) * 0.5);
          tone = mix(tone, green, grown * 0.88);
          rockCover = grown;
        }
        for (int layer = 3; layer <= 4; layer++) {
          float amount = layer == 3 ? sand : snow;
          if (amount < 0.02) continue;
          groundFlat(layer, at, dx, dy, 0.0, 0.0, colour, bump, finish);
          vec3 laid = colour.rgb * groundTint[layer];
          tone = mix(tone, laid * laid, amount);
          rockGrain = mix(rockGrain, bump * 0.4, amount);
          rockCover = max(rockCover, amount);
        }
        float water = groundWaterAt(at.xz);
        rockWet = 1.0 - smoothstep(water + 0.05, water + 0.55 + local * 0.4, at.y);
        return tone * mix(1.0, 0.42, rockWet);
      }
    ` + shader.fragmentShader
      .replace("#include <map_fragment>", `vec4 rockFinish = texture2D(roughnessMap, vRoughnessMapUv);
        diffuseColor.rgb = rockSurface(texture2D(map, vMapUv).rgb, rockFinish.r, length(vViewPosition));`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(mix(rockFinish.g, 0.95, rockCover), 0.26, rockWet * 0.8);")
      .replace("#include <normal_fragment_maps>", `vec3 rockSmooth = normal;
        #include <normal_fragment_maps>
        // Snow and moss lie over the small bumps.
        normal = normalize(mix(normal, rockSmooth, rockCover * 0.55) + (viewMatrix * vec4(rockGrain, 0.0)).xyz);`)
      // A bump on a side that faces away from the sun catches none of it, however it is tilted.
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace(
        "directLight.color *= sunShade;", "directLight.color *= sunShade * smoothstep(-0.02, 0.20, dot(rockSmooth, directLight.direction));")
        // Sky light comes from everywhere, so small bumps hardly change its colour.
        .replace("#if defined( RE_IndirectDiffuse )", "geometryNormal = normalize(mix(normal, rockSmooth, 0.55));\n#if defined( RE_IndirectDiffuse )"));
  };
  material.customProgramCacheKey = () => `scenery-rock-${fine}`;
  return material;
}

/** Every rock of a world, drawn as copies of a few models that get lighter with distance. */
export class Rocks extends THREE.Group {
  /** Settles once the models have arrived, or couldn't. */
  ready: Promise<void> = Promise.resolve();
  /** Whether models are still on their way. */
  waiting = 0;
  private batches = new Map<RockModel, Batch>();
  private groups = new Map<RockModel, Rock[]>();
  private asked = new Set<RockModel>();
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  private camera = new THREE.Vector3();
  private gone = false;

  constructor(preview: Preview, private surface: TerrainSurface, private quality: Quality, private changed: () => void) {
    super();
    this.name = "Rocks";
    this.place(preview);
  }

  private get plain() { return this.quality.level === "low"; }

  /** Takes the rocks of a world whose buildings, trees or roads may have changed. */
  place(preview: Preview) {
    this.groups.clear();
    for (const rock of rocksOf(preview)) {
      if (this.plain && rock.size < 0.5) continue;
      const group = this.groups.get(rock.model);
      if (group) group.push(rock); else this.groups.set(rock.model, [rock]);
    }
    const missing = [...this.groups.keys()].filter((name) => !this.asked.has(name));
    if (missing.length) {
      this.waiting += 1;
      const before = this.ready;
      this.ready = Promise.allSettled([before, ...missing.map((name) => this.open(name))]).then(() => {
        this.waiting -= 1;
        if (this.gone) return;
        this.fill();
        this.changed();
      });
    }
    this.fill();
  }

  private async open(name: RockModel) {
    this.asked.add(name);
    const model = await openModel("rocks", name);
    if (this.gone) return;
    const material = this.plain ? model.material : rockMaterial(model, this.surface, this.quality.detailedGround);
    const levels = model.levels.map((geometry) => {
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.count = 0;
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.raycast = () => {};
      this.add(mesh);
      return mesh;
    });
    this.batches.set(name, { model, levels });
  }

  /** Call once per frame. Returns true when rocks changed their detail. */
  update(camera: THREE.Vector3): boolean {
    this.camera.copy(camera);
    if (!this.batches.size || camera.distanceToSquared(this.seenFrom) < 9) return false;
    this.fill();
    return true;
  }

  private fill() {
    this.seenFrom.copy(this.camera);
    const matrix = new THREE.Matrix4();
    for (const [name, { levels }] of this.batches) {
      const rocks = this.groups.get(name) ?? [], shown: Rock[][] = levels.map(() => []);
      for (const rock of rocks) {
        const away = Math.hypot(rock.x - this.camera.x, rock.y - this.camera.y, rock.z - this.camera.z) / rock.size;
        const level = REACH.findIndex((reach) => away < reach);
        if (level >= 0) shown[Math.min(levels.length - 1, this.plain ? level + 1 : level)].push(rock);
      }
      levels.forEach((mesh, level) => {
        const list = shown[level];
        if (mesh.instanceMatrix.count < list.length) {
          mesh.dispose();
          mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(Math.ceil(list.length * 1.4 + 4) * 16), 16);
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        }
        list.forEach((rock, i) => mesh.setMatrixAt(i, poseOf(rock, matrix)));
        mesh.count = list.length;
        mesh.visible = list.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
  }

  /** One node for each rock, all sharing the finest model of their kind, for programs that open an exported world. */
  copies(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [name, { model }] of this.batches) for (const [i, rock] of (this.groups.get(name) ?? []).entries()) {
      const mesh = new THREE.Mesh(model.levels[0], model.material);
      mesh.name = `${name}_${i + 1}`;
      poseOf(rock, mesh.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.updateMatrixWorld(true);
      out.push(mesh);
    }
    return out;
  }

  /** The models stay open for the next world; only what was made for this one goes. */
  dispose() {
    this.gone = true;
    this.removeFromParent();
    for (const { levels } of this.batches.values()) {
      if (!this.plain) (levels[0].material as THREE.Material).dispose();
      for (const mesh of levels) mesh.dispose();
    }
    this.batches.clear();
  }
}

const UP = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3(), turn = new THREE.Quaternion(), lean = new THREE.Quaternion(), at = new THREE.Vector3(), scale = new THREE.Vector3();

function poseOf(rock: Rock, target: THREE.Matrix4): THREE.Matrix4 {
  lean.setFromUnitVectors(UP, way.set(rock.lean[0], 1, rock.lean[1]).normalize());
  return target.compose(at.set(rock.x, rock.y, rock.z), turn.setFromAxisAngle(UP, rock.turn).premultiply(lean), scale.setScalar(rock.size));
}
