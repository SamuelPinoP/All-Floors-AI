import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import type { Air } from "./air";
import { GradePass, type Grade } from "./grade";
import type { EffectsPass } from "./magic/pass";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const VERTEX = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const DEPTH = `
  uniform sampler2D depthMap;
  uniform mat4 unproject;
  uniform vec2 pixel;
  varying vec2 at;
  vec3 viewAt(vec2 uv) {
    vec4 p = unproject * vec4(vec3(uv, texture2D(depthMap, uv).x) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }`;

/**
 * One spot of the picture that isn't a number, from a leaf seen exactly from its side for example, spreads through the glow
 * until the whole screen is black, and one that is far too bright until it is white. Neither gets past this.
 */
const WHOLE = `
  vec3 whole(vec3 light) {
    return vec3(light.r >= 0.0 ? min(light.r, 500.0) : 0.0, light.g >= 0.0 ? min(light.g, 500.0) : 0.0, light.b >= 0.0 ? min(light.b, 500.0) : 0.0);
  }`;

/**
 * Soft darkening in corners and where things touch, and the small shadows that the sun's shadow maps are too coarse for: of
 * a foot, a stone, a leaf on the ground. All of it is worked out from the depth of the picture alone.
 */
export class ContactShadePass extends Pass {
  private target: THREE.WebGLRenderTarget;
  private shade: THREE.ShaderMaterial;
  private blend: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();
  private sunWay = new THREE.Vector3(0, 1, 0);
  /** How far away everything in the picture is. Later passes get the picture in a buffer without it. */
  depth: THREE.DepthTexture | null = null;

  constructor(private camera: THREE.PerspectiveCamera, samples: number) {
    super();
    this.target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RGFormat });
    const uniforms = () => ({
      depthMap: { value: null }, unproject: { value: new THREE.Matrix4() }, pixel: { value: new THREE.Vector2() },
    });
    this.shade = new THREE.ShaderMaterial({
      uniforms: { ...uniforms(), project: { value: new THREE.Matrix4() }, sunWay: { value: new THREE.Vector3(0, 1, 0) }, sun: { value: 0 }, scale: { value: 1 }, strength: { value: 1 } },
      defines: { SAMPLES: samples, HOPS: Math.max(6, Math.round(samples * 0.75)) }, vertexShader: VERTEX,
      fragmentShader: `${DEPTH}
        uniform mat4 project;
        uniform vec3 sunWay;
        uniform float scale, strength, sun;
        /** How much of the sun something small and close by keeps from a place. */
        float hiddenSun(vec3 p, vec3 n, float turn) {
          float away = -p.z, facing = dot(n, sunWay);
          if (sun < 0.01 || away > 42.0 || facing < 0.02) return 0.0;
          // As far as a shadow map's own detail begins: a hand's width close by, a little more further off.
          float reach = 0.16 + away * 0.018, hides = 0.0;
          vec3 from = p + n * (0.004 + away * 0.0016);
          for (int i = 0; i < HOPS; i++) {
            float share = (float(i) + turn) / float(HOPS);
            vec3 q = from + sunWay * reach * share * share;
            vec4 c = project * vec4(q, 1.0);
            vec2 uv = c.xy / c.w * 0.5 + 0.5;
            if (any(greaterThan(abs(uv - 0.5), vec2(0.5)))) break;
            float front = viewAt((floor(uv / pixel) + 0.5) * pixel).z - q.z;
            // Something lies in front of the way to the sun, and isn't so far in front that it only looks like it.
            if (front > 0.003 + away * 0.0012 && front < 0.05 + reach * 0.6) { hides = 1.0 - share * share * 0.6; break; }
          }
          return hides * sun * smoothstep(0.02, 0.2, facing) * smoothstep(42.0, 24.0, away);
        }
        void main() {
          // This runs at half size, so aim at the middle of a full-size pixel.
          vec2 spot = (floor(at / pixel) + 0.5) * pixel;
          if (texture2D(depthMap, spot).x >= 0.99999) { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); return; }
          vec3 p = viewAt(spot);
          vec3 r = viewAt(spot + vec2(pixel.x, 0.0)) - p, l = p - viewAt(spot - vec2(pixel.x, 0.0));
          vec3 u = viewAt(spot + vec2(0.0, pixel.y)) - p, d = p - viewAt(spot - vec2(0.0, pixel.y));
          vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
          float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
          float reach = clamp(-p.z * 0.09, 0.45, 9.0), hidden = 0.0;
          for (int i = 0; i < SAMPLES; i++) {
            float t = (float(i) + 0.5) / float(SAMPLES), angle = spin + float(i) * 2.39996;
            vec2 hop = vec2(cos(angle), sin(angle)) * t * t * reach * scale / -p.z;
            vec3 v = viewAt(spot + hop * vec2(pixel.x / pixel.y, 1.0)) - p;
            float far = dot(v, v);
            hidden += max(0.0, dot(v, n) - 0.015 * -p.z * 0.12 - 0.01) / (far + 0.06 * reach) * step(far, reach * reach * 2.0);
          }
          float open = max(0.0, 1.0 - hidden * 2.1 * strength * sqrt(reach) / float(SAMPLES));
          gl_FragColor = vec4(mix(open, 1.0, smoothstep(180.0, 520.0, -p.z)), hiddenSun(p, n, fract(spin * 7.31)), 0.0, 1.0);
        }`,
    });
    this.blend = new THREE.ShaderMaterial({
      uniforms: { ...uniforms(), picture: { value: null }, shadeMap: { value: null } }, vertexShader: VERTEX,
      fragmentShader: `${DEPTH}${WHOLE}
        uniform sampler2D picture, shadeMap;
        void main() {
          vec4 colour = texture2D(picture, at);
          colour.rgb = whole(colour.rgb);
          float here = viewAt(at).z, total = 0.0;
          vec2 sum = vec2(0.0);
          for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) {
            vec2 spot = at + (vec2(x, y) + 0.5) * pixel * 2.0;
            float weight = 1.0 / (0.02 + abs(viewAt(spot).z - here) / max(1.0, -here * 0.02));
            sum += texture2D(shadeMap, spot).rg * weight;
            total += weight;
          }
          float shade = sum.x / total, small = sum.y / total;
          if (!(shade >= 0.0)) shade = 1.0;
          if (!(small >= 0.0)) small = 0.0;
          // Bright, sunlit places keep more of their light than places already in shadow.
          float light = dot(colour.rgb, vec3(0.2126, 0.7152, 0.0722));
          colour.rgb *= mix(shade, 1.0, smoothstep(0.35, 2.4, light) * 0.55);
          // A small shadow takes the sun away and leaves the sky, so it is a little blue. Where it's dark already there is no sun to take.
          gl_FragColor = vec4(colour.rgb * mix(vec3(1.0), vec3(0.40, 0.44, 0.52), small * smoothstep(0.05, 0.4, light)), colour.a);
        }`,
    });
  }

  /** Where the sun stands, and how much of the light is its own, from 0 to 1. */
  sun(way: readonly [number, number, number], share: number) {
    this.sunWay.set(...way).normalize();
    this.shade.uniforms.sun.value = share;
  }

  /** How dark corners get, next to 1. */
  set strength(value: number) { this.shade.uniforms.strength.value = value; }

  setSize(width: number, height: number) {
    this.target.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    for (const material of [this.shade, this.blend]) material.uniforms.pixel.value.set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.depth = readBuffer.depthTexture;
    for (const material of [this.shade, this.blend]) {
      material.uniforms.depthMap.value = this.depth;
      material.uniforms.unproject.value.copy(this.camera.projectionMatrixInverse);
    }
    this.shade.uniforms.project.value.copy(this.camera.projectionMatrix);
    this.shade.uniforms.sunWay.value.copy(this.sunWay).transformDirection(this.camera.matrixWorldInverse);
    this.shade.uniforms.scale.value = 0.5 / Math.tan(this.camera.fov * Math.PI / 360);
    this.blend.uniforms.picture.value = readBuffer.texture;
    this.blend.uniforms.shadeMap.value = this.target.texture;
    this.quad.material = this.shade;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    this.quad.material = this.blend;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.target.dispose();
    this.shade.dispose();
    this.blend.dispose();
    this.quad.dispose();
  }
}

