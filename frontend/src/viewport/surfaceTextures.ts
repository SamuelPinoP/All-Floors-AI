import * as THREE from "three";

const NOISE = /* glsl */ `
  uvec2 pcg(uvec2 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * 1664525u; v.y += v.x * 1664525u;
    v ^= v >> 16u;
    v.x += v.y * 1664525u; v.y += v.x * 1664525u;
    v ^= v >> 16u;
    return v;
  }
  vec2 hash2(ivec2 cell, int period, int salt) {
    ivec2 c = ((cell % period) + period) % period;
    return vec2(pcg(uvec2(c) + uvec2(uint(salt) * 7919u, uint(salt) * 104729u)) >> 8u) / 16777215.0;
  }
  float noise(vec2 uv, int period, int salt) {
    vec2 p = uv * float(period);
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash2(i, period, salt).x, hash2(i + ivec2(1, 0), period, salt).x, u.x),
               mix(hash2(i + ivec2(0, 1), period, salt).x, hash2(i + ivec2(1, 1), period, salt).x, u.x), u.y);
  }
  float fbm(vec2 uv, int period, int octaves, int salt) {
    float sum = 0.0, amplitude = 0.5, total = 0.0;
    for (int k = 0; k < octaves; k++) {
      sum += amplitude * noise(uv, period, salt + k);
      total += amplitude;
      amplitude *= 0.5;
      period *= 2;
    }
    return sum / total;
  }
  // x: distance to the nearest point, y: to the second nearest, z: that point's random value.
  vec3 cells(vec2 uv, int period, int salt) {
    vec2 p = uv * float(period);
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p);
    vec3 best = vec3(9.0, 9.0, 0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 g = ivec2(x, y);
      vec2 h = hash2(i + g, period, salt);
      float d = length(vec2(g) + h * 0.9 + 0.05 - f);
      if (d < best.x) best = vec3(d, best.x, hash2(i + g, period, salt + 1).x);
      else if (d < best.y) best.y = d;
    }
    return best;
  }
  // Thin strokes lying at random angles: x is how high the top one is, y its random value.
  vec2 strokes(vec2 uv, int period, float reach, float width, float curl, int salt) {
    vec2 p = uv * float(period);
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p), best = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 g = ivec2(x, y);
      vec2 h = hash2(i + g, period, salt), k = hash2(i + g, period, salt + 1);
      float angle = k.x * 6.2831;
      vec2 along = vec2(cos(angle), sin(angle));
      vec2 q = f - (vec2(g) + h);
      float t = clamp(dot(q, along) / reach, 0.0, 1.0);
      vec2 bend = vec2(-along.y, along.x) * (t * t) * curl * (k.y - 0.5);
      float d = length(q - along * t * reach - bend);
      float blade = smoothstep(width * (1.05 - t), width * 0.35 * (1.05 - t), d) * (0.35 + 0.65 * t) * (0.7 + 0.3 * h.y);
      if (blade > best.x) best = vec2(blade, k.y);
    }
    return best;
  }
`;

/** Draws a surface's colour and height. The height needs more than 8 bits to give smooth bumps. */
const draw = (layers: string, layer: number) => /* glsl */ `
  precision highp float;
  precision highp int;
  // Known before the graphics card's driver sees it, so each surface is a small program of its own. One with all of them takes long to get ready on Windows.
  const int layer = ${layer};
  in vec2 at;
  out vec4 result;
  ${NOISE}
  ${layers}
  void main() { result = surface(layer, at); }
`;

/** Turns that drawing into the two images the terrain reads. */
const FINISH = /* glsl */ `
  precision highp float;
  uniform sampler2D drawn;
  uniform bool shape;
  uniform float texel, relief, gloss;
  in vec2 at;
  out vec4 result;
  void main() {
    vec4 here = texture(drawn, at);
    if (!shape) { result = here; return; }
    float right = texture(drawn, at + vec2(texel, 0.0)).a, up = texture(drawn, at + vec2(0.0, texel)).a;
    vec3 n = normalize(vec3((here.a - right) * relief, (here.a - up) * relief, 1.0));
    float shade = mix(0.68, 1.0, smoothstep(0.0, 0.55, here.a));
    result = vec4(n.xy * 0.5 + 0.5, clamp(gloss - here.a * 0.12, 0.05, 1.0), shade);
  }
`;

export interface SurfaceTextures {
  colour: THREE.Texture;
  shape: THREE.Texture;
  dispose: () => void;
}

export interface SurfaceSet {
  /** GLSL with `vec4 surface(int layer, vec2 uv)`: a colour, and a height from 0 to 1 in alpha. */
  layers: string;
  /** How deep each surface looks, and how rough it is before its height is taken into account. */
  relief: readonly number[];
  roughness: readonly number[];
}

/** Draw a set of surfaces once on the graphics card, or `only` one of them. Nothing is downloaded. */
export function drawSurfaces(renderer: THREE.WebGLRenderer, size: number, set: SurfaceSet, only?: number): SurfaceTextures {
  const drawing = only === undefined ? set.relief.map((_, layer) => layer) : [only], count = drawing.length;
  const target = () => new THREE.WebGLArrayRenderTarget(size, size, count, {
    depthBuffer: false, generateMipmaps: true, colorSpace: THREE.NoColorSpace,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    // Keeps the ground sharp when you look along it.
    anisotropy: size > 256 ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1,
  });
  const colour = target(), shape = target();
  const drawn = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    type: renderer.extensions.has("EXT_color_buffer_float") ? THREE.FloatType : THREE.HalfFloatType,
  });
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, fragmentShader,
    vertexShader: "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  });
  const paints = drawing.map((layer) => pass(draw(set.layers, layer), {}));
  const finish = pass(FINISH, {
    drawn: { value: drawn.texture }, shape: { value: false },
    texel: { value: 1 / size }, relief: { value: 1 }, gloss: { value: 1 },
  });
  const quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), finish);
  quad.frustumCulled = false;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  scene.add(quad);
  // All of them are handed over before the first is waited for, so the driver can work on several at once.
  for (const paint of paints) { quad.material = paint; renderer.compile(scene, camera); }
  const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
  for (const [slot, layer] of drawing.entries()) {
    quad.material = paints[slot];
    renderer.setRenderTarget(drawn);
    renderer.render(scene, camera);
    finish.uniforms.relief.value = set.relief[layer] * size;
    finish.uniforms.gloss.value = set.roughness[layer];
    quad.material = finish;
    for (const [output, isShape] of [[colour, false], [shape, true]] as const) {
      finish.uniforms.shape.value = isShape;
      renderer.setRenderTarget(output, slot);
      renderer.render(scene, camera);
    }
  }
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  quad.geometry.dispose();
  for (const paint of paints) paint.dispose();
  finish.dispose();
  drawn.dispose();
  return {
    colour: colour.texture, shape: shape.texture,
    dispose: () => { colour.dispose(); shape.dispose(); },
  };
}
