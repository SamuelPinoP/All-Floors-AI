import * as THREE from "three";
import type { Hole } from "./frames";
import { numerals, numberWidth } from "./lettering";
import { BRASSWORK, STEEL, upright } from "./parts";
import { paint, type Paint, type Side } from "./shape";

/** The small things on a wall that people use: a number, a bell, somewhere for letters, air and water. Each is drawn for somebody who stands in front of it. */

const WHITE = paint("plain", "#e9e6dd"), BLACK = paint("plain", "#15171a"), GREY = paint("plain", "#a3a7a8"), BRUSHED = paint("enamel", "#a8acae"), CAST = paint("plain", "#3a3d40");
const LIT = new THREE.Color("#ffdca6");

/** Whether nothing else is on a stretch of wall. `around` is how much room a window's frame and shutters take beside it. */
export function free(side: Side, holes: readonly Hole[], u0: number, v0: number, u1: number, v1: number, around = 0.2): boolean {
  return u0 > 0.3 && u1 < side.width - 0.3 && holes.every((hole) => u1 < hole.u0 - around || u0 > hole.u1 + around || v1 < hole.v0 - 0.12 || v0 > hole.v1 + 0.25);
}

/** The first of some places along a wall where a thing `wide` metres wide fits between the windows. */
export const spot = (side: Side, holes: readonly Hole[], places: readonly number[], wide: number, v0: number, v1: number, around?: number): number | null =>
  places.find((u) => free(side, holes, u - wide / 2, v0, u + wide / 2, v1, around)) ?? null;

/** A screw with a slot. */
function screw(side: Side, u: number, v: number, o: number, look: Paint, radius = 0.005) {
  side.boss(u, v, o - 0.001, o + 0.0022, radius, look, 8);
  side.quad(u - radius * 0.8, v - 0.0007, u + radius * 0.8, v + 0.0007, BLACK, o + 0.0025);
}

/** The number of the house, in enamel on iron. */
export function numberPlate(side: Side, u: number, v: number, number: number, high = 0.1) {
  const wide = numberWidth(number, high) / 2 + 0.045, tall = high / 2 + 0.035;
  side.soft(u - wide, v - tall, 0, u + wide, v + tall, 0.009, paint("enamel", "#1f3a5f"), 0.004);
  for (const [low, top, a, b] of [[-tall + 0.01, -tall + 0.0135, -wide + 0.01, wide - 0.01], [tall - 0.0135, tall - 0.01, -wide + 0.01, wide - 0.01], [-tall + 0.01, tall - 0.01, -wide + 0.01, -wide + 0.0135], [-tall + 0.01, tall - 0.01, wide - 0.0135, wide - 0.01]]) side.quad(u + a, v + low, u + b, v + top, WHITE, 0.0096);
  numerals(side, number, u, v - high / 2, high, 0.008, 0.0105, WHITE);
  for (const way of [-1, 1]) screw(side, u + way * (wide - 0.022), v, 0.009, BRASSWORK);
}

/** Large figures of metal that stand off the wall. */
export function bigNumber(side: Side, u: number, v: number, number: number, high: number, look: Paint = BRUSHED, o = 0) {
  numerals(side, number, u, v, high, o + 0.012, o + 0.03, look);
}

/** A push in a brass plate. */
export function bell(side: Side, u: number, v: number) {
  side.soft(u - 0.03, v - 0.055, 0, u + 0.03, v + 0.055, 0.007, BRASSWORK, 0.004);
  side.boss(u, v, 0.006, 0.013, 0.02, BRASSWORK, 18, 0.5);
  side.boss(u, v, 0.012, 0.017, 0.011, WHITE, 14, 0.6);
  for (const way of [-1, 1]) screw(side, u, v + way * 0.042, 0.007, BRASSWORK, 0.0045);
}

