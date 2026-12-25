import * as THREE from "three";

/** The ground's surfaces, in the order they are stored in the texture arrays. */
export const SURFACES = ["grass", "soil", "rock", "sand", "snow", "litter", "paving"] as const;
/** Metres one tile of each surface covers. */
export const SURFACE_METRES = [2.6, 3.4, 9, 5, 7, 2.8, 6] as const;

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

const LAYERS = /* glsl */ `
  // rgb: colour as the eye sees it, a: height from 0 to 1.
  vec4 grass(vec2 uv) {
    vec2 a = strokes(uv, 30, 0.95, 0.12, 0.7, 11);
    vec2 b = strokes(uv + 0.37, 38, 0.95, 0.11, 0.8, 23);
    vec2 c = strokes(uv + 0.71, 46, 0.95, 0.12, 0.6, 37);
    vec2 top = a.x > b.x ? a : b;
    if (c.x * 0.85 > top.x) top = vec2(c.x * 0.85, c.y);
    float clump = fbm(uv, 5, 3, 51);
    float h = clamp(top.x * (0.72 + clump * 0.45), 0.0, 1.0);
    vec3 deep = vec3(0.27, 0.33, 0.14), blade = mix(vec3(0.42, 0.54, 0.21), vec3(0.56, 0.64, 0.29), top.y);
    vec3 col = mix(deep, blade, smoothstep(0.05, 0.8, h));
    col = mix(col, vec3(0.70, 0.65, 0.38), step(0.92, top.y) * smoothstep(0.3, 0.7, h) * 0.75);
    return vec4(col * (0.86 + clump * 0.28), h);
  }
  vec4 soil(vec2 uv) {
    float base = fbm(uv, 8, 5, 61), fine = fbm(uv, 64, 3, 67);
    vec3 stone = cells(uv + (fbm(uv, 12, 2, 71) - 0.5) * 0.03, 22, 73), small = cells(uv, 58, 79);
    float big = smoothstep(0.42, 0.18, stone.x) * step(0.68, stone.z);
    float grit = smoothstep(0.40, 0.15, small.x) * step(0.60, small.z);
    float h = base * 0.42 + fine * 0.12 + big * 0.42 + grit * 0.16;
    vec3 col = mix(vec3(0.30, 0.225, 0.15), vec3(0.47, 0.375, 0.265), base * 0.75 + fine * 0.3);
    col = mix(col, mix(vec3(0.40, 0.375, 0.34), vec3(0.58, 0.55, 0.50), stone.z * 2.0 - 1.0), big * 0.9);
    col = mix(col, mix(vec3(0.36, 0.31, 0.25), vec3(0.58, 0.53, 0.46), small.z), grit * 0.65);
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  vec4 rock(vec2 uv) {
    vec2 warp = vec2(fbm(uv, 4, 5, 83), fbm(uv, 4, 5, 89)) - 0.5;
    vec2 p = uv + warp * 0.20;
    // Broken faces, wider than they are tall, with a few open joints between them.
    vec3 slab = cells(p, 5, 97), chip = cells(p + warp * 0.10, 13, 101);
    float open = smoothstep(0.48, 0.66, fbm(uv, 6, 3, 119));
    float crack = (1.0 - smoothstep(0.0, 0.05, slab.y - slab.x)) * open;
    float seam = (1.0 - smoothstep(0.0, 0.07, chip.y - chip.x)) * (0.35 + open * 0.4);
    float grain = fbm(uv, 28, 5, 103), broad = fbm(p, 3, 5, 107);
    float ridge = 1.0 - abs(fbm(p, 7, 5, 109) * 2.0 - 1.0), rough = 1.0 - abs(fbm(p + 0.3, 19, 4, 117) * 2.0 - 1.0);
    float h = broad * 0.30 + slab.z * 0.13 + chip.z * 0.07 + ridge * 0.30 + rough * 0.16 + grain * 0.16 - crack * 0.24 - seam * 0.07 - 0.06;
    vec3 col = mix(vec3(0.36, 0.345, 0.325), vec3(0.62, 0.595, 0.555), clamp(broad * 0.7 + grain * 0.4 + (ridge - 0.7) * 0.5, 0.0, 1.0));
    col *= (0.94 + slab.z * 0.10) * (1.0 - crack * 0.34 - seam * 0.10);
    col = mix(col, vec3(0.44, 0.44, 0.30), smoothstep(0.58, 0.80, fbm(uv, 9, 5, 113)) * 0.30);
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  vec4 sand(vec2 uv) {
    float drift = fbm(uv, 4, 3, 127);
    float ripple = sin((uv.y * 14.0 + (fbm(uv, 3, 3, 131) - 0.5) * 3.2) * 6.2831) * 0.5 + 0.5;
    float grain = noise(uv, 420, 137) * 0.6 + noise(uv, 210, 139) * 0.4;
    float shell = smoothstep(0.30, 0.10, cells(uv, 26, 149).x) * step(0.93, cells(uv, 26, 149).z);
    float h = drift * 0.35 + pow(ripple, 1.4) * 0.34 + grain * 0.14 + shell * 0.25;
    vec3 col = mix(vec3(0.68, 0.575, 0.415), vec3(0.85, 0.755, 0.585), drift * 0.45 + ripple * 0.25 + grain * 0.35);
    return vec4(mix(col, vec3(0.88, 0.84, 0.78), shell), clamp(h, 0.0, 1.0));
  }
  vec4 snow(vec2 uv) {
    float drift = fbm(uv, 3, 4, 151), crust = fbm(uv, 26, 4, 157);
    float h = drift * 0.7 + crust * 0.2;
    return vec4(mix(vec3(0.80, 0.85, 0.92), vec3(0.96, 0.97, 0.99), drift * 0.6 + crust * 0.45), h);
  }
  vec4 litter(vec2 uv) {
    vec4 ground = soil(uv + 0.21);
    vec2 leaf = strokes(uv, 17, 0.52, 0.23, 0.5, 163), twig = strokes(uv + 0.43, 12, 1.0, 0.045, 0.9, 173);
    vec2 needle = strokes(uv + 0.17, 44, 0.95, 0.06, 0.3, 181);
    vec3 col = ground.rgb * vec3(0.72, 0.70, 0.66);
    col = mix(col, mix(vec3(0.35, 0.25, 0.13), vec3(0.52, 0.41, 0.22), needle.y), smoothstep(0.05, 0.5, needle.x) * 0.8);
    col = mix(col, mix(vec3(0.33, 0.21, 0.11), vec3(0.59, 0.42, 0.20), leaf.y), smoothstep(0.1, 0.4, leaf.x));
    col = mix(col, vec3(0.27, 0.21, 0.16), smoothstep(0.2, 0.5, twig.x));
    float h = max(ground.a * 0.35 + needle.x * 0.2, max(leaf.x * 0.65, twig.x * 0.9));
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  vec4 paving(vec2 uv) {
    vec2 p = uv * vec2(8.0, 12.0);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    vec2 f = fract(p), id = hash2(ivec2(floor(p)) % ivec2(8, 12), 64, 191);
    vec2 edge = min(f, 1.0 - f) * vec2(0.75, 0.5);
    float slab = smoothstep(0.008, 0.026, min(edge.x, edge.y));
    float wear = fbm(uv, 10, 5, 193), pit = fbm(uv, 90, 3, 197), stain = smoothstep(0.50, 0.78, fbm(uv, 4, 4, 199));
    vec3 col = mix(vec3(0.40, 0.405, 0.41), vec3(0.55, 0.55, 0.545), id.x * 0.6 + wear * 0.4) * (0.90 + pit * 0.2);
    col = mix(col * 0.62, col, slab) * (1.0 - stain * 0.22);
    return vec4(col, slab * (0.62 + id.y * 0.12) + pit * 0.10 + wear * 0.05);
  }
  vec4 surface(int layer, vec2 uv) {
    if (layer == 0) return grass(uv);
    if (layer == 1) return soil(uv);
    if (layer == 2) return rock(uv);
    if (layer == 3) return sand(uv);
    if (layer == 4) return snow(uv);
    if (layer == 5) return litter(uv);
    return paving(uv);
  }
`;