/** The blur of a lens: whatever is nearer or further than the focus spreads into a soft disc. For photos only. */
class LensPass extends Pass {
  private quad = new FullScreenQuad();
  private material = new THREE.ShaderMaterial({
    uniforms: { depthMap: { value: null }, unproject: { value: new THREE.Matrix4() }, pixel: { value: new THREE.Vector2() }, picture: { value: null }, focus: { value: 10 }, size: { value: 0 } },
    defines: { SPOTS: 96 }, vertexShader: VERTEX, depthTest: false, depthWrite: false,
    fragmentShader: `${DEPTH}
      uniform sampler2D picture;
      uniform float focus, size;
      const float WIDEST = 0.028;
      /** Half the width of the disc a point becomes, in shares of the picture's height. */
      float disc(float away) { return min(size * 0.5 * abs(away - focus) / away, WIDEST); }
      void main() {
        float here = -viewAt(at).z, own = disc(here), edge = pixel.y * 0.75;
        vec3 sum = texture2D(picture, at).rgb;
        float total = 1.0, reach = min(size * 0.5 * max(1.0, focus), WIDEST);
        for (int i = 0; i < SPOTS; i++) {
          float r = sqrt((float(i) + 0.5) / float(SPOTS)) * reach, turn = float(i) * 2.39996323;
          vec2 spot = at + vec2(cos(turn) * pixel.x / pixel.y, sin(turn)) * r;
          float away = -viewAt(spot).z, wide = disc(away);
          // What lies behind something sharp must not spill over it.
          if (away > here) wide = min(wide, own * 2.0);
          sum += mix(sum / total, min(texture2D(picture, spot).rgb, vec3(12.0)), smoothstep(r - edge, r + edge, wide));
          total += 1.0;
        }
        gl_FragColor = vec4(sum / total, 1.0);
      }`,
  });
  depth: () => THREE.DepthTexture | null = () => null;

