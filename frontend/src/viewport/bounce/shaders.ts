/** Atlas of the light at every probe: 8 floors side by side, as many rows as there are, and that four times over (see `bounceAt`). */
export const FLOORS_ACROSS = 8;

/**
 * The light that arrives from all around at a place, from the probes nearest to it: rgb is what
 * a surface that faces \`up\` gets, and a says how much is known. The four parts of the atlas are
 * the average light, and how it leans east, up and south.
 */
export const BOUNCE_GLSL = /* glsl */ `
  vec4 bounceAt(sampler2D atlas, vec3 place, vec3 up) {
    vec2 whole = vec2(textureSize(atlas, 0));
    float across = whole.x / ${FLOORS_ACROSS.toFixed(1)}, rows = whole.y / across / 4.0, floors = rows * ${FLOORS_ACROSS.toFixed(1)};
    // A step off the surface, so probes inside the wall count less.
    vec3 at = place * vec3(across, across, floors) + up.xzy * 0.75;
    vec2 spot = clamp(at.xy, 0.5, across - 0.5);
    float lift = clamp(at.z - 0.5, 0.0, floors - 1.0), low = min(floor(lift), floors - 2.0), share = lift - low;
    vec2 a = (vec2(mod(low, ${FLOORS_ACROSS.toFixed(1)}), floor(low / ${FLOORS_ACROSS.toFixed(1)})) * across + spot) / whole;
    vec2 b = (vec2(mod(low + 1.0, ${FLOORS_ACROSS.toFixed(1)}), floor((low + 1.0) / ${FLOORS_ACROSS.toFixed(1)})) * across + spot) / whole;
    vec4 mean = mix(texture(atlas, a), texture(atlas, b), share);
    vec3 east = mix(texture(atlas, a + vec2(0.0, 0.25)), texture(atlas, b + vec2(0.0, 0.25)), share).rgb;
    vec3 rise = mix(texture(atlas, a + vec2(0.0, 0.50)), texture(atlas, b + vec2(0.0, 0.50)), share).rgb;
    vec3 south = mix(texture(atlas, a + vec2(0.0, 0.75)), texture(atlas, b + vec2(0.0, 0.75)), share).rgb;
    vec3 light = max(mean.rgb + (east * up.x + rise * up.y + south * up.z) * 0.6667, mean.rgb * 0.08) / max(mean.a, 0.01);
    vec3 off = abs(place - 0.5) * 2.0;
    return vec4(light, smoothstep(0.02, 0.25, mean.a) * smoothstep(1.0, 0.76, max(off.x, off.y)) * smoothstep(1.0, 0.86, off.z));
  }`;

export const FLAT = "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

const SPACE = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  uniform vec3 corner, extent; // metres: the lowest corner of the box around the viewer, and its size
  uniform vec3 cells;          // spots across, across and up`;

/** One floor of the box: how much of each spot the land fills, and its colour. */
export const LAND = /* glsl */ `
  ${SPACE}
  in vec2 at;
  out vec4 result;
  uniform sampler2D land, paint;
  uniform float landSize, landSpots, high, snow;
  void main() {
    vec2 spot = (corner.xz + at * extent.xz) / landSize + 0.5;
    spot = (clamp(spot, 0.0, 1.0) * (landSpots - 1.0) + 0.5) / landSpots;
    vec2 height = texture(land, spot).rg;
    vec4 shade = texture(paint, spot);
    result = vec4(mix(shade.rgb * shade.rgb, vec3(0.80), snow * shade.a), clamp((height.r + height.g - high) * cells.z / extent.y + 0.5, 0.0, 1.0));
  }`;

