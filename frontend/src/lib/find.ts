export interface Findable {
  name: string;
  /** What kind of thing it is, shown beside it. */
  kind: string;
  keys?: string;
  /** Other words people use for it. */
  words?: string;
  run: () => void;
}

/** How well a word fits a text: whole, at the start of a word, or anywhere. 0 when it isn't there. */
function fit(text: string, word: string): number {
  const at = text.indexOf(word);
  if (at < 0) return 0;
  if (text === word) return 8;
  if (at === 0) return 5;
  return /[^a-z0-9]/.test(text[at - 1]) || text.includes(` ${word}`) ? 3 : 1;
}

/** The things that have every word that was typed, the best first. Without words, the first ones as they come. */
export function find<T extends Findable>(things: T[], typed: string, most = 12): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return things.slice(0, most);
  const fits: Array<{ thing: T; score: number; at: number }> = [];
  things.forEach((thing, at) => {
    const name = thing.name.toLowerCase(), others = `${thing.words ?? ""} ${thing.kind}`.toLowerCase();
    let score = fit(name, words.join(" ")) * 2;
    for (const word of words) {
      const part = fit(name, word) * 2 || fit(others, word);
      if (!part) return;
      score += part;
    }
    fits.push({ thing, score: score - name.length / 100, at });
  });
  return fits.sort((a, b) => b.score - a.score || a.at - b.at).slice(0, most).map(({ thing }) => thing);
}
