import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { bendLeg, step, stride } from "./gait";
import { EXPLORER, GUIDE } from "./look";
import { Person, type Doing } from "./person";
import { ball, mesh } from "./sculpt";
import { make } from "../people/make";
import { library } from "../people/people.testing";

describe("gait", () => {
  const speeds = [0.8, 1.4, 3, 4.2, 6, 7.5];

  it("moves a planted foot back exactly as fast as the body moves on", () => {
    for (const speed of speeds) {
      const { cycle, contact } = stride(speed), tick = 0.002;
      for (let p = 0.02; p < contact - 0.02; p += 0.03) {
        const slid = (step(speed, p + tick).forward - step(speed, p).forward) + speed * tick * cycle;
        expect(Math.abs(slid)).toBeLessThan(1e-9);
      }
    }
  });

  it("never lets a foot jump, sink or stretch further than a leg", () => {
    for (const speed of speeds) for (let p = 0; p < 1; p += 0.01) {
      const now = step(speed, p), next = step(speed, p + 0.01);
      expect(Math.hypot(next.forward - now.forward, next.up - now.up)).toBeLessThan(0.13);
      expect(now.up).toBeGreaterThanOrEqual(0);
      expect(Math.abs(now.forward)).toBeLessThan(0.75);
    }
  });

  it("bends a leg so the ankle lands on its target", () => {
    const leg = { upper: 0.42, lower: 0.41 };
    for (const [forward, side, down] of [[0, 0, 0.82], [0.3, 0.05, 0.7], [-0.35, -0.04, 0.6], [0.1, 0, 0.4]]) {
      const { thigh, knee, spread } = bendLeg(leg, forward, side, down);
      const shin = thigh - knee, reach = leg.upper * Math.cos(thigh) + leg.lower * Math.cos(shin);
      expect(leg.upper * Math.sin(thigh) + leg.lower * Math.sin(shin)).toBeCloseTo(forward, 1);
      expect(reach * Math.cos(spread)).toBeCloseTo(down, 1);
      expect(knee).toBeGreaterThan(0);
    }
  });
});

describe("sculpting", () => {
  it("puts every point on the surface with faces that look outwards", () => {
    const clay = mesh(ball([0, 0, 0], [0.1, 0.1, 0.1]), [-0.12, -0.12, -0.12], [0.12, 0.12, 0.12], 0.01), p = clay.positions;
    for (let i = 0; i < p.length; i += 3) expect(Math.hypot(p[i], p[i + 1], p[i + 2])).toBeCloseTo(0.1, 4);
    for (let i = 0; i < clay.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(p, clay.indices[i + k] * 3));
      expect(b.clone().sub(a).cross(c.clone().sub(a)).dot(a)).toBeGreaterThan(0);
    }
  });
});

describe("standing", () => {
  it("keeps both boots on a slope", async () => {
    const outfit = await make(library(), { look: EXPLORER, height: 1.8, face: "explorer", detail: "far" }), person = new Person(outfit), ankle = outfit.joints.footL[1];
    for (let i = 0; i < 90; i++) person.animate(1 / 30, { speed: 0, height: 0 }, (ahead) => ahead * 0.4);
    person.group.updateMatrixWorld(true);
    for (const name of ["footL", "footR"]) {
      const at = person.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      // An ankle sits this far above the sole, and the person faces -z.
      expect(at.y - ankle - -at.z * 0.4).toBeCloseTo(0, 1);
    }
    person.dispose();
  });

  it("sits on a bench, waves above the head and goes back to standing without a jump", async () => {
    const person = new Person(await make(library(), { look: EXPLORER, height: 1.8, face: "explorer", detail: "far" }));
    const at = (name: string) => { person.group.updateMatrixWorld(true); return person.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()); };
    const act = (doing: Doing, frames: number) => {
      let jump = 0, last = at("handR");
      for (let i = 0; i < frames; i++) { person.animate(1 / 60, { speed: 0, height: 0, doing, seat: 0.45 }, () => 0); const now = at("handR"); jump = Math.max(jump, now.distanceTo(last)); last = now; }
      return jump;
    };
    act("sit", 1);
    expect(at("hips").y).toBeGreaterThan(0.45);
    expect(at("hips").y).toBeLessThan(0.62);
    expect(at("footL").y).toBeLessThan(0.16);
    expect(act("wave", 90)).toBeLessThan(0.09);
    expect(at("handR").y).toBeGreaterThan(at("head").y - 0.05);
    expect(act("stand", 120)).toBeLessThan(0.09);
    expect(at("handR").y).toBeLessThan(1);
    person.dispose();
  });

  it("lets the arms hang beside the body, whatever pose it was modelled in", async () => {
    // Everybody starts at a moment of their own, and now and then that is one in which they lift a hand.
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const person = new Person(await make(library(), { look: GUIDE, height: 1.7, face: "guide", detail: "far" }));
    person.animate(1 / 30, { speed: 0, height: 0 }, () => 0);
    person.group.updateMatrixWorld(true);
    random.mockRestore();
    for (const side of ["L", "R"]) {
      const [shoulder, hand] = [`arm${side}`, `hand${side}`].map((name) => person.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()));
      expect(shoulder.y - hand.y).toBeGreaterThan(0.42);
      expect(Math.abs(hand.x)).toBeLessThan(0.34);
    }
    person.dispose();
  });
});
