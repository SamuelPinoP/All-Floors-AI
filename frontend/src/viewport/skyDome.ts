import * as THREE from "three";
import type { SkyState } from "./skyModel";
import { CLOUDS_GLSL, createCloudUniforms } from "./clouds";
import { HAZE_SUN } from "./worldShading";

const colour = () => ({ value: new THREE.Vector3() });

export function createSkyUniforms() {
  return {
    zenith: colour(), horizon: colour(), glow: colour(), haze: colour(), light: colour(), sunlight: colour(),
    sunDirection: colour(), moonDirection: colour(), lightDirection: colour(),
    night: { value: 0 }, cloud: { value: 0.3 }, rain: { value: 0 }, flash: { value: 0 },
    cloudTime: { value: 0 }, cloudWind: { value: new THREE.Vector2(0.82, 0.57) },
    ...createCloudUniforms(),
  };
}
export type SkyUniforms = ReturnType<typeof createSkyUniforms>;

export function applySky(uniforms: SkyUniforms, state: SkyState) {
  for (const key of ["zenith", "horizon", "glow", "haze", "light", "sunDirection", "moonDirection", "lightDirection"] as const) {
    uniforms[key].value.fromArray(state[key]);
  }
  uniforms.sunlight.value.fromArray(state.light).multiplyScalar(state.lightIntensity);
  uniforms.night.value = state.night;
  uniforms.cloud.value = state.cloud;
  uniforms.rain.value = state.rain;
}

