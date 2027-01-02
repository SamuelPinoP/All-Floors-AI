import type { PersonLook, SceneObject } from "../types";

type Choice<T extends string> = { value: T; label: string };

export const HAIR: Record<PersonLook["body"], readonly Choice<PersonLook["hairstyle"]>[]> = {
  man: [
    { value: "short", label: "Short" }, { value: "tousled", label: "Tousled" }, { value: "curly", label: "Curly" },
    { value: "long", label: "Long" }, { value: "ponytail", label: "Ponytail" }, { value: "bald", label: "Bald" },
  ],
  woman: [
    { value: "long", label: "Long" }, { value: "ponytail", label: "Ponytail" }, { value: "bun", label: "Bun" },
    { value: "curly", label: "Curly" }, { value: "short", label: "Short" }, { value: "bald", label: "Bald" },
  ],
};
export const TOPS: readonly Choice<PersonLook["top"]>[] = [
  { value: "shirt", label: "Shirt" }, { value: "tee", label: "T-shirt" }, { value: "jacket", label: "Jacket" }, { value: "coat", label: "Long coat" },
  { value: "dress", label: "Dress" },
];
export const HATS: readonly Choice<PersonLook["hat"]>[] = [
  { value: "none", label: "None" }, { value: "cap", label: "Cap" }, { value: "straw", label: "Straw hat" }, { value: "beanie", label: "Beanie" }, { value: "fedora", label: "Felt hat" },
];
export const BEARDS: readonly Choice<PersonLook["beard"]>[] = [
  { value: "none", label: "None" }, { value: "moustache", label: "Moustache" }, { value: "full", label: "Full beard" },
];
export const SHOES: readonly Choice<PersonLook["shoes"]>[] = [{ value: "shoes", label: "Shoes" }, { value: "boots", label: "Boots" }];
export const CARRIES: readonly Choice<PersonLook["carries"]>[] = [
  { value: "nothing", label: "Nothing" }, { value: "scarf", label: "A scarf" }, { value: "pack", label: "A backpack" },
];
export const DOINGS: readonly Choice<NonNullable<PersonLook["doing"]>>[] = [
  { value: "stand", label: "Standing" }, { value: "talk", label: "Talking" }, { value: "wave", label: "Waving" }, { value: "sit", label: "Sitting" },
  { value: "stroll", label: "Strolling around" }, { value: "walk", label: "Walking a route" },
];
export const ENDS: readonly Choice<NonNullable<PersonLook["route_ends"]>>[] = [
  { value: "back", label: "Walk back again" }, { value: "round", label: "Go home and round again" }, { value: "stop", label: "Stay there" },
];
/** The most stops one route has. */
export const LONGEST_ROUTE = 24;
/** Skin from light to dark, each with lips that suit it. */
export const SKINS: readonly { skin: string; lips: string }[] = [
  { skin: "#f0c8a8", lips: "#c4705f" }, { skin: "#e6b68f", lips: "#ba6a5a" }, { skin: "#d9a37a", lips: "#ab6250" }, { skin: "#c98d68", lips: "#a65f4d" },
  { skin: "#a86d48", lips: "#8f4c3f" }, { skin: "#8d5a3c", lips: "#7a3f37" }, { skin: "#6e432c", lips: "#5e342b" }, { skin: "#543222", lips: "#4a2a25" },
];
const HAIRS = ["#d6b06c", "#a8512c", "#8a5a33", "#6e4022", "#3a2418", "#1d1512", "#b8b2aa"];
const CLOTH = ["#a3543f", "#6f8a5b", "#c99a4b", "#5d7690", "#2f6f78", "#d9d2c1", "#b5482f", "#7c5b86", "#e07a5f", "#4f7d62"];
const TROUSERS = ["#4a4338", "#5d6b78", "#39424e", "#2d3a52", "#c9b48a", "#51392d"];

/** The same person's age and body in other clothes, hair and colours. */
export function surprise(person: PersonLook, random = Math.random): PersonLook {
  const one = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const grown = person.age !== "child", man = person.body === "man", jacket = one(CLOTH);
  const tops = man ? TOPS.filter(({ value }) => value !== "dress") : TOPS;
  return {
    ...person, ...one(SKINS), jacket,
    // What was picked exactly gives way, and the shape of the body and the face stays.
    figure: person.figure ? { ...person.figure, outfit: null, cut: null, footwear: null } : person.figure,
    hairstyle: one(HAIR[person.body].slice(0, grown && man ? 6 : 5)).value, hair: person.age === "elder" ? "#b8b2aa" : one(HAIRS),
    beard: man && grown && random() < 0.4 ? one(BEARDS).value : "none", hat: random() < 0.35 ? one(HATS).value : "none", hatColor: one(CLOTH),
    top: one(tops).value, shirt: random() < 0.6 ? jacket : "#ece4d4", trousers: one(TROUSERS), shoes: one(SHOES).value,
    carries: random() < 0.2 ? one(CARRIES).value : "nothing",
  };
}

/** Whether somebody leaves the place they were put in Play. */
export const walksAbout = ({ person }: Pick<SceneObject, "person">) => person?.doing === "stroll" || (person?.doing === "walk" && Boolean(person.route?.length));

/** Everywhere somebody goes on their walk, starting at home. */
export function legs({ position, person }: SceneObject): [[number, number], [number, number]][] {
  const home: [number, number] = [position[0], position[2]], stops = [home, ...(person?.route ?? [])];
  const found = stops.slice(1).map((stop, i): [[number, number], [number, number]] => [stops[i], stop]);
  if (person?.route_ends === "round" && stops.length > 2) found.push([stops[stops.length - 1], home]);
  return found;
}