  constructor(private camera: THREE.PerspectiveCamera) {
    super();
    this.enabled = false;
  }

  /** `size` is how wide something infinitely far away becomes, in shares of the picture's height. */
  set(focus: number, size: number) {
    this.enabled = size > 0.0004;
    this.material.uniforms.focus.value = focus;
    this.material.uniforms.size.value = size;
  }

  setSize(width: number, height: number) { this.material.uniforms.pixel.value.set(1 / width, 1 / height); }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const { uniforms } = this.material;
    uniforms.depthMap.value = this.depth();
    uniforms.unproject.value.copy(this.camera.projectionMatrixInverse);
    uniforms.picture.value = readBuffer.texture;
    this.quad.material = this.material;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}

/**
 * The size of the drawn picture. A window of 757 at 1.25 has 946 rows, and not 946.25: every step counts pixels, and one
 * that counts a part of a row too many reads one row twice, about in the middle, and draws a dark line there (#552).
 */
export const wholePixels = (width: number, height: number, pixelRatio: number): [number, number] =>
  [Math.max(1, Math.floor(width * pixelRatio)), Math.max(1, Math.floor(height * pixelRatio))];

/**
 * How much of the glow around bright things is added, by day and at night. Until three.js 0.188 its blur lost six tenths of
 * the light, and what was left was weakened by its own brightness. Now all of it arrives, which hid the sky around a low sun.
 */
export const glowAt = (night: number) => 1.23 * (0.14 + night * 0.18) ** 2;

/** The finishing steps after the scene is drawn: contact shading, light and mist in the air, glow around bright things, and film-like colour. */
export class Finish {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private passes: Pass[];
  private shade: ContactShadePass;
  private effects: EffectsPass | null = null;
  private last = new GradePass();
  /** Off, except in photo mode. */
  readonly lens: LensPass;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, samples: number, air: Air | null) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(size.x, size.y),
    }));
    this.composer.setPixelRatio(1); // Its sizes are counted in pixels already.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.16, 0.55, 1.05);
    // The steps in between can go wrong as well.
    const bright = this.bloom.materialHighPassFilter;
    bright.fragmentShader = WHOLE + bright.fragmentShader.replace("vec4 texel = texture2D( tDiffuse, vUv );", "vec4 texel = texture2D( tDiffuse, vUv );\n texel.rgb = whole( texel.rgb );");
    const shade = this.shade = new ContactShadePass(camera, samples);
    if (air) air.depth = () => shade.depth;
    this.lens = new LensPass(camera);
    this.lens.depth = () => shade.depth;
    this.passes = [new RenderPass(scene, camera), shade, ...air ? [air] : [], this.lens, this.bloom, this.last];
    for (const pass of this.passes) this.composer.addPass(pass);
  }

  /** What the world is drawn into before all of this. */
  get target(): THREE.WebGLRenderTarget { return this.composer.readBuffer; }

  /** Has every step built before the first picture needs it. */
  prepare(build: (scene: THREE.Object3D, target: THREE.WebGLRenderTarget) => void) {
    const sheet = new THREE.PlaneGeometry(2, 2);
    for (const pass of this.passes) for (const part of Object.values(pass).flat()) {
      if ((part as THREE.Material | null)?.isMaterial && !(part as THREE.RawShaderMaterial).isRawShaderMaterial) build(new THREE.Mesh(sheet, part as THREE.Material), this.composer.writeBuffer);
    }
    sheet.dispose();
  }

  /** Draws effects over the world, before light and mist in the air. Null takes them out again; they aren't freed. */
  show(effects: EffectsPass | null) {
    if (this.effects) this.composer.removePass(this.effects);
    this.effects = effects;
    if (!effects) return;
    effects.depth = () => this.shade.depth;
    this.composer.insertPass(effects, 2);
  }

  setSize(width: number, height: number, pixelRatio: number) {
    this.composer.setSize(...wholePixels(width, height, pixelRatio));
  }

  /** Where the sun stands for the small shadows, and how much of the light is its own. */
  sun(way: readonly [number, number, number], share: number) { this.shade.sun(way, share); }

  /** Colours the finished picture for the hour and the weather. */
  grade(grade: Grade) { this.last.set(grade); }

  /** Rooms have the shade of their corners in their own light, so little is added to it there. */
  indoors(inside: boolean) { this.shade.strength = inside ? 0.35 : 1; }

  /** Leaves out the shading in corners and the glow, or brings them back. */
  plain(on: boolean) {
    for (const pass of this.passes.slice(1, -1)) pass.enabled = !on;
  }

  render(night: number) {
    this.bloom.strength = glowAt(night);
    this.bloom.threshold = 1.05 - night * 0.2;
    // Every step covers the whole picture. Clearing first would wipe the depth that later steps still read.
    const { autoClear } = this.renderer;
    this.renderer.autoClear = false;
    this.composer.render();
    this.renderer.autoClear = autoClear;
  }

  dispose() {
    for (const pass of this.passes) pass.dispose();
    this.composer.dispose();
  }
}
