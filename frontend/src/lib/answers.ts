import type { ChatTurn, EditHistory } from "../types";

export interface AnswerPart {
  text: string;
  /** The objects these words stand for. Plain text has none. */
  ids?: string[];
}

/** An answer cut into plain text and the names that lead to an object still in the world. */
export function answerParts(turn: ChatTurn, exists: (id: string) => boolean): AnswerPart[] {
  let parts: AnswerPart[] = [{ text: turn.reply }];
  for (const link of turn.links ?? []) {
    const ids = link.object_ids.filter(exists);
    if (!ids.length || !link.text) continue;
    const at = parts.findIndex((part) => !part.ids && part.text.includes(link.text));
    if (at < 0) continue;
    const { text } = parts[at], start = text.indexOf(link.text);
    const pieces: AnswerPart[] = [
      { text: text.slice(0, start) }, { text: link.text, ids }, { text: text.slice(start + link.text.length) },
    ];
    parts = [...parts.slice(0, at), ...pieces.filter((piece) => piece.text), ...parts.slice(at + 1)];
  }
  return parts;
}

export interface AnswerStep {
  /** What the message did is undone. */
  undone: boolean;
  /** The place in the history that undoes it, or does it again. Null when other steps come first. */
  cursor: number | null;
}

/** Where what a message did stands in the edit history. Only the newest step can be undone, and only the next one redone. */
export function answerStep(turn: ChatTurn, history: EditHistory | undefined): AnswerStep | null {
  if (!turn.edited_at || !history) return null;
  const label = turn.message.trim().slice(0, 160);
  const at = history.entries.findIndex((entry) => entry.at === turn.edited_at && entry.label === label);
  if (at < 0) return null;
  if (at < history.cursor) return { undone: false, cursor: at === history.cursor - 1 ? at : null };
  return { undone: true, cursor: at === history.cursor ? at + 1 : null };
}

/** Who made the change, said honestly. */
export function answeredBy(turn: ChatTurn): { short: string; long: string } | null {
  if (!turn.engine) return null;
  const { ai, name, duration_ms: ms } = turn.engine;
  const time = ms ? ` in ${(ms / 1000).toFixed(1)} s` : "";
  return ai ? { short: "AI", long: `Worked out by ${name} on this PC${time}.` }
    : { short: "Not AI", long: `Worked out by simple rules${time}, without the local AI.` };
}
