import type { Recipe } from "./recipe";

/**
 * Characters designed by hand: a face and a body of their own, and a costume in layers (`costume-<name>.bin`, made by scripts/people/costumes).
 * A name that starts with * means left and right. `outfit` is what they wear under the costume.
 */
export interface Design {
  skin?: string; brows: string; hair: string; beard: string | null; outfit: string; shoes: string;
  shapes: readonly [name: string, amount: number][];
}
export const DESIGNS: Record<string, Design> = {
  warden: {
    skin: "young-caucasian-female", brows: "3", hair: "braided-bun", beard: null, outfit: "long-tee", shoes: "brogues",
    shapes: [["*eye-scale-incr", 0.75], ["*eye-height2-incr", 0.5], ["*eye-corner2-up", 0.45], ["*cheek-bones-incr", 0.5], ["*cheek-inner-decr", 0.35], ["*cheek-volume-decr", 0.3], ["chin-width-decr", 0.7], ["chin-bones-decr", 0.55], ["chin-height-decr", 0.2], ["chin-prominent-incr", 0.15], ["nose-scale-horiz-decr", 0.55], ["nose-point-width-decr", 0.6], ["nose-width2-decr", 0.4], ["nose-volume-decr", 0.35], ["nose-point-up", 0.3], ["mouth-scale-horiz-decr", 0.15], ["mouth-lowerlip-volume-incr", 0.45], ["mouth-upperlip-volume-incr", 0.4], ["mouth-cupidsbow-incr", 0.5], ["head-oval", 0.5], ["head-scale-horiz-decr", 0.2], ["neck-scale-horiz-decr", 0.35], ["neck-scale-vert-incr", 0.55], ["lowerlegs-height-incr", 0.85], ["upperlegs-height-incr", 0.7], ["torso-vshape-incr", 0.45], ["*hand-scale-decr", 0.2], ["mouth-corner-puller", 0.12], ["head-scale-vert-decr", 0.1], ["head-scale-depth-decr", 0.15], ["torso-scale-horiz-decr", 0.35], ["breast-point-decr", 1.0], ["*upperarm-scale-horiz-decr", 0.7], ["*upperarm-scale-depth-decr", 0.6], ["*upperarm-muscle-decr", 0.5], ["*upperarm-shoulder-muscle-decr", 0.6], ["*upperarm-fat-decr", 0.5], ["*lowerarm-fat-decr", 0.4], ["torso-muscle-dorsi-decr", 0.4]],
  },
  runner: {
    skin: "young-african-male", brows: "4", hair: "cropped", beard: null, outfit: "long-tee", shoes: "brogues",
    shapes: [["*eye-scale-incr", 0.5], ["*eye-corner2-up", 0.3], ["*cheek-bones-incr", 0.6], ["*cheek-inner-decr", 0.5], ["*cheek-volume-decr", 0.35], ["chin-width-decr", 0.1], ["chin-prominent-incr", 0.4], ["chin-bones-incr", 0.2], ["nose-scale-horiz-decr", 0.4], ["nose-point-width-decr", 0.4], ["nose-greek-incr", 0.2], ["mouth-lowerlip-volume-incr", 0.2], ["head-oval", 0.4], ["lowerlegs-height-incr", 0.7], ["upperlegs-height-incr", 0.5], ["torso-vshape-incr", 0.45], ["breast-point-decr", 1.0], ["torso-scale-horiz-decr", 0.6], ["*upperarm-scale-horiz-decr", 0.8], ["*upperarm-scale-depth-decr", 0.6], ["*upperarm-muscle-decr", 0.5], ["*upperarm-shoulder-muscle-decr", 0.6], ["*upperarm-fat-decr", 0.5], ["*lowerarm-fat-decr", 0.4], ["torso-muscle-dorsi-decr", 0.4], ["neck-scale-vert-incr", 0.5]],
  },
  clock: {
    brows: "4", hair: "side", beard: "moustache", outfit: "plain-shirt", shoes: "brogues",
    shapes: [["*eye-scale-incr", 0.3], ["*cheek-bones-incr", 0.7], ["*cheek-inner-decr", 0.7], ["*cheek-volume-decr", 0.6], ["chin-width-decr", 0.25], ["chin-prominent-incr", 0.35], ["chin-height-incr", 0.25], ["nose-scale-vert-incr", 0.4], ["nose-hump-incr", 0.5], ["nose-scale-depth-incr", 0.35], ["nose-point-width-decr", 0.4], ["head-rectangular", 0.3], ["lowerlegs-height-incr", 0.7], ["upperlegs-height-incr", 0.5], ["torso-vshape-incr", 0.2], ["torso-scale-horiz-decr", 0.75], ["neck-scale-horiz-decr", 0.3], ["breast-point-decr", 1.0], ["*upperarm-scale-horiz-decr", 0.9], ["*upperarm-scale-depth-decr", 0.6], ["*upperarm-muscle-decr", 0.5], ["*upperarm-shoulder-muscle-decr", 0.6], ["*upperarm-fat-decr", 0.5], ["*lowerarm-fat-decr", 0.4], ["torso-muscle-dorsi-decr", 0.4], ["neck-scale-vert-incr", 0.45], ["head-scale-horiz-incr", 0.15], ["head-scale-vert-incr", 0.2], ["head-scale-depth-incr", 0.2]],
  },
};

/** Gives somebody the face, body and hair of a design. What the family gives a body stays; the rolled features go. */
export function designed(recipe: Recipe, name: string): Recipe {
  const design = DESIGNS[name];
  if (!design) return recipe;
  const family = recipe.shapes.filter(([shape]) => /^(african|asian|caucasian|universal)-|idealproportions/.test(shape)).map(([shape, amount]): [string, number] => [shape, shape.includes("idealproportions") ? 0.9 : amount]);
  const own = design.shapes.flatMap(([shape, amount]): [string, number][] => shape.startsWith("*") ? [[`l-${shape.slice(1)}`, amount], [`r-${shape.slice(1)}`, amount]] : [[shape, amount]]);
  return { ...recipe, shapes: [...family, ...own], skin: design.skin ?? recipe.skin, brows: design.brows, hair: design.hair, beard: design.beard, outfit: design.outfit, shoes: design.shoes, costume: name };
}