/** A box for letters, with a flap under a small roof, a lock, and a rail for the newspaper. */
export function letterBox(side: Side, u: number, v: number, look: Paint) {
  const w = 0.17, h = 0.27, d = 0.11;
  side.soft(u - w, v, 0, u + w, v + h, d, look, 0.008);
  // The lid leans, so rain runs off it.
  const lid = (o: number, up: number) => [side.at(u - w - 0.012, v + h + up, o), side.at(u + w + 0.012, v + h + up, o)] as const, [a, b] = lid(0, 0.055), [c, e] = lid(d + 0.03, 0.004), [f, g] = lid(0, 0.045), [i, j] = lid(d + 0.03, -0.006);
  side.shape.face([c, e, b, a], look); side.shape.face([j, i, f, g], look); side.shape.face([i, j, e, c], look); side.shape.face([j, g, b, e], look); side.shape.face([f, i, c, a], look);
  side.soft(u - 0.13, v + h - 0.075, d - 0.004, u + 0.13, v + h - 0.028, d + 0.008, { ...look, colour: look.colour.clone().multiplyScalar(0.85) }, 0.004);
  side.quad(u - 0.13, v + h - 0.083, u + 0.13, v + h - 0.076, BLACK, d + 0.001);
  // A horn of brass on its door, as old ones have, and the lock.
  side.boss(u, v + 0.105, d - 0.002, d + 0.006, 0.028, BRASSWORK, 16, 0.6);
  side.boss(u + 0.13, v + 0.1, d - 0.002, d + 0.007, 0.011, BRASSWORK, 12);
  side.quad(u + 0.1285, v + 0.094, u + 0.1315, v + 0.106, BLACK, d + 0.0075);
  for (const way of [-1, 1]) side.shape.tube([side.at(u + way * 0.12, v + 0.005, 0.02), side.at(u + way * 0.12, v - 0.05, 0.02), side.at(u + way * 0.12, v - 0.075, 0.045), side.at(u + way * 0.12, v - 0.05, 0.075)], 0.006, look, 6);
  side.shape.tube([side.at(u - 0.12, v - 0.075, 0.045), side.at(u + 0.12, v - 0.075, 0.045)], 0.006, look, 6);
}

/** A grille of iron that lets air in under a floor. */
export function airBrick(side: Side, u: number, v: number, o = 0, look: Paint = CAST) {
  const w = 0.11, h = 0.07;
  side.quad(u - w + 0.01, v - h + 0.01, u + w - 0.01, v + h - 0.01, BLACK, o + 0.001);
  for (const [a, b, c, d] of [[-w, -h, w, -h + 0.014], [-w, h - 0.014, w, h], [-w, -h + 0.014, -w + 0.014, h - 0.014], [w - 0.014, -h + 0.014, w, h - 0.014]]) side.soft(u + a, v + b, o, u + c, v + d, o + 0.008, look, 0.003);
  for (let i = 1; i < 8; i++) side.soft(u - w + 0.014 + (w * 2 - 0.028) * i / 8 - 0.005, v - h + 0.014, o, u - w + 0.014 + (w * 2 - 0.028) * i / 8 + 0.005, v + h - 0.014, o + 0.006, look, 0.002, "v");
  side.soft(u - w + 0.014, v - 0.006, o, u + w - 0.014, v + 0.006, o + 0.007, look, 0.002);
}

/** Slats in a frame, where a kitchen or a plant room breathes out. */
export function louvre(side: Side, u0: number, v0: number, u1: number, v1: number, look: Paint = GREY, o = 0) {
  const rim = Math.min(0.04, (u1 - u0) * 0.1), deep = Math.min(0.05, (v1 - v0) * 0.2), count = Math.max(4, Math.round((v1 - v0) / 0.055)), step = (v1 - v0 - rim * 2) / count;
  side.quad(u0 + rim, v0 + rim, u1 - rim, v1 - rim, BLACK, o + 0.002);
  for (const [a, b, c, d] of [[u0, v0, u1, v0 + rim], [u0, v1 - rim, u1, v1], [u0, v0 + rim, u0 + rim, v1 - rim], [u1 - rim, v0 + rim, u1, v1 - rim]]) side.soft(a, b, o, c, d, o + deep, look, 0.006);
  for (let i = 0; i < count; i++) {
    const low = v0 + rim + step * i, at = (u: number, v: number, out: number) => side.at(u, v, o + out), [a, b] = [u0 + rim, u1 - rim];
    side.shape.face([at(a, low + 0.004, deep - 0.006), at(b, low + 0.004, deep - 0.006), at(b, low + step * 0.9, 0.006), at(a, low + step * 0.9, 0.006)], look);
    side.shape.face([at(a, low, deep - 0.006), at(b, low, deep - 0.006), at(b, low + 0.004, deep - 0.006), at(a, low + 0.004, deep - 0.006)], look);
  }
}

/** A tap for the garden, on a pipe that comes out of the wall. */
export function tap(side: Side, u: number, v: number, o = 0) {
  side.boss(u, v, o, o + 0.012, 0.032, BRASSWORK, 16);
  side.shape.tube([side.at(u, v, o), side.at(u, v, o + 0.07), side.at(u, v - 0.012, o + 0.095), side.at(u, v - 0.05, o + 0.105)], 0.0115, BRASSWORK, 10);
  side.shape.tube([side.at(u, v - 0.045, o + 0.104), side.at(u, v - 0.062, o + 0.106)], 0.015, BRASSWORK, 10);
  side.shape.tube([side.at(u, v, o + 0.05), side.at(u, v + 0.045, o + 0.05)], 0.008, BRASSWORK, 8);
  side.soft(u - 0.034, v + 0.042, o + 0.042, u + 0.034, v + 0.054, o + 0.058, paint("enamel", "#9c2f28"), 0.005, "u", true);
  side.shape.post(...upright(side, u, v + 0.05, v + 0.06, o + 0.05), 0.011, BRASSWORK, 10);
  // A hose on its hook.
  const coil = Array.from({ length: 61 }, (_, i) => { const a = i / 60 * Math.PI * 6, r = 0.13 + i / 60 * 0.03; return side.at(u + 0.34 + Math.cos(a) * r * 0.85, v - 0.06 + Math.sin(a) * r, o + 0.035 + i / 60 * 0.05); });
  side.shape.tube(coil, 0.009, paint("plain", "#4f6f45"), 7);
  side.soft(u + 0.27, v + 0.045, o, u + 0.41, v + 0.065, o + 0.11, CAST, 0.006);
}

