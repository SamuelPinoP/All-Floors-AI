import * as THREE from "three";
import type { SkyState } from "../skyModel";

/** The light of the world that every effect shares, and the picture behind it when there is one. */
export interface Around {
  /** Everything that was drawn before the effects, and how far away it is. Null when effects are drawn straight to the screen. */
  picture: { value: THREE.Texture | null };
  depth: { value: THREE.Texture | null };
  screen: { value: THREE.Vector2 };
  unproject: { value: THREE.Matrix4 };
  sunWay: { value: THREE.Vector3 };
  sunLight: { value: THREE.Color };
  skyLight: { value: THREE.Color };
  sky: { value: THREE.Texture | null };
  skyPower: { value: number };
  /** Up to two lights that the effects themselves give: where, and their colour. */
  glowAt: { value: THREE.Vector3[] };
  glowLight: { value: THREE.Color[] };
  /** Light that falls on everything there is, as from lightning. */
  flare: { value: THREE.Color };
  time: { value: number };
}

export const around = (): Around => ({
  picture: { value: null }, depth: { value: null }, screen: { value: new THREE.Vector2(1, 1) }, unproject: { value: new THREE.Matrix4() },
  sunWay: { value: new THREE.Vector3(0, 1, 0) }, sunLight: { value: new THREE.Color(1, 1, 1) }, skyLight: { value: new THREE.Color(0.3, 0.4, 0.5) },
  sky: { value: null }, skyPower: { value: 1 }, glowAt: { value: [new THREE.Vector3(), new THREE.Vector3()] }, glowLight: { value: [new THREE.Color(0), new THREE.Color(0)] }, flare: { value: new THREE.Color(0) },
  time: { value: 0 },
});

/** Takes over the sun and the sky of the world as they are now. */
export function takeLight(light: Around, sky: SkyState, picture: THREE.Texture | null) {
  light.sunWay.value.set(...sky.lightDirection).normalize();
  light.sunLight.value.setRGB(...sky.light).multiplyScalar(sky.lightIntensity);
  light.skyLight.value.setRGB(...sky.zenith).lerp(new THREE.Color(...sky.haze), 0.45).multiplyScalar(sky.skyIntensity * 0.62);
  light.sky.value = picture;
  light.skyPower.value = sky.skyIntensity;
}

/** What every effect's shader starts with. */
export const AROUND = `
  uniform sampler2D picture, depth;
  uniform vec2 screen;
  uniform mat4 unproject;
  uniform vec3 sunWay, sunLight, skyLight;
  uniform float skyPower, time;
  uniform vec3 glowAt[2], glowLight[2];
  float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  /** The light of something that glows with heat, from 0, cold, to 1, white. */
  vec3 burning(float heat) {
    heat = clamp(heat, 0.0, 1.0);
    return vec3(2.5, 0.36, 0.02) * pow(heat, 1.5) + vec3(3.4, 1.55, 0.13) * pow(heat, 4.0) + vec3(0.8, 1.7, 1.5) * pow(heat, 12.0);
  }
  /** Metres from the eye to what was drawn at a place on the screen. */
  float farAt(vec2 uv) { vec4 p = unproject * vec4(vec3(uv, texture2D(depth, uv).x) * 2.0 - 1.0, 1.0); return -p.z / p.w; }
`;

/** How many levels the sky's own picture has, from sharp to soft. Since three.js 0.188 the sky is a cube with a level for each roughness. */
export function skyDefines(sky: THREE.Texture | null): Record<string, string> {
  const levels = sky?.mipmaps?.length || 8;
  return { SKY_MAX_LOD: `${(levels - 1).toFixed(1)}` };
}

/** Reads the sky along a way, as sharp as glass of this roughness sees it: three.js's own roughnessToMip. */
export const SKY_LOOKUP = /* glsl */ `
  uniform samplerCube envMap;
  vec4 textureCubeUV(samplerCube sky, vec3 way, float rough) {
    float r = clamp(rough, 0.0, 1.0);
    return textureLod(sky, way, SKY_MAX_LOD * r * (2.0 - r));
  }
`;