/** One floor of everything that stands on the land. */
export const BODY = {
  vertex: /* glsl */ `
    ${SPACE}
    in vec4 bodyAt, bodyHalf;
    in vec3 bodyColour;
    uniform float high;
    out vec3 local;
    flat out vec4 size;
    flat out vec3 colour;
    void main() {
      float cell = extent.x / cells.x, tall = extent.y / cells.z, reach = length(bodyHalf.xz) + cell * 1.5;
      vec2 off = position.xy * 2.0 * reach, spot = (bodyAt.xz + off - corner.xz) / extent.xz;
      float c = cos(bodyAt.w), s = sin(bodyAt.w);
      local = vec3(off.x * c - off.y * s, high - bodyAt.y, off.x * s + off.y * c);
      size = bodyHalf;
      colour = bodyColour;
      gl_Position = abs(local.y) > bodyHalf.y + tall ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(spot * 2.0 - 1.0, 0.0, 1.0);
    }`,
  fragment: /* glsl */ `
    ${SPACE}
    in vec3 local;
    flat in vec4 size;
    flat in vec3 colour;
    out vec4 result;
    uniform float snow;
    void main() {
      vec3 cell = extent.xzy / cells;
      float full;
      if (size.w > 1.5) {
        // Leaves let some light through, most at the edge of a crown.
        full = smoothstep(1.12, 0.62, length(local / (size.xyz + cell.xzy * 0.35))) * 0.34;
      } else {
        vec3 reach = size.xyz;
        if (size.w > 0.5) reach.z *= clamp(1.0 - (local.y + reach.y) / (2.0 * reach.y), 0.0, 1.0);
        vec3 beyond = (abs(local) - reach) / cell.xzy;
        full = clamp(0.5 - max(beyond.x, max(beyond.y, beyond.z)), 0.0, 1.0);
      }
      if (full < 0.004) discard;
      // Snow lies on top.
      float top = smoothstep(cell.z * 1.6, cell.z * 0.4, size.y - local.y) + (size.w > 0.5 ? 0.6 : 0.0);
      result = vec4(mix(colour, vec3(0.80), snow * min(top, 0.85)), full);
    }`,
};

/** One floor of the light that everything in the box sends out: from the sun, the lamps, and what bounced before. */
export const GLOW = /* glsl */ `
  ${SPACE}
  #include <packing>
  ${BOUNCE_GLSL}
  in vec2 at;
  out vec4 result;
  uniform sampler3D matter;
  uniform sampler2D before, lampMap, wideShadow;
  uniform vec3 beforeCorner, beforeExtent, sunWay, sunLight, skyMean;
  uniform mat4 lampPlace, shadowPlace;
  uniform float level, lampShine, started, shadowed;
  float fill(ivec3 p) { return texelFetch(matter, clamp(p, ivec3(0), ivec3(cells) - 1), 0).a; }
  void main() {
    ivec3 here = ivec3(ivec2(gl_FragCoord.xy), int(level));
    vec4 stuff = texelFetch(matter, here, 0);
    result = vec4(0.0);
    if (stuff.a < 0.02) return;
    const ivec2 o = ivec2(1, 0);
    // What is deep inside sends out nothing and must not darken what is seen of it.
    float buried = min(min(min(fill(here + 2 * o.xyy), fill(here - 2 * o.xyy)), min(fill(here + 2 * o.yxy), fill(here - 2 * o.yxy))), min(fill(here + 2 * o.yyx), fill(here - 2 * o.yyx)));
    if (buried > 0.98) return;
    vec3 cell = extent.xzy / cells;
    vec3 lean = vec3(fill(here - o.xyy) - fill(here + o.xyy), fill(here - o.yyx) - fill(here + o.yyx), fill(here - o.yxy) - fill(here + o.yxy)) / cell.xzy + vec3(0.0, 0.02, 0.0);
    vec3 up = normalize(lean), place = (vec3(here) + 0.5) / cells, p = corner + place.xzy * extent;
    // Leaves catch light from every side.
    float leafy = smoothstep(0.45, 0.36, stuff.a), facing = mix(max(dot(up, sunWay), 0.0), 0.5 + 0.35 * dot(up, sunWay), leafy);
    float clear = 1.0;
    if (facing > 0.0) {
      vec3 from = p + up * cell.x * 1.3;
      for (int i = 0; i < 22; i++) {
        vec3 q = (from + sunWay * cell.x * (0.4 + float(i) * 1.4) - corner) / extent;
        if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) break;
        clear *= 1.0 - texture(matter, q.xzy).a * 0.92;
        if (clear < 0.03) break;
      }
      // Hills and towers outside the box, from the widest shadow map of the frame.
      vec4 c = shadowPlace * vec4(from + sunWay * cell.x * 2.0, 1.0);
      c.xyz /= c.w;
      if (shadowed > 0.5 && max(abs(c.x - 0.5), abs(c.y - 0.5)) < 0.49 && c.z < 1.0) clear = min(clear, step(c.z - 0.002, unpackRGBAToDepth(texture(wideShadow, c.xy))));
    }
    vec3 light = sunLight * facing * clear;
    if (lampShine > 0.02) {
      vec3 lamp = (lampPlace * vec4(p, 1.0)).xyz;
      if (max(abs(lamp.x - 0.5), abs(lamp.y - 0.5)) < 0.498) {
        vec2 spot = vec2(lamp.x * 0.5, lamp.y);
        light += texture(lampMap, spot).rgb * lampShine * smoothstep(-0.4, 0.8, texture(lampMap, spot + vec2(0.5, 0.0)).y - p.y) * (0.45 + 0.55 * max(up.y, 0.0));
      }
    }
    vec4 known = bounceAt(before, ((p - beforeCorner) / beforeExtent).xzy, up);
    vec3 around = mix(skyMean * (0.30 + 0.30 * up.y), known.rgb, known.a * started);
    result = vec4(stuff.rgb * (light * 0.31831 + around) * stuff.a, stuff.a);
  }`;

