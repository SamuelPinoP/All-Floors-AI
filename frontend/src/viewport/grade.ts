import * as THREE from "three";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mixRgb, smooth, type RGB, type SkyState } from "./skyModel";

/**
 * How a finished picture is coloured, the way a film is graded after it was shot. All of it works on what the eye sees,
 * from 0 for black to 1 for white, and none of it takes detail from the darkest or the brightest places.
 */
export interface Grade {
  /** What black becomes, so that shade keeps its drawing. */
  black: RGB;
  /** What the dark half and the bright half of the picture are multiplied with. */
  shade: RGB;
  bright: RGB;
  /** How far light and dark stand apart, and how strong colours are. 1 changes nothing. */
  contrast: number;
  colour: number;
}

type Look = [black: RGB, shade: RGB, bright: RGB, contrast: number, colour: number];
const LOOKS = {
  // Early: cool, soft shade that the sun hasn't reached, and peach where it has.
  dawn: [[0.014, 0.017, 0.027], [0.93, 0.985, 1.1], [1.055, 1.0, 0.925], 1.02, 1.04],
  // Noon: clean and crisp, with a little of the blue sky in the shade.
  noon: [[0.006, 0.008, 0.012], [0.965, 1.0, 1.045], [1.03, 1.01, 0.975], 1.1, 1.08],
  // Evening: gold on everything the sun still finds, and violet where it doesn't.
  sunset: [[0.013, 0.01, 0.02], [0.985, 0.95, 1.075], [1.075, 0.995, 0.885], 1.06, 1.08],
  // Under clouds: silver, quiet and soft.
  cloudy: [[0.01, 0.013, 0.018], [0.95, 0.995, 1.05], [1.0, 1.01, 1.015], 1.02, 0.95],
  night: [[0.008, 0.012, 0.024], [0.89, 0.975, 1.14], [1.03, 1.0, 0.955], 1.0, 0.94],
} satisfies Record<string, Look>;

const between = (a: Look, b: Look, t: number): Look =>
  [mixRgb(a[0], b[0], t), mixRgb(a[1], b[1], t), mixRgb(a[2], b[2], t), a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t];

/** The grade of one moment: of the hour first, then of the clouds, then of the night. */
export function gradeOf({ sunDirection, night, cloud, rain }: Pick<SkyState, "sunDirection" | "night" | "cloud" | "rain">, hour: number): Grade {
  const height = Math.asin(Math.max(-1, Math.min(1, sunDirection[1]))) * 180 / Math.PI;
  const low: Look = between(LOOKS.dawn, LOOKS.sunset, smooth(11, 13, hour));
  let look = between(low, LOOKS.noon, smooth(14, 38, height));
  look = between(look, LOOKS.cloudy, smooth(0.5, 0.95, Math.max(cloud, rain * 1.1)) * 0.9);
  look = between(look, LOOKS.night, night);
  const [black, shade, bright, contrast, colour] = look;
  return { black, shade, bright, contrast, colour };
}

/** How much of the light in the open comes from the sun itself, from 0 under clouds and at night to 1. */
export const sunShare = ({ lightIntensity, night }: Pick<SkyState, "lightIntensity" | "night">) => smooth(0.5, 3, lightIntensity) * (1 - night);

const GRADE = `
  uniform vec3 gradeBlack, gradeShade, gradeBright;
  uniform float gradeContrast, gradeColour;
  /** Takes light as the screen gives it, and gives it back. */
  vec3 graded(vec3 light) {
    vec3 seen = pow(clamp(light, 0.0, 1.0), vec3(1.0 / 2.2));
    float grey = dot(seen, vec3(0.2126, 0.7152, 0.0722));
    seen *= mix(gradeShade, gradeBright, smoothstep(0.12, 0.78, grey));
    grey = dot(seen, vec3(0.2126, 0.7152, 0.0722));
    // Dull colours gain more than those that are strong already, so a red flower stays a flower.
    float most = max(seen.r, max(seen.g, seen.b)), least = min(seen.r, min(seen.g, seen.b)), strong = most > 0.0 ? (most - least) / most : 0.0;
    seen = grey + (seen - grey) * (1.0 + (gradeColour - 1.0) * (gradeColour > 1.0 ? 1.4 - strong : 1.0));
    // An S around the middle, which is flat at both ends: black and white stay where they are, and nothing is cut off.
    vec3 whole = clamp(seen, 0.0, 1.0);
    seen = max(seen, 0.0) + (gradeContrast - 1.0) * 4.0 * whole * (1.0 - whole) * (whole - 0.45);
    seen = gradeBlack + seen * (1.0 - gradeBlack);
    // The brightest places bend towards white and don't run into it.
    seen = mix(seen, 0.86 + 0.13 * (1.0 - exp(-(seen - 0.86) / 0.13)), step(0.86, seen));
    return pow(max(seen, 0.0), vec3(2.2));
  }`;

/** The last step: light becomes colours for a screen, graded for the hour. It takes the place of a step that was there before, so it costs next to nothing. */
export class GradePass extends OutputPass {
  constructor() {
    super();
    const { uniforms, material } = this as unknown as { uniforms: Record<string, THREE.IUniform>; material: THREE.RawShaderMaterial };
    Object.assign(uniforms, {
      gradeBlack: { value: new THREE.Vector3() }, gradeShade: { value: new THREE.Vector3(1, 1, 1) }, gradeBright: { value: new THREE.Vector3(1, 1, 1) },
      gradeContrast: { value: 1 }, gradeColour: { value: 1 },
    });
    const code = material.fragmentShader, end = code.indexOf("// color space"), start = code.indexOf("void main()");
    if (end < 0 || start < 0) throw new Error("three.js changed its last step; update grade.ts.");
    material.fragmentShader = `${code.slice(0, start)}${GRADE}\n${code.slice(start, end)}gl_FragColor.rgb = graded( gl_FragColor.rgb );\n${code.slice(end)}`;
  }

  set({ black, shade, bright, contrast, colour }: Grade) {
    const { uniforms } = this as unknown as { uniforms: Record<string, THREE.IUniform> };
    uniforms.gradeBlack.value.set(...black);
    uniforms.gradeShade.value.set(...shade);
    uniforms.gradeBright.value.set(...bright);
    uniforms.gradeContrast.value = contrast;
    uniforms.gradeColour.value = colour;
  }
}
