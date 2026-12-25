import * as THREE from "three";
import { Mirror } from "./waters/mirror";

/** What water and wet streets need to show the picture of what stands on them. */
export function createMirrorUniforms() {
  return {
    mirrorPicture: { value: null as THREE.Texture | null },
    mirrorMatrix: { value: new THREE.Matrix4() },
    /** The height the picture was made for, and how strongly it shows. */
    mirrorPlane: { value: new THREE.Vector2(0, 0) },
  };
}
export type MirrorUniforms = ReturnType<typeof createMirrorUniforms>;

/** A surface that could mirror the land: its height, and how far it is from the viewer on the ground. */
export interface Shiny { level: number; away: number }

/** One mirrored picture per frame, for the shiny surface nearest to the viewer. */
export class Reflections {
  readonly uniforms = createMirrorUniforms();
  private mirror: Mirror | null;

  /** `scale` is the size of the picture next to the screen, or 0 for no picture at all. */
  constructor(private renderer: THREE.WebGLRenderer, scale: number) { this.mirror = scale > 0 ? new Mirror(scale) : null; }

  /** Whether the last picture had a mirrored one in it. */
  get on(): boolean { return this.uniforms.mirrorPlane.value.y > 0; }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, surfaces: (Shiny | null)[], hidden: THREE.Object3D[]) {
    const { mirrorPlane, mirrorPicture, mirrorMatrix } = this.uniforms;
    let nearest: Shiny | null = null;
    for (const surface of surfaces) if (surface && surface.level < camera.position.y - 0.05 && surface.away < (nearest?.away ?? Infinity)) nearest = surface;
    if (!this.mirror || !nearest) { mirrorPlane.value.y = 0; return; }
    this.mirror.render(this.renderer, scene, camera, nearest.level, hidden);
    mirrorPicture.value = this.mirror.target.texture;
    mirrorMatrix.value.copy(this.mirror.matrix);
    mirrorPlane.value.set(nearest.level, 1);
  }

  dispose() { this.mirror?.dispose(); }
}

/**
 * For materials of streets and paving: `wetStreet` lays a film of water over a lit surface. It
 * needs `gloss` from 0, dry, to 1, a puddle. Lights are drawn out towards the viewer, as rough
 * wet ground does.
 */
export const WET_GLSL = `
  uniform sampler2D mirrorPicture;
  uniform mat4 mirrorMatrix;
  uniform vec2 mirrorPlane;
  vec3 wetStreet(vec3 lit, vec3 sky, vec3 at, vec3 up, float gloss) {
    vec3 ray = at - cameraPosition;
    float away = length(ray), facing = clamp(dot(-ray / away, up), 0.0, 1.0);
    float shine = (0.03 + 0.97 * pow(1.0 - facing, 5.0)) * gloss;
    if (shine < 0.004) return lit;
    float same = mirrorPlane.y * smoothstep(1.4, 0.3, abs(at.y - mirrorPlane.x));
    vec3 above = sky;
    if (same > 0.0) {
      vec4 seen = mirrorMatrix * vec4(at, 1.0);
      vec2 spot = seen.xy / seen.w + up.xz * vec2(0.05, 0.10);
      float smear = mix(0.050, 0.004, smoothstep(0.55, 1.0, gloss));
      vec3 sum = vec3(0.0);
      float weight = 0.0, jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      for (int i = -3; i <= 3; i++) {
        float k = (float(i) + jitter) / 3.0, w = exp(-k * k * 2.2);
        // One bright pixel may not become a bright spot.
        sum += min(texture2D(mirrorPicture, clamp(spot + vec2(k * smear * 0.12, k * smear), 0.002, 0.998)).rgb, vec3(6.0)) * w;
        weight += w;
      }
      above = mix(above, sum / weight, same);
    }
    return mix(lit, above, shine);
  }`;
