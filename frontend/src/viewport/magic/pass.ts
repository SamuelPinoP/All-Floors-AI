import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { AROUND, type Around } from "./light";

/**
 * Draws effects over the finished picture of the world. They get that picture and its depth, so ice can bend
 * what is behind it and mist can end softly at a wall.
 */
export class EffectsPass extends Pass {
  private quad: FullScreenQuad;
  private drawn = () => new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { ...this.around, cameraWorld: { value: new THREE.Matrix4() } },
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    // The depth goes along, so that effects are hidden by the world and later passes know about the ice.
    fragmentShader: `${AROUND}
      uniform mat4 cameraWorld;
      uniform vec3 flare;
      varying vec2 at;
      vec3 placeOf(vec2 uv) { vec4 p = unproject * vec4(vec3(uv, texture2D(depth, uv).x) * 2.0 - 1.0, 1.0); return (cameraWorld * vec4(p.xyz / p.w, 1.0)).xyz; }
      void main() {
        vec3 colour = texture2D(picture, at).rgb;
        float away = texture2D(depth, at).x;
        if (away < 1.0 && dot(glowLight[0] + glowLight[1] + flare, vec3(1.0)) > 0.002) {
          // The light of a spell falls on the world: which way a surface faces follows from its neighbours.
          vec2 pixel = 1.0 / screen;
          vec3 here = placeOf(at), r = placeOf(at + vec2(pixel.x, 0.0)) - here, l = here - placeOf(at - vec2(pixel.x, 0.0)), u = placeOf(at + vec2(0.0, pixel.y)) - here, d = here - placeOf(at - vec2(0.0, pixel.y));
          vec3 n = normalize(cross(dot(r, r) < dot(l, l) ? r : l, dot(u, u) < dot(d, d) ? u : d));
          vec3 own = clamp(colour / (dot(sunLight * 0.16 + skyLight * 0.55, vec3(0.3333)) + 0.01), 0.012, 0.6);
          colour += own * flare * (0.55 + 0.45 * n.y);
          for (int i = 0; i < 2; i++) {
            vec3 to = glowAt[i] - here;
            float d2 = dot(to, to);
            colour += own * mix(glowLight[i], vec3(dot(glowLight[i], vec3(0.3333))), 0.15) * (0.42 + 0.58 * max(0.0, dot(n, to) / sqrt(d2 + 0.01))) * 6.0 / (d2 + 4.0) * smoothstep(260.0, 60.0, d2);
          }
        }
        // Clouds light up a little too.
        if (away >= 1.0) colour += flare * 0.05;
        gl_FragColor = vec4(colour, 1.0);
        gl_FragDepth = away;
      }`,
    depthFunc: THREE.AlwaysDepth,
  }));
  /** How far away everything in the picture is. */
  depth: () => THREE.DepthTexture | null = () => null;

  constructor(private camera: THREE.PerspectiveCamera, readonly scene: THREE.Scene, private around: Around) {
    super();
    this.quad = this.drawn();
    this.enabled = false;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const { around, quad, camera } = this, material = quad.material as THREE.ShaderMaterial, depth = this.depth(), clears = renderer.autoClear;
    around.picture.value = readBuffer.texture;
    around.depth.value = depth;
    material.uniforms.cameraWorld.value.copy(camera.matrixWorld);
    around.screen.value.set(writeBuffer.width, writeBuffer.height);
    around.unproject.value.copy(camera.projectionMatrixInverse);
    renderer.setRenderTarget(writeBuffer);
    renderer.clear();
    quad.render(renderer);
    renderer.autoClear = false;
    renderer.render(this.scene, camera);
    renderer.autoClear = clears;
    around.picture.value = around.depth.value = null;
  }

  /** What draws the light of spells on the world, to have it built before the first one is cast. */
  get sheet(): THREE.Mesh { return new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.quad.material); }

  dispose() {
    (this.quad.material as THREE.Material).dispose();
    this.quad.dispose();
  }
}