/** Draws a surface's colour and height. The height needs more than 8 bits to give smooth bumps. */
const DRAW = /* glsl */ `
  precision highp float;
  precision highp int;
  uniform int layer;
  in vec2 at;
  out vec4 result;
  ${NOISE}
  ${LAYERS}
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

// How deep each surface looks, and how rough it is before its height is taken into account.
const RELIEF = [0.10, 0.075, 0.24, 0.055, 0.12, 0.09, 0.035];
const ROUGHNESS = [0.96, 0.99, 0.90, 0.97, 0.62, 0.99, 0.84];

export interface GroundTextures {
  colour: THREE.Texture;
  shape: THREE.Texture;
  dispose: () => void;
}

/** Draw every ground surface once on the graphics card. Nothing is downloaded. */
export function createGroundTextures(renderer: THREE.WebGLRenderer, size: number): GroundTextures {
  const target = () => new THREE.WebGLArrayRenderTarget(size, size, SURFACES.length, {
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
  const draw = pass(DRAW, { layer: { value: 0 } });
  const finish = pass(FINISH, {
    drawn: { value: drawn.texture }, shape: { value: false },
    texel: { value: 1 / size }, relief: { value: 1 }, gloss: { value: 1 },
  });
  const quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), draw);
  quad.frustumCulled = false;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  scene.add(quad);
  const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
  for (let layer = 0; layer < SURFACES.length; layer++) {
    draw.uniforms.layer.value = layer;
    quad.material = draw;
    renderer.setRenderTarget(drawn);
    renderer.render(scene, camera);
    finish.uniforms.relief.value = RELIEF[layer] * size;
    finish.uniforms.gloss.value = ROUGHNESS[layer];
    quad.material = finish;
    for (const [output, isShape] of [[colour, false], [shape, true]] as const) {
      finish.uniforms.shape.value = isShape;
      renderer.setRenderTarget(output, layer);
      renderer.render(scene, camera);
    }
  }
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  quad.geometry.dispose();
  draw.dispose();
  finish.dispose();
  drawn.dispose();
  return {
    colour: colour.texture, shape: shape.texture,
    dispose: () => { colour.dispose(); shape.dispose(); },
  };
}