/** The cupboard of the gas or electricity meter. */
export function meterBox(side: Side, u: number, v: number, o = 0) {
  const w = 0.21, h = 0.29, white = paint("plain", "#d8d7d0");
  side.soft(u - w, v - h, o, u + w, v + h, o + 0.03, white, 0.01);
  side.soft(u - w + 0.03, v - h + 0.03, o + 0.02, u + w - 0.03, v + h - 0.03, o + 0.04, white, 0.006);
  for (const way of [-1, 1]) side.soft(u - w + 0.018, v + way * 0.17 - 0.022, o + 0.026, u - w + 0.036, v + way * 0.17 + 0.022, o + 0.044, white, 0.004);
  side.boss(u + w - 0.06, v, o + 0.038, o + 0.045, 0.012, BLACK, 3);
  for (let i = 0; i < 4; i++) side.quad(u - 0.06, v + 0.16 + i * 0.016, u + 0.06, v + 0.167 + i * 0.016, BLACK, o + 0.0405);
}

/** Where a boiler breathes out. */
export function flue(side: Side, u: number, v: number) {
  side.boss(u, v, 0, 0.014, 0.085, WHITE, 20);
  side.shape.tube([side.at(u, v, 0.01), side.at(u, v, 0.13)], 0.05, WHITE, 16);
  side.boss(u, v, 0.128, 0.131, 0.05, BLACK, 16);
  side.boss(u, v, 0.15, 0.157, 0.055, WHITE, 16);
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2, x = u + Math.cos(a) * 0.043, y = v + Math.sin(a) * 0.043; side.soft(x - 0.004, y - 0.004, 0.12, x + 0.004, y + 0.004, 0.152, WHITE, 0.002, "o", true); }
}

/** An iron for muddy boots, set in the ground beside the step. */
export function scraper(side: Side, u: number, v: number, o: number) {
  for (const way of [-1, 1]) {
    side.shape.tube([side.at(u + way * 0.13, v - 0.3, o), side.at(u + way * 0.13, v + 0.15, o), side.at(u + way * 0.145, v + 0.18, o), side.at(u + way * 0.165, v + 0.17, o)], 0.009, CAST, 8);
  }
  side.soft(u - 0.13, v + 0.07, o - 0.003, u + 0.13, v + 0.1, o + 0.003, CAST, 0.002, "u", true);
}

/** A mat of coconut fibre with a border. */
export function mat(side: Side, u0: number, u1: number, v: number, o0: number, o1: number) {
  side.soft(u0, v, o0, u1, v + 0.018, o1, paint("cloth", "#6b5334"), 0.007, "u", true);
  for (const [a, b, c, d] of [[u0 + 0.03, o0 + 0.03, u1 - 0.03, o0 + 0.045], [u0 + 0.03, o1 - 0.045, u1 - 0.03, o1 - 0.03], [u0 + 0.03, o0 + 0.045, u0 + 0.045, o1 - 0.045], [u1 - 0.045, o0 + 0.045, u1 - 0.03, o1 - 0.045]]) {
    const at = (u: number, o: number) => side.at(u, v + 0.0185, o);
    side.shape.face([at(a, d), at(c, d), at(c, b), at(a, b)], paint("cloth", "#2b2420"));
  }
}

