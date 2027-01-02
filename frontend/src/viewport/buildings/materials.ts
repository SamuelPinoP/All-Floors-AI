import * as THREE from "three";
import type { SkyState } from "../skyModel";
import type { SurfaceTextures } from "../surfaceTextures";
import { WALL_METAL, WALL_METRES, WALLS, type Wall } from "./wallSurfaces";

/** What is behind a window. The number goes in `Room.mark`. */
export const ROOM = { home: 0, office: 1, shop: 2, neon: 3 } as const;
/** Wall between the edge of a home's room and its window, in metres. Curtains hang there. */
export const HOME_MARGIN = 0.8;

const ROOMS = /* glsl */ `
  uniform vec3 daylight;
  uniform float lamps;
  float some(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
  float inBox(vec2 p, vec2 centre, vec2 reach) { vec2 d = abs(p - centre) - reach; return 1.0 - smoothstep(0.0, 0.015, max(d.x, d.y)); }
  /** The light that comes out of a room towards the eye. A box is traced behind each window, so no room is modelled. */
  vec3 room(vec2 p, vec3 size, vec3 ray, float mark) {
    float kind = floor(mark + 0.0005), s = fract(mark) * 971.0;
    ray.z = max(ray.z, 0.02);
    ray.xy += step(abs(ray.xy), vec2(0.0001)) * 0.0001;
    vec3 far = (step(vec3(0.0), ray) * size - vec3(p, 0.0)) / ray;
    float run = min(far.x, min(far.y, far.z));
    vec3 hit = vec3(p, 0.0) + ray * run;
    bool back = run >= far.z, level = !back && run >= far.y;
    vec3 wall = mix(vec3(0.78, 0.72, 0.62), vec3(0.60, 0.65, 0.66), some(s + 1.0));
    wall = mix(wall, vec3(0.70, 0.52, 0.42), step(0.75, some(s + 2.0)) * 0.7);
    bool work = kind == 1.0, shop = kind == 2.0;
    if (work) wall = vec3(0.72, 0.73, 0.74);
    vec3 look = wall;
    if (level) {
      if (ray.y > 0.0) look = vec3(0.86, 0.85, 0.82);
      else look = work ? vec3(0.30, 0.31, 0.34) : mix(vec3(0.42, 0.28, 0.17), vec3(0.55, 0.42, 0.30), some(floor(hit.x * 7.0) + s)) * (0.9 + 0.1 * step(0.03, fract(hit.x * 7.0)));
    } else if (back) {
      if (shop) {
        float shelf = step(0.08, fract(hit.y * 2.2));
        look = mix(vec3(0.32, 0.22, 0.15), 0.35 + 0.5 * vec3(some(floor(hit.x * 6.0) + floor(hit.y * 2.2) * 17.0 + s), some(floor(hit.x * 6.0) * 3.0 + floor(hit.y * 2.2) * 7.0 + s), some(floor(hit.x * 6.0) * 5.0 + s)), shelf);
      } else {
        vec2 door = vec2(size.x * (some(s + 3.0) > 0.5 ? 0.82 : 0.18), 1.0), frame = vec2(size.x * 0.5, 1.65);
        look = mix(look, vec3(0.34, 0.25, 0.19), inBox(hit.xy, door, vec2(0.45, 1.05)));
        if (!work) {
          look = mix(look, vec3(0.14, 0.11, 0.09), inBox(hit.xy, frame, vec2(0.46, 0.34)));
          look = mix(look, 0.25 + 0.55 * vec3(some(s + 5.0), some(s + 6.0), some(s + 7.0)), inBox(hit.xy, frame, vec2(0.40, 0.28)));
        }
      }
    }
    // Something stands halfway: a sofa and a lamp, desks, or a counter.
    float halfway = size.z * 0.55 / ray.z;
    if (halfway < run) {
      vec2 at = p + ray.xy * halfway;
      float middle = size.x * (0.35 + some(s + 8.0) * 0.3), solid;
      vec3 stuff = 0.22 + 0.42 * vec3(some(s + 9.0), some(s + 10.0), some(s + 11.0));
      if (work || shop) {
        float desk = fract(at.x / 2.1 + some(s + 4.0));
        solid = max(inBox(vec2(desk, at.y), vec2(0.5, 0.36), vec2(0.36, 0.37)), shop ? 0.0 : inBox(vec2(desk, at.y), vec2(0.5, 0.98), vec2(0.13, 0.17)));
        stuff = at.y > 0.76 ? vec3(0.05, 0.06, 0.08) : shop ? vec3(0.50, 0.36, 0.24) : vec3(0.50, 0.47, 0.43);
      } else {
        solid = max(inBox(at, vec2(middle, 0.28), vec2(0.95, 0.24)), inBox(at, vec2(middle, 0.62), vec2(0.88, 0.24)));
        float stand = middle + 1.3;
        solid = max(solid, max(inBox(at, vec2(stand, 0.7), vec2(0.02, 0.7)), inBox(at, vec2(stand, 1.5), vec2(0.20 - (at.y - 1.5) * 0.3, 0.14))));
        if (at.x > middle + 1.0) stuff = at.y > 1.35 ? vec3(0.95, 0.85, 0.66) : vec3(0.12);
      }
      if (solid > 0.5) { hit = vec3(at, size.z * 0.55); look = stuff; }
    }
    vec3 edge = min(hit, size - hit);
    float corner = back ? min(edge.x, edge.y) : level ? edge.x : edge.y;
    look *= mix(0.55, 1.0, smoothstep(0.0, 0.7, corner));
    float share = work ? 0.34 : shop ? 0.96 : kind == 3.0 ? 0.62 : 0.66;
    float on = shop ? 0.35 + lamps * 0.65 : step(some(s + 12.0), share) * smoothstep(some(s + 13.0) * 0.6, some(s + 13.0) * 0.6 + 0.2, lamps);
    vec3 lamp = work ? vec3(0.86, 0.94, 1.0) : mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.80, 0.55), some(s + 14.0));
    if (kind == 3.0) lamp = mix(mix(vec3(1.0, 0.30, 0.72), vec3(0.24, 0.86, 1.0), step(0.5, some(s + 15.0))), lamp, step(0.42, some(s + 16.0)));
    vec3 from = vec3(size.x * 0.5, size.y - 0.3, size.z * 0.45) - hit;
    vec3 bulb = lamp * on * 1.9 / (0.9 + dot(from, from) * 0.30);
    vec3 light = look * (daylight * (0.10 + 0.90 * exp(-hit.z * 0.5)) + bulb);
    if (work && level && ray.y > 0.0) light += lamp * on * 1.4 * inBox(fract(hit.xz / vec2(1.8, 1.5)), vec2(0.5), vec2(0.24, 0.10));
    // Curtains at home, blinds at work.
    vec2 cloth = p + ray.xy * (0.12 / ray.z);
    if (kind == 0.0 || kind == 3.0) {
      float open = some(s + 17.0), wide = size.x - ${(HOME_MARGIN * 2).toFixed(1)}, reach = wide * (open > 0.82 ? 0.5 : open < 0.22 ? 0.0 : 0.12 + open * 0.24);
      float side = min(cloth.x - ${(HOME_MARGIN - 0.12).toFixed(2)}, size.x - ${(HOME_MARGIN - 0.12).toFixed(2)} - cloth.x);
      if (side < reach) {
        float fold = 0.5 + 0.5 * sin(cloth.x * 42.0 + sin(cloth.y * 1.7 + s) * 0.7);
        vec3 fabric = mix(vec3(0.86, 0.82, 0.74), mix(vec3(0.62, 0.36, 0.30), vec3(0.42, 0.52, 0.58), some(s + 18.0)), step(0.55, some(s + 19.0)));
        light = fabric * (0.55 + 0.45 * fold) * (daylight * 1.15 + lamp * on * 0.75);
      }
    } else if (work) {
      float drop = some(s + 20.0 + floor(p.x / 1.5)), low = size.y * (1.0 - max(0.0, drop - 0.45) * 1.3);
      if (cloth.y > low) light = vec3(0.70, 0.71, 0.70) * (0.72 + 0.28 * smoothstep(0.1, 0.4, fract(cloth.y * 18.0))) * (daylight * 1.05 + lamp * on * 0.35);
    }
    return light;
  }
`;

