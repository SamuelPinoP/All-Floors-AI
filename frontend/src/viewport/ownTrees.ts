import * as THREE from "three";
import type { Model } from "./models/library";
import { GROUND_NOISE } from "./terrainSurface";
import { WIND_GLSL, type Wind } from "./wind";

/*
 * A tree that was changed in the editor, or brought from another program, is a model like any other. It
 * says nothing about its joints, so here it bends by where each point is: the trunk leans, and what
 * grows out of it swings more the further out it is. Its wood and leaves move alike, so nothing comes apart.
 */

const LEAFY = /^(?:leaves|leaf|needles|foliage)(?![a-z])/i;
const leafy = (material: THREE.Material) => LEAFY.test(material.name);

/** Whether a model is a tree or a bush: something with leaves on it. */
export const isTree = ({ material, also = [] }: Pick<Model, "material" | "also">) => leafy(material) || also.some((part) => leafy(part.material));

const SWAY = (leaves: boolean) => /* glsl */ `
  uniform float treeTime, treeWind;
  uniform vec2 treeWay;
  ${GROUND_NOISE}
  ${WIND_GLSL}
  vec3 swayedOwn(vec3 at, mat4 placed) {
    vec2 root = placed[3].xz, here = (placed * vec4(at, 1.0)).xz, out2 = here - root;
    float up = clamp(at.y, 0.0, 1.0), tall = length(placed[1].xyz), gust = windGust(here, treeTime, treeWay);
    // The same lean and rocking as the studio's own trees (forest.ts), so neighbours move together.
    float rock = sin(treeTime * 1.05 + dot(root, vec2(0.083, 0.061)));
    vec3 push = vec3(treeWay.x, 0.0, treeWay.y) * treeWind * up * up * tall * (0.004 + gust * 0.030 + rock * (0.003 + gust * 0.007));
    // Limbs on different sides swing on their own time. Roots stay where they are.
    float reach = min(length(out2), 5.0), side = sin(2.0 * atan(out2.y, out2.x + 0.0001) + at.y * 5.0), swing = treeWind * (0.18 + gust) * reach * smoothstep(0.02, 0.30, up);
    push += vec3(treeWay.x, 0.0, treeWay.y) * swing * (0.014 * reach + 0.036 * sin(treeTime * 1.6 + side * 2.0));
    push += vec3(-treeWay.y, 0.0, treeWay.x) * swing * 0.024 * sin(treeTime * 1.4 + side * 3.0);
    push.y += swing * 0.048 * sin(treeTime * 1.9 + side * 2.6);
    ${leaves ? `vec3 late = at * vec3(61.0, 83.0, 71.0);
    push += vec3(sin(treeTime * 7.3 + late.x + late.y), sin(treeTime * 6.1 + late.y + late.z), sin(treeTime * 6.7 + late.z + late.x)) * treeWind * (0.25 + gust) * 0.016;` : ""}
    return at + inverse(mat3(placed)) * push;
  }
`;

const move = (shader: THREE.WebGLProgramParametersWithUniforms, wind: Wind, leaves: boolean) => {
  Object.assign(shader.uniforms, { treeTime: wind.time, treeWind: wind.strength, treeWay: wind.direction });
  shader.vertexShader = SWAY(leaves) + shader.vertexShader.replace("#include <begin_vertex>", "vec3 transformed = swayedOwn(position, instanceMatrix);");
};

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();

/** Whether leaves are lit as one soft crown: they face where the crown does, not where their own card does. */
export function crowned(shape: THREE.BufferGeometry): boolean {
  const { position, normal } = shape.attributes, index = shape.index!, step = Math.max(1, Math.floor(index.count / 3 / 200)) * 3;
  let same = 0, seen = 0;
  for (let i = 0; i + 2 < index.count; i += step) {
    const corner = index.getX(i);
    a.fromBufferAttribute(position, corner);
    b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
    c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
    same += Math.abs(b.cross(c).normalize().dot(n.fromBufferAttribute(normal, corner).normalize()));
    seen += 1;
  }
  return seen > 0 && same / seen < 0.85;
}

/** The surface of one part of such a tree, and what throws its shadow. Both are drawn with instances only. */
export function swaying({ material: source, levels: [shape] }: Pick<Model, "material" | "levels">, wind: Wind): { material: THREE.MeshStandardMaterial; shadow: THREE.MeshDepthMaterial } {
  const material = source.clone(), leaves = leafy(source), soft = leaves && crowned(shape);
  material.onBeforeCompile = (shader) => {
    move(shader, wind, leaves);
    // Light shines through leaves, as it does through those of the studio's own trees.
    if (leaves) shader.fragmentShader = `#define LEAF_THROUGH 0.7\n#define LEAF_SIDE geometryNormal\n#define LEAF_OPEN ${source.vertexColors ? "vColor.g" : "0.7"}\n${shader.fragmentShader}`;
    // Both sides of a leaf in a soft crown are lit the same way, or half of them would be dark.
    if (soft) shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));
  };
  material.customProgramCacheKey = () => `own-tree-${leaves}-${soft}`;
  const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: source.map, alphaTest: source.alphaTest, side: source.side });
  shadow.onBeforeCompile = (shader) => move(shader, wind, leaves);
  shadow.customProgramCacheKey = () => `own-tree-shadow-${leaves}`;
  return { material, shadow };
}
