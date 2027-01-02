import * as THREE from "three";
import type { PartAsk } from "../../lib/partTalk";
import { boxOf, cut, painted, posed, spotOf, without, topOf, turningAt, type Draft, type Part, type Vec3 } from "./draft";

/** How far a door or a lid opens, in radians. */
const WIDE = 1.05;
const plain = (name: string) => name.toLowerCase().replace(/^(?:sm|m)[_ ]/, "").replaceAll("_", " ").replace(/ \d+$/, "").trim();
const SIDES = / (f|r)(l|r)$/;

/** A part's own words, without which of several it is. */
const wordsOf = (part: Part) => plain(part.name).replace(SIDES, "");
const meant = (words: string, part: string) => words === part || words === `${part}s` || words.split(" ").includes(part) || words.replaceAll(" ", "") === part.replaceAll(" ", "");

function which(draft: Draft, { part, side }: PartAsk): Part[] {
  // Wheels are the four it stands on, and not the steering wheel.
  const exact = draft.filter((one) => [part, `${part}s`].includes(wordsOf(one))), all = exact.length ? exact : draft.filter((one) => meant(wordsOf(one), part)), middle = boxOf(draft).getCenter(new THREE.Vector3());
  const chosen = all.filter((one) => {
    const code = SIDES.exec(plain(one.name)), at = boxOf([one]).getCenter(new THREE.Vector3());
    // Where it is by name, or else by where it stands: a model looks along +Z, and its left is at +X.
    const front = code ? code[1] === "f" : at.z > middle.z, left = code ? code[2] === "l" : at.x > middle.x;
    return (side.front === undefined || side.front === front) && (side.left === undefined || side.left === left);
  });
  return chosen.length ? chosen : all;
}

/** Turns a part around its own origin, where its hinge is: doors away from the middle, lids up. */
function opened(draft: Draft, part: Part, open: boolean): Draft {
  if (!open) return posed(draft, part.id, { turn: [0, 0, 0, 1] });
  const model = boxOf(draft), closed = { ...part, turn: [0, 0, 0, 1] as Part["turn"] }, hinge = new THREE.Vector3(...part.position), box = boxOf([closed]), size = box.getSize(new THREE.Vector3());
  // What is taller than it is thick swings sideways. What lies flat lifts.
  const upright = size.y > Math.min(size.x, size.z) * 1.6 && !/bonnet|boot|lid|hatch/.test(plain(part.name)), arm = box.getCenter(new THREE.Vector3()).sub(hinge);
  // A side that somebody chose says which way it lifts.
  const over = part.pinned ? Math.abs(arm.z) >= Math.abs(arm.x) : size.x >= size.z * 0.6, axis = upright ? new THREE.Vector3(0, 1, 0) : over ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const middle = model.getCenter(new THREE.Vector3()), score = (angle: number) => {
    const at = box.getCenter(new THREE.Vector3()).sub(hinge).applyAxisAngle(axis, angle).add(hinge);
    return upright ? Math.hypot(at.x - middle.x, (at.z - middle.z) * 0.2) : at.y;
  };
  const angle = score(WIDE) >= score(-WIDE) ? WIDE : -WIDE;
  return posed(draft, part.id, { turn: new THREE.Quaternion().setFromAxisAngle(axis, angle).toArray() as Part["turn"] });
}

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);

/** Does what was asked of a part. Without that part it says which ones there are. */
export function doPartTalk(whole: Draft, ask: PartAsk, label: string): { draft: Draft; reply: string } | { missing: string } {
  let draft = whole, parts = which(whole, ask);
  if (!parts.length && ask.part === "roof") {
    // Its roof is one piece with its body until somebody means it.
    const body = whole.find((one) => wordsOf(one) === "body") ?? whole[0], top = topOf(body), made = top && cut(whole, body.id, top, "Roof");
    if (made) { draft = made.draft; parts = draft.filter(({ id }) => id === made.id); }
  }
  let next = draft;
  if (parts.length) {
    if (ask.remove && parts.length === draft.length) return { missing: `That is all there is of ${label}. Delete it instead.` };
    for (const part of parts) {
      if (ask.look) next = painted(next, part.id, 0, ask.look, false);
      if (ask.grow) next = grown(next, part, ask.grow);
      if (ask.hinge) next = turningAt(next, part.id, spotOf(part, ask.hinge));
      if (ask.move) next = opened(next, part, ask.move === "open");
      if (ask.remove) next = without(next, part.id);
    }
  } else if (ask.look) {
    // Words for a surface, such as its glass, wherever that is.
    for (const part of draft) part.skins.forEach(({ surface }, i) => { if (meant(plain(surface.name).replace(/^car /, ""), ask.part)) next = painted(next, part.id, i, ask.look!, false); });
  }
  if (next === draft) return { missing: `${label} has no part called "${ask.part}". Its parts are ${list([...new Set(draft.map(wordsOf))].slice(0, 12))}. Press Edit to change it by hand.` };
  const what = parts.length === 1 ? parts[0].name.toLowerCase() : `${parts.length ? `${parts.length} ` : ""}${ask.part}${parts.length > 1 ? "s" : ""}`;
  if (ask.hinge) return { draft: next, reply: `The ${what} of ${label} ${parts.length > 1 ? "turn" : "turns"} around ${parts.length > 1 ? "their" : "its"} ${ask.done} now. Say "open the ${what}" to see it, or place the point by hand with Turning point in Edit.` };
  return { draft: next, reply: ask.remove ? `I took the ${what} off ${label}.` : ask.move ? `The ${what} of ${label} ${parts.length > 1 ? "are" : "is"} ${ask.done}.` : `I made the ${what} of ${label} ${ask.done}.` };
}

/** Larger or smaller around its middle, so wheels stay on their axles. */
function grown(draft: Draft, part: Part, by: Vec3): Draft {
  const before = boxOf([part]).getCenter(new THREE.Vector3()), scale = part.scale.map((side, i) => side * by[i]) as Vec3, there = boxOf([{ ...part, scale }]).getCenter(new THREE.Vector3());
  return posed(draft, part.id, { scale, position: new THREE.Vector3(...part.position).add(before.sub(there)).toArray() });
}