/** What each probe sees, along RAYS directions spread evenly. */
export const LOOK = /* glsl */ `
  ${SPACE}
  layout(location = 0) out vec4 mean;
  layout(location = 1) out vec4 east;
  layout(location = 2) out vec4 rise;
  layout(location = 3) out vec4 south;
  uniform sampler3D matter, glow;
  uniform float across;
  uniform vec3 zenith, horizon, sunGlow, sunSpot, under;
  uniform float shine;
  vec3 skyIn(vec3 ray) {
    float up = max(ray.y, 0.0), side = dot(ray.xz, sunSpot.xz) / max(0.0001, length(ray.xz) * length(sunSpot.xz)) * 0.5 + 0.5;
    vec3 sky = mix(horizon, zenith, 1.0 - exp(-up * 3.6)) + sunGlow * (exp(-up * 4.5) * side * side * 0.6 + pow(max(dot(ray, sunSpot), 0.0), 10.0) * 0.35);
    return mix(sky, under, smoothstep(-0.02, 0.12, -ray.y)) * shine;
  }
  void main() {
    ivec2 spot = ivec2(gl_FragCoord.xy), tile = spot / int(across);
    vec3 place = vec3(vec2(spot - tile * int(across)) + 0.5, float(tile.y * ${FLOORS_ACROSS} + tile.x) + 0.5) / vec3(across, across, cells.z * 0.5);
    float free = 1.0 - smoothstep(0.35, 0.75, texture(matter, place).a);
    mean = east = rise = south = vec4(0.0);
    if (free <= 0.0) return;
    vec3 p = corner + place.xzy * extent;
    float cell = extent.x / cells.x;
    for (int i = 0; i < RAYS; i++) {
      float y = 1.0 - (float(i) + 0.5) * 2.0 / float(RAYS), turn = float(i) * 2.39996323, level = sqrt(1.0 - y * y);
      vec3 ray = vec3(cos(turn) * level, y, sin(turn) * level), seen = vec3(0.0);
      float left = 1.0, t = cell * 0.9;
      for (int k = 0; k < 26; k++) {
        vec3 q = (p + ray * t - corner) / extent;
        if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) break;
        // Look at coarser copies further away, as a cone does.
        float wide = max(cell, t * WIDTH), stride = max(cell * 0.75, wide * 0.6);
        vec4 there = textureLod(glow, q.xzy, log2(wide / cell));
        float stops = 1.0 - pow(1.0 - min(there.a, 0.995), stride / cell);
        seen += left * stops * there.rgb / max(there.a, 0.001);
        left *= 1.0 - stops;
        if (left < 0.02) { left = 0.0; break; }
        t += stride;
      }
      seen += left * skyIn(ray);
      mean.rgb += seen;
      east.rgb += seen * ray.x;
      rise.rgb += seen * ray.y;
      south.rgb += seen * ray.z;
    }
    float each = free / float(RAYS);
    mean = vec4(mean.rgb * each, free);
    east *= each * 3.0;
    rise *= each * 3.0;
    south *= each * 3.0;
  }`;

/** Put the four pictures of LOOK above each other. */
export const PACK = /* glsl */ `
  precision highp float;
  in vec2 at;
  out vec4 result;
  uniform sampler2D parts[4];
  void main() {
    float part = floor(at.y * 4.0);
    vec2 spot = vec2(at.x, at.y * 4.0 - part);
    result = part < 0.5 ? texture(parts[0], spot) : part < 1.5 ? texture(parts[1], spot) : part < 2.5 ? texture(parts[2], spot) : texture(parts[3], spot);
  }`;
