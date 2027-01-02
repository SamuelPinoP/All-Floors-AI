/** What can wait in the front room of a house. The backend knows the same names (services/houses.py). */
export type Surprise = "chest" | "crystal" | "telescope" | "gramophone" | "old_book";

interface Find {
  label: string;
  /** What the use key offers beside it. */
  offer: string;
  /** Metres it takes up. */
  w: number;
  d: number;
  h: number;
  /** What is heard with it. */
  noise: "coin" | "bell" | "click" | "knock_wood" | "thunder";
  /** What it tells, in a house like any other and in one that nobody has lived in for long. */
  says: { plain: readonly string[]; spooky: readonly string[] };
}

export const SURPRISES: Record<Surprise, Find> = {
  chest: {
    label: "Treasure chest", offer: "Look into the chest", w: 1.05, d: 0.62, h: 1.0, noise: "coin",
    says: {
      plain: ["Gold coins, up to the rim. Somebody saved these for a long time.", "Under the coins lies a map of this very valley, with a cross where you stand."],
      spooky: ["The coins are cold as ice. One of them has your face on it.", "There is a note on the gold: \"Take one, and stay with us.\""],
    },
  },
  crystal: {
    label: "Glowing crystal", offer: "Touch the crystal", w: 0.74, d: 0.74, h: 1.55, noise: "bell",
    says: {
      plain: ["It hums under your hand, and the light grows warmer.", "For a moment you see the whole valley from above, as a bird does."],
      spooky: ["It is warm, like something alive. It knows that you are here.", "In the light you see this room, long ago, and it is full of people looking at you."],
    },
  },
  telescope: {
    label: "Brass telescope", offer: "Look through the telescope", w: 0.9, d: 0.9, h: 1.65, noise: "click",
    says: {
      plain: ["You find a planet with rings. Somebody wrote its name on the brass.", "It points at a hill far away. There is a light up there."],
      spooky: ["It points at the window of a house across the valley. Somebody there is looking back.", "The stars in it are not the ones outside."],
    },
  },
  gramophone: {
    label: "Gramophone", offer: "Turn the handle", w: 0.62, d: 0.6, h: 1.5, noise: "bell",
    says: {
      plain: ["A waltz, a little too slow. Somebody danced here once.", "On the record is written: \"For the day you come home.\""],
      spooky: ["It plays before you touch it. The song stops when you turn around.", "Under the music, very softly, a voice counts down from ten."],
    },
  },
  old_book: {
    label: "Old book", offer: "Read the book", w: 0.72, d: 0.6, h: 1.3, noise: "knock_wood",
    says: {
      plain: ["The last page is empty but for one line: \"Now it is your story.\"", "It tells how this house was built, and of a door that nobody has found since."],
      spooky: ["The ink is still wet. The last word is your name.", "\"We heard steps again tonight. They come from the room you are standing in.\""],
    },
  },
};

export const surpriseOf = (name: string): Surprise | null => (Object.hasOwn(SURPRISES, name) ? name as Surprise : null);
