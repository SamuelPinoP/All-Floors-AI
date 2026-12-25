import * as THREE from "three";

/** Ways to draw the world while building it: as it is, shapes without colour, colours without light, or edges. */
export type WorldLook = "finished" | "clay" | "colors" | "wireframe";
const NAMES: Partial<Record<WorldLook, string>> = { clay: "WORLD_CLAY", colors: "WORLD_COLORS" };

/** Teaches every built-in material the looks. A material only draws in one once it defines its name. */
export function installWorldLook(chunks: Record<string, string>) {
  chunks.lights_physical_fragment = `
#ifdef WORLD_CLAY
  diffuseColor.rgb = vec3( 0.52 );
  roughnessFactor = 0.95;
  metalnessFactor = 0.0;
  totalEmissiveRadiance = vec3( 0.0 );
#endif
${chunks.lights_physical_fragment}`;
  chunks.opaque_fragment = `
#ifdef WORLD_COLORS
  outgoingLight = diffuseColor.rgb;
#endif
${chunks.opaque_fragment}`;
  // The colours are the ones that were picked, so neither film nor haze changes them.
  for (const name of ["tonemapping_fragment", "fog_fragment"]) chunks[name] = `#ifndef WORLD_COLORS\n${chunks[name]}\n#endif`;
}

type Drawn = THREE.Material & { defines?: Record<string, unknown>; wireframe?: boolean };

/** Draws everything under `root` in a look. Cheap when nothing changed, so new things can be caught every frame. */
export function applyLook(root: THREE.Object3D, look: WorldLook) {
  const name = NAMES[look], edges = look === "wireframe";
  root.traverse((object) => {
    const { material } = object as THREE.Mesh;
    if (!material || !(object as THREE.Mesh).isMesh) return;
    for (const one of (Array.isArray(material) ? material : [material]) as Drawn[]) {
      if ((one as unknown as THREE.ShaderMaterial).isShaderMaterial) continue;
      if ("wireframe" in one && one.wireframe !== edges) one.wireframe = edges;
      const others = Object.entries(one.defines ?? {}).filter(([key]) => !Object.values(NAMES).includes(key));
      const has = Object.keys(one.defines ?? {}).length > others.length;
      if (name ? one.defines && name in one.defines : !has) continue;
      one.defines = Object.fromEntries(name ? [...others, [name, ""]] : others);
      one.needsUpdate = true;
    }
  });
}
