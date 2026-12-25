import type { Order, Outfit, Tailor } from "../people/tailor";
import { EXPLORER, GUIDE } from "./look";
import { Person } from "./person";

const ROLES = { explorer: { look: EXPLORER, height: 1.80, face: "explorer" }, guide: { look: GUIDE, height: 1.70, face: "guide" } };
export type Role = keyof typeof ROLES;

/** The people of Play. Each is made once and kept until the studio closes. */
export class Cast {
  private outfits = new Map<Role, Promise<Outfit>>();
  private closed = false;

  constructor(private tailor: Tailor, private detail: "near" | "middle") {}

  /** Start early, so they are ready when someone presses Play. */
  prepare() {
    for (const role of Object.keys(ROLES) as Role[]) this.outfit(role).catch(() => {});
  }

  /** What it takes to make them. */
  orders(): Order[] {
    return Object.values(ROLES).map((role) => ({ ...role, detail: this.detail }));
  }

  private outfit(role: Role): Promise<Outfit> {
    let outfit = this.outfits.get(role);
    if (!outfit) {
      this.outfits.set(role, outfit = this.tailor.dress({ ...ROLES[role], detail: this.detail }));
      outfit.catch(() => this.outfits.delete(role));
    }
    return outfit;
  }

  async invite(role: Role): Promise<Person | null> {
    const outfit = await this.outfit(role).catch(() => null);
    if (this.closed || !outfit) return null;
    const person = new Person(outfit);
    person.wear(outfit.worn);
    return person;
  }

  dispose() {
    this.closed = true;
    for (const outfit of this.outfits.values()) void outfit.then(({ worn }) => { for (const { geometry } of worn) geometry.dispose(); }, () => {});
  }
}
