import type { Lump, Skin, V3 } from "./clay";
import type { Blade, Body, Coloured, Eye, Hard, Joint, Limb, Sail } from "./beast";

export interface How { single?: boolean; soft?: number; wide?: number; cut?: boolean; skin?: Skin; way?: V3 }

/** Puts a body together, piece by piece. */
export class Maker {
  readonly joints: Joint[] = [];
  readonly lumps: Lump[] = [];
  readonly hard: Hard[] = [];
  readonly eyes: Eye[] = [];
  readonly sails: Sail[] = [];
  readonly blades: Blade[] = [];
  readonly limbs: Limb[] = [];

  constructor(readonly plan: Coloured) {}

  skin(color: V3 = this.plan.colors.body, more: Partial<Skin> = {}): Skin {
    const { hair, rough, relief, grain } = this.plan;
    return { color, hair, rough, relief, grain, glow: 0, mark: 1, ...more };
  }

  add(bone: string, a: V3, b: V3, ra: number, rb = ra, { single = false, soft = 0.05, wide = 1, cut = false, skin = this.skin(), way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] }: How = {}) {
    this.lumps.push({ bone, a, b, ra, rb, soft, wide, cut, skin, way, ...(single ? { single } : {}) });
  }

  joint(name: string, parent: string | null, at: V3): V3 {
    this.joints.push({ name, parent, at });
    return at;
  }

  /** One at the left and one at the right. `own` says that their parents are two as well. */
  pair(name: string, parent: string, at: V3, own = true): V3 {
    for (const [side, sign] of [["L", 1], ["R", -1]] as const) this.joints.push({ name: name + side, parent: own ? parent + side : parent, at: [at[0] * sign, at[1], at[2]] });
    return at;
  }

  grow(bone: string, line: V3[], ra: number, rb: number, color: V3, tip: V3, more: Partial<Hard> = {}) {
    this.hard.push({ bone, line, ra, rb, color, tip, rough: 0.35, rings: 0, both: true, ...more });
  }

  eye(bone: string, at: V3, r: number, look: V3, both = true) { this.eyes.push({ bone, at, r, look, both }); }

  body(rest: Pick<Body, "head" | "tall" | "belly" | "stance"> & Partial<Body>): Body {
    const { joints, lumps, hard, eyes, sails, limbs } = this;
    return { joints, lumps, hard, eyes, sails, limbs, neck: [], tail: [], ridge: null, wings: false, ...rest };
  }
}
