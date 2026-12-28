import * as THREE from "three";
import { expect, it } from "vitest";
import { PLAIN_LOOK, type Element } from "../../engine/spells";
import { dyed, dyeOf, ownColour, PLAIN } from "./dye";

const looks = (element: Element, look = {}) => dyeOf({ element, look: { ...PLAIN_LOOK, ...look } });
const hue = (colour: THREE.Color) => { const hsl = { h: 0, s: 0, l: 0 }; new THREE.Color(...colour.toArray()).multiplyScalar(0.5).getHSL(hsl, THREE.LinearSRGBColorSpace); return hsl.h * 360; };

it("turns the light of each kind into the colour that was chosen, and leaves white alone", () => {
  for (const [element, light] of [["ice", new THREE.Color(0.42, 0.8, 1)], ["fire", new THREE.Color(1, 0.42, 0.1)], ["lightning", new THREE.Color(0.52, 0.64, 1)]] as const) {
    for (const [colour, wanted] of [["#00ff00", 120], ["#ff0000", 0], ["#0000ff", 240]] as const) {
      const now = hue(dyed(light, looks(element, { color: colour })));
      expect(Math.min(Math.abs(now - wanted), 360 - Math.abs(now - wanted)), `${element} in ${colour}`).toBeLessThan(14);
    }
    const white = dyed(new THREE.Color(1, 1, 1), looks(element, { color: "#ff0000" }));
    expect(Math.max(white.r, white.g, white.b) - Math.min(white.r, white.g, white.b)).toBeLessThan(1e-6);
  }
});

it("changes nothing in a spell without a look, or in its own colour", () => {
  expect(dyeOf({ element: "ice" })).toBe(PLAIN);
  expect(looks("fire")).toEqual(PLAIN);
  const own = looks("ice", { color: ownColour("ice") }), light = new THREE.Color(0.42, 0.8, 1), now = dyed(light, own);
  for (const part of ["r", "g", "b"] as const) expect(now[part]).toBeCloseTo(light[part], 1);
});

it("makes a light brighter, a dark colour less bright, and no light below nothing", () => {
  const light = new THREE.Color(1, 0.42, 0.1);
  expect(dyed(light, looks("fire", { bright: 2 })).toArray()).toEqual([2, 0.84, 0.2]);
  const sum = (colour: THREE.Color) => colour.r + colour.g + colour.b;
  expect(sum(dyed(light, looks("fire", { color: "#004000" })))).toBeLessThan(sum(dyed(light, looks("fire", { color: "#00ff00" }))) * 0.5);
  for (const color of ["#00ff00", "#0000ff", "#ff00ff"]) expect(Math.min(...dyed(light, looks("fire", { color })).toArray())).toBeGreaterThanOrEqual(0);
});

it("gives a white spell no colour at all", () => {
  const white = dyed(new THREE.Color(1, 0.42, 0.1), looks("fire", { color: "#ffffff" }));
  expect(Math.max(...white.toArray()) - Math.min(...white.toArray())).toBeLessThan(0.02);
});

it("leaves the colour of a ship to the ship, but not in its picture", () => {
  expect(looks("ghost", { color: "#ff0000" })).toEqual(PLAIN);
  expect(dyeOf({ element: "ghost", look: { ...PLAIN_LOOK, color: "#ff0000" } }, true).turn).not.toBe(0);
});