export interface BuildingMaterials {
  walls: THREE.MeshStandardMaterial;
  panes: THREE.MeshStandardMaterial;
  lights: THREE.MeshBasicMaterial;
  clear: THREE.MeshStandardMaterial;
  /** Windows with a room behind them: clear from the front, and a mirror from the side. */
  glass: THREE.MeshStandardMaterial;
  /** The rooms behind the doors, and what stands in them. */
  inside: THREE.MeshStandardMaterial;
  /** Follow the sun, the sky and the lamps. */
  light: (state: SkyState, neon: boolean) => void;
  dispose: () => void;
}

/**
 * What walls are made of. `room` is for rooms: their light comes in through the windows and from their
 * lamps, worked out for each corner when they are built, and only the sun is added to it.
 */
function wallMaterial(textures: SurfaceTextures, room: Record<string, THREE.IUniform> | null): THREE.MeshStandardMaterial {
  const walls = new THREE.MeshStandardMaterial({ metalness: 0 });
  if (room) Object.assign(walls, { defines: { STANDARD: "", INDOORS: "", OWN_WEATHER: "" } });
  walls.onBeforeCompile = (shader) => {
    if (room) {
      Object.assign(shader.uniforms, room);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
        attribute vec2 shine;
        varying vec2 vShine;`).replace("#include <begin_vertex>", `#include <begin_vertex>
        vShine = shine;`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        uniform vec3 daylight;
        uniform float lamps;
        varying vec2 vShine;`).replace("#include <lights_fragment_maps>", `
        // What faces up gets a little more, so bumps still show in shade.
        float roomBump = 1.0 + dot( normal - nonPerturbedNormal, ( viewMatrix * vec4( 0.35, 0.8, 0.45, 0.0 ) ).xyz ) * 0.8;
        irradiance = PI * roomBump * ( daylight * vec3( 1.05, 1.0, 0.93 ) * vShine.x + vec3( 1.0, 0.72, 0.43 ) * ( 0.26 + 0.62 * lamps ) * vShine.y );
        radiance += irradiance * RECIPROCAL_PI * 0.55;`);
    }
    shader.uniforms.wallColour = { value: textures.colour };
    shader.uniforms.wallShape = { value: textures.shape };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 paint;
      varying vec2 vWallAt;
      varying vec3 vPaint;
      flat varying float vWall;`).replace("#include <begin_vertex>", `#include <begin_vertex>
      vWallAt = uv; vPaint = paint.rgb; vWall = paint.a;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
      precision highp sampler2DArray;
      uniform sampler2DArray wallColour, wallShape;
      varying vec2 vWallAt;
      varying vec3 vPaint;
      flat varying float vWall;
      const float WALL_METRES[${WALLS.length}] = float[](${WALL_METRES.map((value) => value.toFixed(2)).join(", ")});
      vec4 wallShaped;
      float wallDice(vec2 at) { return fract(sin(dot(at, vec2(127.1, 311.7))) * 43758.5453); }
      // Dark runs that rain leaves: each starts at a height of its own, as under a sill or a joint, and thins out on its way down.
      float wallRain(vec2 at) {
        float runs = 0.0;
        for (int i = 0; i < 2; i++) {
          vec2 lane = at / vec2(i == 0 ? 0.37 : 0.13, i == 0 ? 5.7 : 3.1) + float(i) * 7.3, own = floor(lane), share = fract(lane);
          float dice = wallDice(own), begins = 0.45 + 0.55 * fract(dice * 17.3), falls = (begins - share.y) / (0.16 + 0.34 * fract(dice * 41.7));
          float wide = smoothstep(0.5, 0.06, abs(share.x - 0.5) * (1.0 + falls * 0.7));
          runs += step(i == 0 ? 0.52 : 0.68, dice) * wide * smoothstep(0.0, 0.05, falls) * (1.0 - smoothstep(0.15, 1.0, falls)) * (i == 0 ? 0.7 : 1.0);
        }
        return min(1.0, runs);
      }
      // Hairline cracks in plaster: the borders between its cells, in some places only and only close by.
      float wallCrack(vec2 at, float patches, float dot2) {
        float close2 = 1.0 - smoothstep(0.004, 0.014, dot2), here = smoothstep(0.015, 0.06, patches) * close2;
        if (here <= 0.0) return 0.0;
        vec2 cell = at / 0.95, own = floor(cell), share = fract(cell);
        float first = 9.0, second = 9.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 spot = vec2(x, y), to = spot + vec2(wallDice(own + spot), wallDice(own + spot + 37.0)) - share;
          float away = dot(to, to);
          if (away < first) { second = first; first = away; } else second = min(second, away);
        }
        return here * (1.0 - smoothstep(0.0, 0.012 + dot2 * 1.5, sqrt(second) - sqrt(first)));
      }`).replace("#include <map_fragment>", `
      int wall = int(vWall + 0.5);
      vec3 wallAt = vec3(vWallAt / WALL_METRES[wall], vWall);
      vec4 wallTone = texture(wallColour, wallAt);
      wallShaped = texture(wallShape, wallAt);
      vec3 tint = vPaint;
      // Joints keep the colour of mortar, whatever the bricks and stones are painted.
      if (wall == 2 || wall == 4) tint = mix(mix(vec3(0.50, 0.47, 0.42), vPaint, 0.25), vPaint, smoothstep(0.08, 0.28, wallTone.a));
      diffuseColor.rgb = tint * wallTone.rgb;
      // How much of the wall one dot of the picture covers. Worked out here, because every dot has to take part in it.
      float wallDot = max(length(dFdx(vWallAt)), length(dFdy(vWallAt)));
      if ((wall >= 1 && wall <= 5 || wall == ${WALLS.indexOf("dressed")})${room ? " && false" : ""}) {
        // Weather: uneven patches, and splashes of soil along the foot of the wall.
        float patches = texture(wallColour, vec3(vWallAt * 0.043, 1.0)).r + texture(wallColour, vec3(vWallAt * vec2(0.17, 0.05) + 0.3, 1.0)).r - 1.92;
        diffuseColor.rgb *= 1.0 + patches * 1.5;
        float rough = texture(wallColour, vec3(vWallAt * 0.31 + 0.6, 1.0)).r - 0.96, foot = smoothstep(1.0, 0.0, vWallAt.y + patches * 3.0 + rough * 2.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.56, 0.47), foot * 0.75);
        // Where it stays damp, just over the ground, something green settles here and there.
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.52, 0.62, 0.36), smoothstep(0.42, 0.04, vWallAt.y + rough * 1.5) * smoothstep(-0.02, 0.05, patches) * 0.7);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.63, 0.58), wallRain(vWallAt + vec2(rough * 0.5, 0.0)) * (wall == 2 || wall == 4 ? 0.35 : 0.62));
        if (wall == 1) diffuseColor.rgb *= 1.0 - 0.5 * wallCrack(vWallAt + (vec2(texture(wallColour, vec3(vWallAt * 0.83, 1.0)).r, texture(wallColour, vec3(vWallAt.yx * 0.71 + 0.4, 1.0)).r) - 0.96) * 2.2, patches + rough, wallDot);
      }
      diffuseColor.rgb *= mix(1.0, wallShaped.a, 0.7);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = wallShaped.b;")
      .replace("#include <metalnessmap_fragment>", `float metalnessFactor = ${Object.entries(WALL_METAL).map(([wall, metal]) => `wall == ${WALLS.indexOf(wall as Wall)} ? ${metal.toFixed(2)} : `).join("")}0.0;`)
      .replace("#include <normal_fragment_maps>", `{
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
        vec2 ux = dFdx(vWallAt), uy = dFdy(vWallAt);
        vec3 qx = cross(normal, px), qy = cross(py, normal);
        vec3 along = qy * ux.x + qx * uy.x, upward = qy * ux.y + qx * uy.y;
        float longest = max(dot(along, along), dot(upward, upward));
        float even = longest > 0.0 ? inversesqrt(longest) : 0.0;
        vec2 bump = (wallShaped.xy * 2.0 - 1.0);
        normal = normalize(normal * sqrt(max(0.05, 1.0 - dot(bump, bump))) + along * even * bump.x + upward * even * bump.y);
      }`);
  };
  walls.customProgramCacheKey = () => (room ? "building-rooms" : "building-walls");
  return walls;
}

