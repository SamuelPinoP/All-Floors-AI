const POLITE = "(?:please |can you |could you |ok |okay |no )*";
const BACK = new RegExp(`^${POLITE}(?:undo(?: (?:it|that|this|the last (?:change|step|thing|one)|last))?|take (?:it|that|this) back|go back(?: (?:a|one) step)?|(?:put|change) it back)(?: please)?$`);
const AGAIN = new RegExp(`^${POLITE}(?:redo(?: (?:it|that|this))?|do (?:it|that) again after all)(?: please)?$`);

/** "Undo that" is a step back in the history, and "redo" a step on. Everything else is 0, and goes to the chat. */
export function stepAsked(message: string): -1 | 0 | 1 {
  const said = message.toLowerCase().replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim();
  return BACK.test(said) ? -1 : AGAIN.test(said) ? 1 : 0;
}
