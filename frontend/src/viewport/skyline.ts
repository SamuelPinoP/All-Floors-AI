import * as THREE from "three";
import type { Preview } from "../types";
import { dice } from "./buildings/plan";
import type { SkyState } from "./skyModel";

/** Metres from one far tower to the next. */
const BLOCK = 78;

export interface FarTower { x: number; y: number; z: number; w: number; d: number; h: number }

/**
 * Where the city goes on beyond the ground you can edit. It is scenery, like the hills around
 * other worlds: it can't be picked and isn't exported. Only a city of neon has one.
 */
export function farCity(preview: Pick<Preview, "theme" | "terrain" | "objects" | "water">, heightAt: (x: number, z: number) => number): FarTower[] {
  const homes = preview.objects.filter((object) => object.kind === "building").length;
  if (preview.theme !== "cyberpunk" || homes < 6) return [];
  const half = preview.terrain.size_m / 2, reach = half * 3.4, roll = dice(preview.terrain.seed ?? 1), towers: FarTower[] = [];
  const sea = preview.water.visible ? preview.water.level_m + 1 : -Infinity;
  for (let gz = -reach; gz <= reach; gz += BLOCK) for (let gx = -reach; gx <= reach; gx += BLOCK) {
    // Roll for every spot, so one that is left out doesn't move the others.
    const x = gx + roll.range(-0.16, 0.16) * BLOCK, z = gz + roll.range(-0.16, 0.16) * BLOCK, tall = roll.roll() ** 2.6, w = roll.range(18, 40), d = roll.range(18, 40), skip = roll.chance(0.16);
    const out = Math.max(Math.abs(x), Math.abs(z)) - half;
    if (skip || out < 30 || Math.hypot(x, z) > reach) continue;
    const y = heightAt(x, z), steep = Math.max(Math.abs(heightAt(x + 25, z) - y), Math.abs(heightAt(x, z + 25) - y));
    if (y < sea || steep > 7) continue;
    // A few crowded quarters, and lower houses between them and near the edge.
    const quarter = 0.5 + 0.5 * Math.sin(x * 0.0041 + 1.7) * Math.cos(z * 0.0036 - 0.6);
    towers.push({ x, y: y - 3, z, w, d, h: 14 + (22 + 170 * quarter) * (0.25 + tall) * THREE.MathUtils.smoothstep(out, -40, 220) });
  }
  return towers;
}

/** Thousands of windows on plain boxes, all in one draw call. */
export class Skyline {
  readonly mesh: THREE.InstancedMesh;
  private lamps = { value: 0 };

  constructor(towers: FarTower[]) {
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), sizes = new Float32Array(towers.length * 4), matrix = new THREE.Matrix4();
    const material = new THREE.MeshStandardMaterial({ color: "#1c2028", roughness: 0.55, metalness: 0.1 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.lamps = this.lamps;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
        attribute vec4 tower;
        varying vec3 vFacade;
        flat varying vec4 vTower;
        flat varying vec3 vSide;`).replace("#include <begin_vertex>", `#include <begin_vertex>
        vFacade = position * vec3(tower.x, tower.z, tower.y); vTower = tower; vSide = normal;`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        uniform float lamps;
        varying vec3 vFacade;
        flat varying vec4 vTower;
        flat varying vec3 vSide;
        float farDice(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (abs(vSide.y) < 0.5) {
          vec2 wall = vec2(abs(vSide.x) > 0.5 ? vFacade.z : vFacade.x, vFacade.y), pitch = vec2(3.4, 3.5), cell = floor(wall / pitch), in01 = fract(wall / pitch);
          float side = dot(vSide, vec3(1.0, 0.0, 2.0)), own = farDice(vec3(cell + side * 17.0, vTower.w));
          vec2 soft = fwidth(wall) / pitch, edge = smoothstep(vec2(0.16) - soft, vec2(0.16) + soft, in01) * smoothstep(vec2(0.16) - soft, vec2(0.16) + soft, 1.0 - in01);
          float far = clamp(max(soft.x, soft.y) * 1.4 - 0.35, 0.0, 1.0), share = 0.18 + 0.38 * farDice(vec3(vTower.w, 3.0, floor(cell.y / 7.0)));
          vec3 warm = vec3(1.0, 0.72, 0.42), cool = vec3(0.45, 0.85, 1.0), pink = vec3(1.0, 0.30, 0.72);
          float mood = farDice(vec3(vTower.w, 9.0, 1.0)), tone = farDice(vec3(cell.yx, vTower.w + 5.0));
          vec3 lamp = tone < 0.55 ? warm : tone < 0.8 ? cool : pink;
          float lit = step(own, share) * edge.x * edge.y * (0.45 + 0.75 * farDice(vec3(cell, vTower.w + 2.0)));
          // Where windows are smaller than a pixel, their average keeps the wall from flickering.
          vec3 shine = mix(lamp * lit, mix(warm, mix(cool, pink, 0.5), 0.45) * share * 0.36, far);
          // Some towers carry a line of light down their corners or round their top.
          vec2 rim = vec2(0.5 * (abs(vSide.x) > 0.5 ? vTower.y : vTower.x) - abs(wall.x), vTower.z - wall.y);
          float line = mood < 0.34 ? smoothstep(0.9, 0.5, rim.x) : mood < 0.6 ? smoothstep(1.4, 1.0, abs(rim.y - 2.0)) : 0.0;
          shine += (mood < 0.17 || mood > 0.45 ? pink : cool) * line * 1.7;
          totalEmissiveRadiance += shine * lamps * 1.15;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.14, 0.18), edge.x * edge.y * (1.0 - far) * 0.7);
        } else if (vSide.y > 0.5) {
          float beacon = smoothstep(1.3, 0.9, length(vFacade.xz)) * step(95.0, vTower.z);
          totalEmissiveRadiance += vec3(2.4, 0.12, 0.08) * beacon * lamps;
        }`);
    };
    material.customProgramCacheKey = () => "skyline";
    this.mesh = new THREE.InstancedMesh(box, material, towers.length);
    towers.forEach(({ x, y, z, w, d, h }, i) => {
      this.mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z));
      sizes.set([w, d, h, i % 997 + 1], i * 4);
    });
    box.setAttribute("tower", new THREE.InstancedBufferAttribute(sizes, 4));
    this.mesh.computeBoundingSphere();
  }

  light(state: SkyState) { this.lamps.value = state.lamps; }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
