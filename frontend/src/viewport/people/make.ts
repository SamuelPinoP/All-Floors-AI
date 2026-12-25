import { build, type Built, type Detail } from "./build";
import type { Library } from "./library";
import { designed } from "./designs";
import { recipeOf, type Being } from "./recipe";

export interface Order {
  look: Being;
  /** Metres tall. */
  height: number;
  /** The same name always gives the same face. */
  face: string;
  detail: Detail;
}

/** Makes one person from the files, ready to hand from a worker to the page. */
export async function make(library: Library, { look, height, face, detail }: Order): Promise<Built> {
  const { meta } = await library.body();
  const recipe = recipeOf(look, height, face, meta.skins);
  return build(library, look.design ? designed(recipe, look.design) : recipe, detail);
}
