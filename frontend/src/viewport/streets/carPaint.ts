import * as THREE from "three";

/** Paint as car makers mix it: deep, with the hue someone chose. */
export function carPaint(colour: THREE.Color): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  colour.getHSL(hsl);
  // Greys may be as light as white; a strong hue looks right only when it is dark.
  const strong = THREE.MathUtils.smoothstep(hsl.s, 0.12, 0.45);
  return new THREE.Color().setHSL(hsl.h, hsl.s * (1 - strong * 0.22), hsl.l * (1 - strong) + Math.min(hsl.l * 0.72, 0.40) * strong);
}
