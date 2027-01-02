import * as THREE from "three";
import type { SkyState } from "../skyModel";

/** How far one sees under water, as haze for each metre. */
const THICK = 0.085;
/** What water does to white light over a few metres. */
const DEEP: readonly number[] = [0.030, 0.150, 0.185], BRIGHT: readonly number[] = [0.13, 0.42, 0.46];

/** How the water looks from inside, at a depth in metres: the colour far ahead, the colour above, and how thick it is. */
export function waterLight({ haze, night }: Pick<SkyState, "haze" | "night">, depth: number): { far: number[]; above: number[]; density: number } {
  const day = Math.min(1.1, (haze[0] * 0.3 + haze[1] * 0.5 + haze[2] * 0.2) * 1.25) + 0.02, dim = Math.exp(-Math.max(0, depth) * 0.055);
  const lit = (colour: readonly number[]) => colour.map((part, i) => part * day * dim * (1 - night * 0.35) * (i ? 1 : 0.9));
  return { far: lit(DEEP), above: lit(BRIGHT), density: THICK };
}

/** What is behind everything under water, in place of the sky. */
export class Below {
  private readonly uniforms = { far: { value: new THREE.Color() }, above: { value: new THREE.Color() } };
  readonly mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.uniforms,
    vertexShader: "varying vec3 vWay; void main() { vWay = position; vec4 at = projectionMatrix * vec4(mat3(viewMatrix) * position * 10.0, 1.0); gl_Position = at.xyww; }",
    fragmentShader: `
      uniform vec3 far, above;
      varying vec3 vWay;
      void main() {
        float up = normalize(vWay).y;
        vec3 colour = mix(far, above, smoothstep(0.05, 0.95, up)) * mix(0.55, 1.0, smoothstep(-0.9, 0.0, up));
        gl_FragColor = vec4(colour, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));

  constructor() {
    this.mesh.frustumCulled = false;
    // As the sky, which it takes the place of: last of all that is solid.
    this.mesh.renderOrder = 1000;
    this.mesh.visible = false;
  }

  get on(): boolean { return this.mesh.visible; }

  /** Show it, for eyes at a depth. Null while they are over the water. Answers the fog that goes with it. */
  show(state: SkyState | null, depth: number | null): { colour: number[]; density: number } | null {
    this.mesh.visible = state !== null && depth !== null;
    if (!state || depth === null) return null;
    const { far, above, density } = waterLight(state, depth);
    this.uniforms.far.value.setRGB(far[0], far[1], far[2]);
    this.uniforms.above.value.setRGB(above[0], above[1], above[2]);
    return { colour: far, density };
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
