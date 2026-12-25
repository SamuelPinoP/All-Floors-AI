import { dye, sculptShape, type Figure, type Shaped } from "../character/figure";
import { shapeOf, type Look } from "../character/look";

export interface Made {
  /** Which body this is, for people who share one. */
  key: string;
  color: Float32Array;
  /** The body itself, the first time it is asked for. */
  body?: Omit<Figure, "color">;
}

/** Models each shape once and dyes it for everyone who has it. */
export class Workshop {
  private shapes = new Map<string, Pick<Shaped, "position" | "open" | "starts">>();

  make(look: Look, coarse: number): Made {
    const key = `${shapeOf(look)}@${coarse}`, known = this.shapes.get(key);
    if (known) return { key, color: dye(known, look) };
    const { open, starts, ...body } = sculptShape(look, coarse);
    // The body goes to the page, so its positions are kept here for the next person's colours.
    const kept = { position: body.position.slice(), open, starts };
    this.shapes.set(key, kept);
    return { key, color: dye(kept, look), body };
  }
}
