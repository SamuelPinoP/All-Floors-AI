import * as THREE from "three";
import type { WaterFeature } from "../../types";
import type { WaterUniforms } from "./surface";

const GRAVITY = 9.8;
type Ground = (x: number, z: number) => number;

/** Where water that leaves `from` is after a share `t` of its way to `to`: it goes on at the same pace and falls ever faster. */
export function fallPoint(from: number[], to: number[], t: number): [number, number, number] {
  const drop = from[1] - to[1];
  // On gentle stretches it runs instead of falling.
  const free = THREE.MathUtils.smoothstep(drop / (Math.hypot(to[0] - from[0], to[2] - from[2]) || 0.01), 0.35, 1.1);
  return [from[0] + (to[0] - from[0]) * t, from[1] - drop * THREE.MathUtils.lerp(t, t * t, free), from[2] + (to[2] - from[2]) * t];
}

/**
 * A waterfall as two torn sheets, one a little behind the other.
 *
 * `fall` holds where a point is across the water (-1 to 1), metres across, how many seconds the water has been
 * falling there, and which sheet it is, with how far down the point is as its fraction. The surface moves with those seconds, so it stretches as real water does.
 */
export function fallGeometry(feature: Pick<WaterFeature, "points" | "width">, ground: Ground | null): THREE.BufferGeometry {
  const positions: number[] = [], fall: number[] = [], index: number[] = [], { points, width } = feature;
  const columns = 14, rows: { p: [number, number, number]; way: [number, number]; time: number }[] = [];
  let time = 0;
  for (let k = 1; k < points.length; k++) {
    const from = points[k - 1], to = points[k], flat = Math.hypot(to[0] - from[0], to[2] - from[2]), way: [number, number] = flat > 0.01 ? [(to[0] - from[0]) / flat, (to[2] - from[2]) / flat] : rows.at(-1)?.way ?? [0, 1];
    const steps = Math.max(4, Math.min(40, Math.round(Math.hypot(flat, to[1] - from[1]) / 0.8))), lasts = Math.max(Math.sqrt(2 * Math.max(0, from[1] - to[1]) / GRAVITY), flat / 4);
    for (let i = k > 1 ? 1 : 0; i <= steps; i++) rows.push({ p: fallPoint(from, to, i / steps), way, time: time + lasts * i / steps });
    time += lasts;
  }
  for (const sheet of [0, 1]) {
    const first = positions.length / 3;
    rows.forEach(({ p, way, time: at }, i) => {
      const t = i / (rows.length - 1);
      for (let j = 0; j <= columns; j++) {
        const u = j / columns * 2 - 1;
        // The middle is thickest, so it stands out furthest. Air pulls the edges in a little on the way down.
        const across = u * width / 2 * (1 - 0.12 * Math.sin(Math.PI * t)) * (1 + 0.16 * t * t), out = (0.35 * (1 - u * u) - sheet * 0.45) * Math.min(1, t * 6);
        const x = p[0] - way[1] * across + way[0] * out, z = p[2] + way[0] * across + way[1] * out;
        positions.push(x, Math.max(p[1], ground ? ground(x, z) + 0.12 + (1 - sheet) * 0.1 : -Infinity), z);
        fall.push(u, across, at, sheet + t * 0.999);
      }
      if (i) for (let j = 0; j < columns; j++) {
        const a = first + (i - 1) * (columns + 1) + j, b = a + columns + 1;
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("fall", new THREE.Float32BufferAttribute(fall, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Strands of water that whiten as they fall, with ragged edges and light between them. */
export function createFallMaterial(feature: WaterFeature, shared: WaterUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: feature.color, roughness: 0.55, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  // For an exported world, which has no shader.
  material.opacity = 0.8;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { waterTime: shared.waterTime, wavePicture: shared.wavePicture, fallStyle: { value: new THREE.Vector3(feature.speed, feature.foam, feature.opacity) } });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 fall;
      varying vec4 vFall;`).replace("#include <begin_vertex>", "#include <begin_vertex>\n      vFall = fall;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
      uniform float waterTime;
      uniform vec3 fallStyle;
      uniform sampler2D wavePicture;
      varying vec4 vFall;
      vec2 strand;`).replace("#include <map_fragment>", `
      {
        // What left the edge at one moment stays together, so the pattern is laid out in seconds and stretches as it falls.
        float at = vFall.z - waterTime * fallStyle.x, sheet = floor(vFall.w + 0.0005), down = fract(vFall.w), seed = sheet * 0.37;
        vec4 broad = texture2D(wavePicture, vec2(vFall.y / 9.0 + seed, at * 0.16)), fine = texture2D(wavePicture, vec2(vFall.y / 2.7 + seed, at * 0.31 + 0.2));
        vec4 thread = texture2D(wavePicture, vec2(vFall.y / 0.9 + seed, at * 0.45 + 0.6));
        strand = (broad.xy + fine.xy * 1.4 + thread.xy - 1.7) * 1.1;
        float body = broad.z * 0.42 + fine.z * 0.34 + thread.z * 0.24;
        // Smooth and clear where it goes over the edge, white and torn further down.
        float age = smoothstep(0.05, 0.75, vFall.z), white = clamp(age * (0.55 + fallStyle.y * 0.5) + (body - 0.5) * 1.5 * age, 0.0, 1.0);
        float edge = pow(abs(vFall.x), 2.5) * mix(0.35, 0.95, age) + sheet * 0.14;
        float cover = smoothstep(0.18 + edge * 0.55, 0.52 + edge * 0.6, body + 0.22 - age * 0.10);
        // It starts thin and goes under in its own spray, never at a straight line.
        cover *= smoothstep(0.0, 0.05, down) * smoothstep(1.0, 0.90, down + (body - 0.5) * 0.12);
        cover *= smoothstep(1.0, 0.93, abs(vFall.x) + (fine.z - 0.5) * 0.12);
        vec3 deep = diffuseColor.rgb * 1.15, pale = mix(vec3(0.62, 0.74, 0.79), vec3(0.95, 0.975, 0.985), smoothstep(0.35, 0.72, body));
        diffuseColor.rgb = mix(deep, pale, white);
        diffuseColor.a = cover * mix(0.45 + 0.4 * fallStyle.z, 0.94, white) * (1.0 - 0.25 * sheet);
        if (diffuseColor.a < 0.01) discard;
      }`)
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + vec3(strand.x, strand.y * 0.35, 0.0));");
  };
  material.customProgramCacheKey = () => "waterfall";
  return material;
}

/** Soft clouds of drops that rise where the water lands. */
export function createMist(feature: WaterFeature, shared: WaterUniforms): THREE.Points | null {
  const count = Math.round(feature.splash * 46), [x, y, z] = feature.points[feature.points.length - 1], drop = Math.min(30, Math.max(1, feature.points[0][1] - y));
  if (!count) return null;
  const position = new Float32Array(count * 3), puff = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const angle = i * 2.399963, away = Math.sqrt((i + 0.5) / count) * feature.width * 0.62, big = (i * 0.618) % 1;
    position.set([x + Math.cos(angle) * away, y + 0.6, z + Math.sin(angle) * away], i * 3);
    // When it starts, how long it lasts, how wide it gets and which way it drifts.
    puff.set([(i * 0.7548) % 1, 2.2 + big * 2.6, feature.width * (0.28 + big * 0.42), angle], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("puff", new THREE.BufferAttribute(puff, 4));
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += drop + feature.width;
  const material = new THREE.PointsMaterial({ color: "#e9f3f5", size: 1, transparent: true, opacity: 0.45, depthWrite: false, sizeAttenuation: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { waterTime: shared.waterTime, mistRise: { value: 1.2 + Math.sqrt(drop) * 0.5 } });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 puff;
      uniform float waterTime, mistRise;
      varying float vPuff;`).replace("#include <begin_vertex>", `
      vPuff = fract(waterTime / puff.y + puff.x);
      vec3 transformed = position + vec3(cos(puff.w), 0.0, sin(puff.w)) * vPuff * puff.z * 0.7;
      transformed.y += mistRise * sqrt(vPuff) * (0.5 + puff.z * 0.25);`)
      .replace("gl_PointSize = size;", "gl_PointSize = size * puff.z * (0.45 + 0.75 * vPuff);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\n      varying float vPuff;").replace("#include <map_particle_fragment>", `
      float mistAway = length(gl_PointCoord - 0.5) * 2.0;
      diffuseColor.a *= pow(max(0.0, 1.0 - mistAway), 1.5) * sin(vPuff * 3.14159) * 1.6;
      if (diffuseColor.a < 0.004) discard;`);
  };
  material.customProgramCacheKey = () => "mist";
  const mist = new THREE.Points(geometry, material);
  mist.renderOrder = 3;
  return mist;
}
