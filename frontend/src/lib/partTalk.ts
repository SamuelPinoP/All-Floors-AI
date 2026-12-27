/** What somebody asks of a part of the thing that is selected, such as "make the doors of this car red". */
export interface PartAsk {
  /** The words for the part, without left, right, front and rear. */
  part: string;
  /** The words say that it is a part of what is selected: "its doors", "the doors of this car". */
  ours: boolean;
  /** Which of several: letters that parts are named with, such as FL for the front left one. */
  side: { front?: boolean; left?: boolean };
  look?: { color?: string; roughness?: number; metalness?: number; opacity?: number; glow?: string };
  /** How many times larger, along its width, height and depth. */
  grow?: [number, number, number];
  move?: "open" | "close";
  remove?: true;
  /** Which of its sides it should turn around. */
  hinge?: "middle" | "top" | "bottom" | "left" | "right" | "front" | "back";
  /** What was asked, for the answer: "red", "bigger", "opened". */
  done: string;
}

const COLORS: Record<string, string> = {
  red: "#b3261e", blue: "#2456a6", green: "#2f7a3f", yellow: "#e0b423", orange: "#d9731f", purple: "#6b3fa0", pink: "#d9739c", brown: "#6b4428", black: "#121316",
  white: "#eceeee", gray: "#7d828a", grey: "#7d828a", silver: "#b9bfc7", gold: "#c99a3b", beige: "#cbb994", cream: "#e8dfc8", turquoise: "#2f9a98", navy: "#1c2c50", maroon: "#6a1b20",
};
const TONES: Record<string, string> = { dark: "0.55", light: "1.35", bright: "1.15", deep: "0.75" };
const FINISH: Record<string, NonNullable<PartAsk["look"]>> = {
  matte: { roughness: 0.85, metalness: 0 }, matt: { roughness: 0.85, metalness: 0 }, shiny: { roughness: 0.18 }, glossy: { roughness: 0.18 }, metallic: { roughness: 0.3, metalness: 1 }, metal: { roughness: 0.3, metalness: 1 },
  chrome: { color: "#e6e9ec", roughness: 0.08, metalness: 1 }, golden: { color: "#c99a3b", roughness: 0.25, metalness: 1 }, transparent: { opacity: 0.35 }, "see-through": { opacity: 0.35 },
};
const GROW: Record<string, [number, number, number]> = {
  bigger: [1.25, 1.25, 1.25], larger: [1.25, 1.25, 1.25], smaller: [0.8, 0.8, 0.8], wider: [1.25, 1, 1], narrower: [0.8, 1, 1], taller: [1, 1.25, 1], higher: [1, 1.25, 1], lower: [1, 0.8, 1], shorter: [1, 0.8, 1], longer: [1, 1, 1.25],
};
/** Other words for a part, as the ones that models use. */
const SAME: Record<string, string> = { hood: "bonnet", trunk: "boot", tailgate: "boot", tire: "wheel", tyre: "wheel", rim: "wheel", window: "glass", windscreen: "glass", windshield: "glass", "steering wheel": "steering wheel", seat: "cabin", interior: "cabin", inside: "cabin" };

const shade = (color: string, by: number) => `#${[1, 3, 5].map((at) => Math.min(255, Math.round(parseInt(color.slice(at, at + 2), 16) * by)).toString(16).padStart(2, "0")).join("")}`;
const single = (word: string) => word.replace(/(?<=ch|sh|x|ss)es$|(?<!s)s$/, "");

