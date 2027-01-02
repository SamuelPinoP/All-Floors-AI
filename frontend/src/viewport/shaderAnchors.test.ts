import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// The surfaces are three.js' own shaders with parts put in. A part whose place is gone is left out without a word.
const sources = readdirSync(__dirname, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .map((file) => ({ file, code: readFileSync(join(__dirname, file), "utf8") }));

describe("the places in three.js' shaders that the viewport puts its own parts in", () => {
  it("are all still there", () => {
    const gone = sources.flatMap(({ file, code }) => [...code.matchAll(/#include <(\w+)>/g)].filter(([, name]) => !(name in THREE.ShaderChunk)).map(([, name]) => `${file}: ${name}`));
    expect(gone).toEqual([]);
  });

  it("hold the lines that skin and rocks change", () => {
    const { lights_physical_pars_fragment: physical, lights_fragment_begin: lights, normal_fragment_begin: normal } = THREE.ShaderChunk;
    expect(physical).toContain("vec3 irradiance = dotNL * directLight.color;");
    expect(physical).toContain("reflectedLight.directDiffuse += irradiance * diffuseBRDF");
    expect(lights).toContain("#if defined( RE_IndirectDiffuse )");
    expect(normal).toContain("gl_FrontFacing ? 1.0 : - 1.0");
  });
});
