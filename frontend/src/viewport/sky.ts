import * as THREE from "three";
import type { Preview } from "../types";

export function createSkyMaterial(lighting: Preview["lighting"]): THREE.ShaderMaterial {
  const night = lighting.time_of_day === "night";
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      top: { value: new THREE.Color(lighting.sky_top) },
      horizon: { value: night
        ? new THREE.Color(lighting.sky_horizon).lerp(new THREE.Color("#72577d"), 0.28)
        : new THREE.Color(lighting.sky_horizon) },
      sunColor: { value: new THREE.Color(lighting.sun) },
      sunDirection: { value: new THREE.Vector3(...lighting.direction).normalize() },
      cloudAmount: { value: night ? 0.3 : lighting.weather === "overcast" || lighting.weather === "rain" ? 0.8 : 0.38 },
      night: { value: night ? 1 : 0 },
      cloudTime: { value: 0 },
      cloudWind: { value: new THREE.Vector2(0.82, 0.57) },
    },
    vertexShader: `
      varying vec3 worldPosition;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        worldPosition = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform vec3 top, horizon, sunColor, sunDirection;
      uniform float cloudAmount, night, cloudTime;
      uniform vec2 cloudWind;
      varying vec3 worldPosition;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                   mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
      }
      float clouds(vec2 p) {
        float n = 0.0, a = 0.5;
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          n += a * noise(p);
          p = turn * p * 2.03 + 13.1;
          a *= 0.5;
        }
        return n;
      }
      void main() {
        vec3 ray = normalize(worldPosition - cameraPosition);
        float altitude = max(ray.y, 0.0);
        vec3 col = mix(horizon, top, pow(smoothstep(0.0, 0.8, altitude), 0.65));
        float sun = max(dot(ray, sunDirection), 0.0);
        col += sunColor * (pow(sun, 18.0) * 0.16 + pow(sun, 180.0) * 0.32);
        col = mix(col, sunColor * 1.7, smoothstep(0.9994, 0.9998, sun) * (1.0 - night));
        vec2 p = ray.xz / max(altitude + 0.13, 0.13) * 2.3;
        float cloud = smoothstep(0.49, 0.76, clouds(p + cloudWind * cloudTime * 0.008));
        cloud *= smoothstep(0.025, 0.22, altitude) * cloudAmount;
        vec3 cloudColor = mix(horizon, vec3(0.95, 0.94, 0.90), 0.55 * (1.0 - night));
        col = mix(col, cloudColor + sunColor * pow(sun, 8.0) * 0.15, cloud);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}