/** The part that a phrase names, and which one of several. Null when it isn't about a part of what is selected. */
function named(words: string): Pick<PartAsk, "part" | "side" | "ours"> | null {
  const ours = /^(?:all )?(?:its|his|her|their) | (?:of|on|from) (?:it|this|that|(?:the|this|that|my) [a-z ]+)$|^(?:(?:the|this|that|my) )?[a-z]+'s /.test(words);
  const text = words.replace(/^(?:all |both |every |each )?(?:the |its |his |her |their |all )?/, "")
    .replace(/ (?:of|on|from|in) (?:it|this|that|(?:the|this|that|my) [a-z ]+)$/, "").replace(/^(?:(?:the|this|that|my) )?[a-z]+'s /, "").trim();
  const side: PartAsk["side"] = {}, rest = text.split(/\s+/).filter((word) => {
    if (word === "front" || word === "rear" || word === "back") side.front = word === "front";
    else if (word === "left" || word === "right") side.left = word === "left"; else return true;
    return false;
  });
  const phrase = rest.join(" "), part = single(phrase);
  return !part || rest.length > 3 || /^(?:it|this|that|these|those|them|him|her|me|one|thing|everything)$/.test(phrase) ? null : { part: SAME[part] ?? part, side, ours };
}

function lookIn(words: string): Pick<PartAsk, "look"> | null {
  const look: NonNullable<PartAsk["look"]> = {};
  let tone = 1;
  for (const word of words.replace(/#[0-9a-f]{6}\b/, (color) => { look.color = color; return ""; }).split(/[\s,]+/)) {
    if (!word || /^(?:and|a|an|with|paint|colou?r|colored|coloured|very)$/.test(word)) continue;
    const base = /^(.+?)(?:er|r)$/.exec(word)?.[1];
    if (COLORS[word]) look.color = COLORS[word]; else if (TONES[word]) tone = Number(TONES[word]); else if (FINISH[word]) Object.assign(look, FINISH[word]);
    else if (word === "glow" || word === "glowing") look.glow = "#ffd9a0"; else if (base && FINISH[base]) Object.assign(look, FINISH[base]); else return null;
  }
  if (look.color && tone !== 1) look.color = shade(look.color, tone);
  if (look.glow && look.color) look.glow = look.color;
  return Object.keys(look).length ? { look } : null;
}

/** Reads a message that changes a part of what is selected. Null leaves it to the rest of the chat. */
export function readPartTalk(message: string): PartAsk | null {
  const text = message.trim().toLowerCase().replace(/[.!]+$/, "").replace(/^(?:please|can you|could you) /, "").replace(/ please$/, "");
  if (text.length > 160 || /[?"]/.test(text)) return null;
  const moved = /^(open|close|shut) (.+)$/.exec(text);
  if (moved) {
    const part = named(moved[2]), move = moved[1] === "open" ? "open" as const : "close" as const;
    return part && { ...part, move, done: move === "open" ? "open" : "closed" };
  }
  const hung = /^(?:(?:let|make|have) (.+?) (?:turn|open|swing|rotate|pivot|hinge)|(?:hinge|pivot|hang|turn|rotate) (.+?)) (?:around|about|at|on|from|by|along) (?:its|the|his|her) (middle|cent(?:er|re)|top|bottom|left|right|front|back|rear)(?: edge| side| end)?$/.exec(text);
  if (hung) {
    const part = named(hung[1] ?? hung[2]), hinge = ({ center: "middle", centre: "middle", rear: "back" }[hung[3]] ?? hung[3]) as NonNullable<PartAsk["hinge"]>;
    return part && { ...part, hinge, done: hinge };
  }
  const gone = /^(?:remove|delete|take off|take away|get rid of) (.+)$/.exec(text);
  if (gone) { const part = named(gone[1]); return part && { ...part, remove: true, done: "gone" }; }
  const asked = /^(make|paint|colou?r|turn|change|give) (.+)$/.exec(text);
  if (!asked) return null;
  const size = /^(.+?) (?:(\d{1,3})% |(twice|three times|half) (?:as|the) )?(bigger|larger|smaller|wider|narrower|taller|higher|lower|shorter|longer|big|large|size)$/.exec(asked[2]);
  if (size) {
    const part = named(size[1].replace(/ (?:much|a bit|a little|slightly)$/, "")), way = GROW[size[4]] ?? GROW.bigger, by = size[2] ? Number(size[2]) / 100 : 0;
    const grow = way.map((one) => (one === 1 ? 1 : size[3] ? { twice: 2, "three times": 3, half: 0.5 }[size[3]]! : by ? (one > 1 ? 1 + by : Math.max(0.05, 1 - by)) : one)) as [number, number, number];
    return part && { ...part, grow, done: size[3] ? `${size[3]} as ${size[4] === "size" ? "large" : size[4]}` : size[4] };
  }
  // The part comes first and its look last, with as many words for the part as there can be.
  const words = asked[2].split(" ");
  for (let at = words.length - 1; at > 0; at--) {
    const part = words.slice(0, at).join(" ").replace(/ (?:to|in|into|look|be)$/, ""), wanted = words.slice(at).join(" "), look = lookIn(wanted.replace(/^(?:to|in|into) /, ""));
    if (!look) continue;
    // A longer phrase for the look may start further to the left: "dark red and shiny".
    for (let more = at - 1; more > 0; more--) {
      const longer = lookIn(words.slice(more).join(" "));
      if (longer) { const known = named(words.slice(0, more).join(" ").replace(/ (?:to|in|into|look|be)$/, "")); if (known) return { ...known, ...longer, done: words.slice(more).join(" ") }; }
    }
    const known = named(part);
    return known && { ...known, ...look, done: wanted.replace(/^(?:to|in|into) /, "") };
  }
  return null;
}