/** A plate of steel with a bell and a name for every flat, a speaker and an eye. */
export function entryPanel(side: Side, u: number, v: number, flats: number, o = 0) {
  const rows = Math.min(8, Math.max(2, Math.ceil(flats / 2))), low = -rows * 0.034, w = 0.1, top = 0.17;
  side.soft(u - w - 0.012, v + low - 0.032, o, u + w + 0.012, v + top + 0.012, o + 0.012, paint("plain", "#33373a"), 0.005);
  side.soft(u - w, v + low - 0.02, o + 0.01, u + w, v + top, o + 0.018, BRUSHED, 0.003);
  const on = o + 0.018;
  side.boss(u, v + 0.125, on - 0.002, on + 0.006, 0.024, BLACK, 20, 0.5);
  side.boss(u, v + 0.125, on + 0.005, on + 0.008, 0.012, paint("enamel", "#26323c"), 14, 0.6);
  for (let i = 0; i < 5; i++) side.soft(u - 0.045, v + 0.045 + i * 0.01, on - 0.002, u + 0.045, v + 0.0495 + i * 0.01, on + 0.001, BLACK, 0.001);
  for (let row = 0; row < rows; row++) for (const way of [-1, 1]) {
    if (row * 2 + (way > 0 ? 1 : 0) >= flats) continue;
    const y = v + 0.015 - row * 0.034, x = u + way * 0.05;
    // Names on lit paper, and a button beside each.
    side.light(x - 0.034, y - 0.009, x + 0.018, y + 0.009, on + 0.001, LIT);
    for (const [a, b] of [[-0.028, -0.006], [-0.002, 0.008]]) side.quad(x + a, y - 0.002, x + b, y + 0.003, BLACK, on + 0.0016);
    side.boss(x + 0.032, y, on - 0.001, on + 0.004, 0.0085, STEEL, 12, 0.6);
  }
  for (const a of [-1, 1]) for (const b of [low - 0.01, top - 0.012]) screw(side, u + a * (w - 0.01), v + b, on, BRUSHED, 0.004);
}

/** Letter boxes for everybody in the house, in one frame. */
export function letterBoxes(side: Side, u: number, v: number, across: number, down: number, o = 0) {
  const w = 0.27, h = 0.13, left = u - across * w / 2, low = v - down * h / 2, shell = paint("plain", "#4a5054");
  side.soft(left - 0.025, low - 0.025, o, left + across * w + 0.025, low + down * h + 0.025, o + 0.1, shell, 0.006);
  for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
    const a = left + i * w + 0.004, b = low + j * h + 0.004, c = a + w - 0.008, d = b + h - 0.008, on = o + 0.1;
    side.soft(a, b, on - 0.004, c, d, on + 0.006, BRUSHED, 0.003);
    side.soft(a + 0.02, d - 0.04, on + 0.004, c - 0.02, d - 0.014, on + 0.011, GREY, 0.003);
    side.quad(a + 0.02, d - 0.0445, c - 0.02, d - 0.041, BLACK, on + 0.0065);
    side.quad(a + 0.02, b + 0.018, a + 0.1, b + 0.038, WHITE, on + 0.0066);
    side.boss(c - 0.03, b + 0.028, on + 0.004, on + 0.012, 0.0085, STEEL, 10);
  }
}

/** Where the fire brigade connects its hoses, behind a red door with a pane. */
export function dryRiser(side: Side, u: number, v: number, o = 0) {
  const red = paint("enamel", "#a8241d"), w = 0.3, h = 0.2;
  for (const [a, b, c, d] of [[-w, -h, w, -h + 0.03], [-w, h - 0.03, w, h], [-w, -h + 0.03, -w + 0.03, h - 0.03], [w - 0.03, -h + 0.03, w, h - 0.03]]) side.soft(u + a, v + b, o, u + c, v + d, o + 0.035, red, 0.006);
  side.quad(u - w + 0.03, v - h + 0.03, u + w - 0.03, v + h - 0.03, paint("plain", "#5d6164"), o + 0.002);
  for (const way of [-1, 1]) {
    side.boss(u + way * 0.13, v - 0.02, o, o + 0.055, 0.052, BRASSWORK, 18, 0.15);
    side.boss(u + way * 0.13, v - 0.02, o + 0.05, o + 0.062, 0.058, red, 18, 0.5);
    for (const turn of [-1, 1]) side.soft(u + way * 0.13 + turn * 0.055 - 0.012, v - 0.03, o + 0.03, u + way * 0.13 + turn * 0.055 + 0.012, v - 0.01, o + 0.055, BRASSWORK, 0.004, "u", true);
  }
  side.quad(u - 0.2, v + 0.075, u + 0.2, v + 0.125, WHITE, o + 0.004);
  for (let i = 0; i < 9; i++) side.quad(u - 0.17 + i * 0.038, v + 0.088, u - 0.145 + i * 0.038, v + 0.112, red, o + 0.0045);
}

/** A camera under a small hood. */
export function camera(side: Side, u: number, v: number, o = 0) {
  side.boss(u, v, o, o + 0.02, 0.045, WHITE, 16);
  side.shape.tube([side.at(u, v, o), side.at(u, v, o + 0.07), side.at(u, v - 0.03, o + 0.1)], 0.014, WHITE, 8);
  side.soft(u - 0.035, v - 0.085, o + 0.05, u + 0.035, v - 0.025, o + 0.24, WHITE, 0.012, "o", true);
  side.boss(u, v - 0.055, o + 0.235, o + 0.243, 0.024, BLACK, 14);
}
