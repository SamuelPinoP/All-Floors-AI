import { LIMB } from "./foliage/leave";

/**
 * How trees and grass move, for three game engines. It is the studio's own wind (`SWAYING` in forest.ts) in fewer lines: the whole
 * tree leans and rocks, each limb swings around the place where it leaves the wood in its own beat, and leaves tremble.
 */
const MOVES = (vec2: string, vec3: string) => `  float gust = 0.5 + 0.5 * sin(dot(place.xz, way) * 0.06 - time * 1.3) * sin(dot(place.zx, way) * 0.023 + time * 0.31);
  float rock = sin(time * 1.05 + dot(root.xz, ${vec2}(0.083, 0.061))), reach = limb.x * ${LIMB.toFixed(1)}, beat = limb.y * 6.283;
  ${vec3} ahead = ${vec3}(way.x, 0.0, way.y);
  // The whole tree leans with the gust and rocks back in its own time.
  ${vec3} push = ahead * strength * whole.x * tall * (0.004 + gust * 0.030 + rock * (0.003 + gust * 0.007));
  // Each limb swings where it is joined: along the wind, and up and down.
  float swing = strength * (0.18 + gust) * reach;
  push += ahead * swing * (0.022 * reach + 0.030 * sin(time * (1.3 + limb.y * 0.7) + beat));
  push.y += swing * (0.045 * sin(time * (1.6 + limb.y * 0.8) + beat * 2.3) - 0.010 * reach);
  // Leaves tremble on their twigs, each a little later than the next.
  ${vec3} late = place * ${vec3}(9.0, 12.0, 11.0);
  push += sin(time * ${vec3}(7.3, 6.1, 6.7) + late + late.yzx) * strength * (0.25 + gust) * whole.y * 0.040;
  return push;`;

const GODOT = `shader_type spatial;
render_mode cull_disabled, depth_prepass_alpha;
// Godot 4: put this on the surfaces of a tree. Take the pictures from the surface that came with it.
// The importer keeps the wind's weights in UV2 and in CUSTOM0.
uniform sampler2D base_color : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D bumps : hint_normal, filter_linear_mipmap_anisotropic;
uniform vec4 tint : source_color = vec4(1.0);
uniform float cut = 0.53;
uniform float roughness_of_it = 0.8;
uniform float tall = 10.0; // the tree's height in metres
uniform vec2 way = vec2(1.0, 0.0);
uniform float strength : hint_range(0.0, 1.5) = 0.5;

vec3 wind(vec3 place, vec3 root, vec2 whole, vec2 limb, float time) {
${MOVES("vec2", "vec3")}
}
void vertex() {
  vec3 place = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
  VERTEX += (inverse(MODEL_MATRIX) * vec4(wind(place, MODEL_MATRIX[3].xyz, UV2, CUSTOM0.xy, TIME), 0.0)).xyz;
}
void fragment() {
  vec4 seen = texture(base_color, UV) * tint * vec4(COLOR.rgb, 1.0);
  ALBEDO = seen.rgb;
  ALPHA = seen.a;
  ALPHA_SCISSOR_THRESHOLD = cut;
  NORMAL_MAP = texture(bumps, UV).rgb;
  ROUGHNESS = roughness_of_it;
}
`;

const UNITY = `// Unity: a Custom Function node in Shader Graph, in the vertex stage. Add what it gives to the position, in world space.
// Position: world. Root: the Object node's position. Whole: the UV node, channel UV1. Limb: the UV node, channel UV2.
// glTFast turns every UV upside down, so the second number of each is taken back here.
void TreeWind_float(float3 Position, float3 Root, float2 Whole, float2 Limb, float Tall, float2 Way, float Strength, float Time, out float3 Push) {
  Push = 0;
#ifndef SHADERGRAPH_PREVIEW
  float2 whole = float2(Whole.x, 1.0 - Whole.y), limb = float2(Limb.x, 1.0 - Limb.y);
  Push = TreeWindOf(Position, Root, whole, limb, Tall, Way, Strength, Time);
#endif
}
`;
const HLSL = `float3 TreeWindOf(float3 place, float3 root, float2 whole, float2 limb, float tall, float2 way, float strength, float time) {
${MOVES("float2", "float3")}
}
`;

const UNREAL = `// Unreal Engine 5: a Custom node in the tree's material, output CMOT Float 3, into World Position Offset.
// Inputs: Position (Absolute World Position, without offsets), Root (Object Position), Whole (TexCoord[1]), Limb (TexCoord[2]),
// Tall (the tree's height in metres), Way (a direction, 2 numbers), Strength (0 is calm, 1 is a gale), Time.
// Unreal counts centimetres and has z up, so the places are turned first and the answer is turned back.
struct Wind {
  float3 Of(float3 place, float3 root, float2 whole, float2 limb, float tall, float2 way, float strength, float time) {
${MOVES("float2", "float3").split("\n").map((line) => `  ${line}`).join("\n")}
  }
} wind;
float3 push = wind.Of(Position.xzy / 100.0, Root.xzy / 100.0, Whole, Limb, Tall, Way, Strength, Time);
return push.xzy * 100.0;
`;

/** The files of a pack's Wind folder, by their names. */
export const WIND_FILES: Record<string, string> = { "godot_tree_wind.gdshader": GODOT, "unity_tree_wind.hlsl": HLSL + UNITY, "unreal_tree_wind.txt": UNREAL };