/** With `deep`, clouds come from clouds.ts. Without, they are a flat layer drawn here. */
export function createSkyDomeMaterial(uniforms: SkyUniforms, detailed: boolean, deep = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    defines: { HAZE_SUN: HAZE_SUN.toFixed(3), CLOUD_STEPS: detailed ? 5 : 3, ...(detailed ? { DETAILED: "" } : {}), ...(deep ? { DEEP_CLOUDS: "" } : {}) },
    vertexShader: `
      varying vec3 skyRay;
      void main() {
        skyRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        // As far as anything can be, so only the sky that shows gets drawn.
        gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: `
      uniform vec3 zenith, horizon, glow, haze, light, sunlight, sunDirection, moonDirection, lightDirection;
      uniform float night, cloud, rain, cloudTime, flash;
      uniform vec2 cloudWind;
      varying vec3 skyRay;
      #ifdef DEEP_CLOUDS
        ${CLOUDS_GLSL}
      #endif
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float hash3(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float puffs(vec2 p) {
        float sum = 0.0, amplitude = 0.55;
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        for (int i = 0; i < CLOUD_STEPS; i++) {
          sum += amplitude * noise(p);
          p = turn * p * 2.07 + 13.1;
          amplitude *= 0.48;
        }
        return sum;
      }
      float greyness(float c) { return smoothstep(0.45, 0.95, c); }
      float cover(vec2 p) {
        float wide = noise(p * 0.32 + 4.0);
        float limit = mix(0.80, 0.24, cloud);
        return smoothstep(limit, limit + 0.30, puffs(p) * 0.86 + (wide - 0.5) * 0.42);
      }
      void main() {
        vec3 ray = normalize(skyRay);
        float up = max(ray.y, 0.0), toSun = max(dot(ray, sunDirection), 0.0);
        float side = dot(ray.xz, sunDirection.xz) / max(length(ray.xz) * length(sunDirection.xz), 1e-4) * 0.5 + 0.5;
        vec3 sky = mix(horizon, zenith, 1.0 - exp(-up * 3.6));
        sky += glow * (exp(-up * 4.5) * side * side * 0.6 + pow(toSun, 10.0) * 0.35);
        float day = 1.0 - night;

        // The night sky: stars, a faint river of them, and the moon.
        if (night > 0.01) {
          vec3 cell = ray * 260.0, id = floor(cell);
          float star = hash3(id);
          float spark = smoothstep(0.42, 0.0, length(fract(cell) - 0.5)) * step(0.9935, star);
          float river = exp(-pow(dot(ray, normalize(vec3(0.45, 0.42, -0.78))) * 3.2, 2.0));
          float twinkle = 0.72 + 0.28 * sin(cloudTime * 2.2 + star * 900.0);
          vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.88, 0.72), fract(star * 917.0));
          sky += tint * spark * twinkle * night * smoothstep(0.02, 0.22, ray.y) * (0.5 + fract(star * 311.0) * 1.8);
          sky += vec3(0.10, 0.12, 0.19) * river * night * smoothstep(0.05, 0.4, ray.y) * (0.35 + 0.65 * noise(ray.xz * 9.0 + ray.y * 5.0));
          vec3 east = normalize(cross(moonDirection, vec3(0.0, 1.0, 0.0))), north = cross(east, moonDirection);
          vec2 disc = vec2(dot(ray, east), dot(ray, north)) / 0.026;
          float toMoon = dot(ray, moonDirection), size = length(disc);
          float seas = 0.72 + 0.28 * smoothstep(0.35, 0.65, noise(disc * 2.3 + 7.0));
          float lit = smoothstep(-0.55, 0.25, disc.x * 0.8 + disc.y * 0.3 + sqrt(max(0.0, 1.0 - size * size)) * 0.7);
          sky = mix(sky, vec3(1.9, 1.95, 2.0) * seas * (0.12 + 0.88 * lit), smoothstep(1.0, 0.94, size) * step(0.0, toMoon) * night);
          sky += vec3(0.30, 0.36, 0.50) * (pow(max(toMoon, 0.0), 420.0) * 0.55 + pow(max(toMoon, 0.0), 30.0) * 0.10) * night;
        }

        float disc = smoothstep(0.99985, 0.99994, toSun) * (1.0 - smoothstep(0.55, 0.9, cloud));
        sky += light * (disc * 26.0 + pow(toSun, 900.0) * 1.6) * day * smoothstep(-0.02, 0.02, ray.y);

        #ifdef DEEP_CLOUDS
          float above = smoothstep(0.015, 0.20, ray.y);
          vec4 clouds = cloudsAt(ray);
          vec2 q = ray.xz / (ray.y + 0.16) + cloudWind * cloudTime * 0.002;
          float streaks = puffs(vec2(q.x * 0.5 + q.y * 0.2, q.y * 1.5 - q.x * 0.3) * 0.9 + 31.0) * noise(q * 0.7 + 5.0);
          sky += light * smoothstep(0.22, 0.62, streaks) * 0.12 * above * mix(1.0, 0.2, night) * (1.0 - greyness(cloud));
          sky = sky * clouds.a + clouds.rgb;
        #else
        // Clouds on a flat layer, shaded by how much cloud lies between them and the light.
        float veil = smoothstep(0.015, 0.20, ray.y);
        if (veil > 0.0) {
          vec2 p = ray.xz / (ray.y + 0.09) * 1.15 + cloudWind * cloudTime * 0.006;
          float amount = cover(p);
          vec2 toward = lightDirection.xz / (abs(lightDirection.y) + 0.35) * 0.16;
          float shade = cover(p + toward);
          #ifdef DETAILED
            shade = shade * 0.6 + cover(p + toward * 2.4) * 0.4;
          #endif
          float bright = exp(-shade * 1.55);
          float rim = pow(max(dot(ray, lightDirection), 0.0), 7.0) * (1.0 - amount) * 1.2;
          float grey = greyness(cloud);
          vec3 ambient = mix(horizon, zenith, 0.45) * mix(1.02, 0.86, grey);
          vec3 lit = light * mix(0.62, 0.05, night) * (1.0 - grey * 0.78) * (bright + rim) + glow * bright * 0.18;
          vec3 body = ambient * mix(0.94, 0.62, shade * amount) + lit;
          sky = mix(sky, body, amount * veil * mix(0.94, 0.55, night));
          // Thin streaks far above.
          float streak = puffs(vec2(p.x * 0.35 + p.y * 0.12, p.y * 1.7) * 0.8 + 31.0);
          sky += light * smoothstep(0.52, 0.86, streak) * 0.10 * veil * (1.0 - amount) * mix(1.0, 0.2, night) * (1.0 - grey);
        }
        #endif
        // The same haze that covers far ground, so the two meet without a line.
        vec3 far = haze + sunlight * pow(max(dot(ray, lightDirection), 0.0), 4.0) * HAZE_SUN;
        sky = mix(far, sky, smoothstep(-0.01, 0.085, ray.y));
        // Lightning lights the clouds from inside, brighter in some than in others.
        sky += vec3(0.62, 0.70, 0.95) * flash * (0.22 + 0.85 * noise(ray.xz * 2.2 + 3.0) * smoothstep(0.0, 0.3, ray.y));
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
