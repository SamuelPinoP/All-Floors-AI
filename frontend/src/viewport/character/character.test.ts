import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { sculptFigure } from "./figure";
import { bendLeg, step, stride } from "./gait";
import { EXPLORER, GUIDE } from "./look";
import { figureGeometry, Person } from "./person";
import { ball, mesh } from "./sculpt";
import { JOINTS } from "./skeleton";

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

describe("figures", () => {
  for (const [name, look] of Object.entries({ explorer: EXPLORER, guide: GUIDE })) {
    it(`models the ${name} life-sized, standing on the ground, with every point held by bones`, () => {
      const figure = sculptFigure(look, 2.6), heights = figure.position.filter((_, i) => i % 3 === 1);
      expect(Math.min(...heights)).toBeGreaterThan(-0.01);
      expect(Math.max(...heights)).toBeGreaterThan(1.7);
      expect(Math.max(...heights)).toBeLessThan(1.9);
      for (let i = 0; i < figure.skinWeight.length; i += 4) {
        const held = figure.skinWeight[i] + figure.skinWeight[i + 1] + figure.skinWeight[i + 2] + figure.skinWeight[i + 3];
        expect(held).toBeCloseTo(1, 4);
      }
      expect(Math.max(...figure.skinIndex)).toBeLessThan(Object.keys(JOINTS).length);
    });
  }

  it("keeps both boots on a slope while standing", () => {
    const person = new Person(figureGeometry(sculptFigure(EXPLORER, 3)), new THREE.MeshBasicMaterial());
    for (let i = 0; i < 90; i++) person.animate(1 / 30, { speed: 0, height: 0 }, (ahead) => ahead * 0.4);
    person.group.updateMatrixWorld(true);
    let boots = 0;
    person.group.traverse((part) => {
      if (!(part instanceof THREE.Bone) || part.children.length || part.getWorldPosition(new THREE.Vector3()).y > 0.4) return;
      const at = part.getWorldPosition(new THREE.Vector3());
      // An ankle sits this far above the sole, and the person faces -z.
      expect(at.y - JOINTS.footL[1] - -at.z * 0.4).toBeCloseTo(0, 1);
      boots += 1;
    });
    expect(boots).toBe(2);
    person.dispose();
  });
});