export function createBuildingMaterials(textures: SurfaceTextures): BuildingMaterials {
  const uniforms = { daylight: { value: new THREE.Color(0.3, 0.3, 0.3) }, lamps: { value: 0 } };
  const walls = wallMaterial(textures, null), inside = wallMaterial(textures, uniforms);
  const panes = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0 });
  panes.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute vec2 pane;
      attribute vec4 room, coat;
      varying vec2 vPane;
      varying vec3 vPaneRay;
      flat varying vec4 vRoom, vCoat;
      flat varying vec3 vPaneNormal;`).replace("#include <begin_vertex>", `#include <begin_vertex>
      vPane = pane; vRoom = room; vCoat = coat; vPaneNormal = mat3(modelMatrix) * normal; vPaneRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
      varying vec2 vPane;
      varying vec3 vPaneRay;
      flat varying vec4 vRoom, vCoat;
      flat varying vec3 vPaneNormal;
      ${ROOMS}`).replace("#include <normal_fragment_maps>", `
      // Every sheet of glass hangs a little differently and is never quite flat.
      vec2 hang = vec2(some(vRoom.w * 311.0 + floor(vPane.x)), some(vRoom.w * 173.0 + floor(vPane.y))) - 0.5;
      hang = hang * 0.014 + vec2(sin(vPane.y * 2.3 + vRoom.w * 40.0), sin(vPane.x * 2.9 + vRoom.w * 70.0)) * 0.003;
      normal = normalize(normal + vec3(hang, 0.0));`).replace("#include <emissivemap_fragment>", `
      vec3 wayIn = normalize(vPaneRay);
      vec3 across = vec3(vPaneNormal.z, 0.0, -vPaneNormal.x);
      float facing = max(dot(-wayIn, vPaneNormal), 0.0), mirror = mix(0.07, 0.42, vCoat.a);
      mirror += (1.0 - mirror) * pow(1.0 - facing, 5.0);
      totalEmissiveRadiance = room(vPane, vRoom.xyz, vec3(dot(wayIn, across), wayIn.y, facing), vRoom.w)
        * mix(vec3(0.92, 0.95, 0.94), vCoat.rgb, vCoat.a * 0.8) * (1.0 - mirror);`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
      material.specularColor = material.specularColorBlended = mix(vec3(0.07), vCoat.rgb * 0.62, vCoat.a);`);
  };
  panes.customProgramCacheKey = () => "building-panes";

  const lights = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const clear = new THREE.MeshStandardMaterial({
    color: "#cfe0dd", roughness: 0.05, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide,
  });
  // What the glass mirrors is added to what is behind it, of which it takes only a little.
  const glass = new THREE.MeshStandardMaterial({ color: "#0b0e0d", roughness: 0.04, transparent: true, opacity: 0.07, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
  glass.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <premultiplied_alpha_fragment>", ""); };
  glass.customProgramCacheKey = () => "building-glass";
  return {
    walls, panes, lights, clear, glass, inside,
    light(state, neon) {
      const average = (i: number) => (state.zenith[i] * 0.45 + state.horizon[i] * 0.55) * state.skyIntensity * 0.30 + state.light[i] * state.lightIntensity * 0.045 * (1 - state.night);
      uniforms.daylight.value.setRGB(average(0), average(1), average(2));
      uniforms.lamps.value = state.lamps;
      lights.color.setScalar(THREE.MathUtils.lerp(0.55, neon ? 2.6 : 2.2, state.lamps));
    },
    dispose() { for (const material of [walls, panes, lights, clear, glass, inside]) material.dispose(); },
  };
}
