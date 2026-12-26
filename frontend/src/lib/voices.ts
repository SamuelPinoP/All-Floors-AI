import type { PersonLook } from "../types";
import { dice } from "../viewport/people/recipe";

/** The parts of a browser's voice that matter here. */
export type Voice = Pick<SpeechSynthesisVoice, "name" | "lang" | "localService" | "default">;
export interface Manner { voice: Voice | null; pitch: number; rate: number }

const MUTED = "p2w-voices-off";
/** Voices say only their name, so these are the ones that Windows, macOS and Linux bring. */
const WOMEN = /zira|hazel|susan|heera|catherine|linda|eva|helena|laura|sabina|elsa|hedda|katja|julie|hortense|caroline|maria|samantha|victoria|karen|moira|tessa|fiona|m[oó]nica|paulina|female/i;
const MEN = /david|mark|george|ravi|james|sean|richard|pablo|ra[uú]l|stefan|paul|claude|daniel|alex|fred|tom|diego|jorge|juan|(?<!fe)male/i;

/**
 * The voices that are on this PC.
 *
 * A browser also lists voices that send every word to a server, and marks them.
 * What people say in the studio stays on the PC, so those are never used or shown.
 */
export function localVoices(all: readonly Voice[]): Voice[] {
  return all.filter((voice) => voice.localService === true);
}

/** Good enough to tell the two languages of the studio's testers apart, and nothing more. */
export function languageOf(text: string): "en" | "es" {
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [], common = words.filter((word) => /^(el|la|los|las|que|de|y|en|un|una|por|gracias|hola|soy|estoy|muy|no|si|sí|con|para|mi|tu|es)$/.test(word)).length;
  return /[¿¡ñ]/.test(text) || common > words.length * 0.3 ? "es" : "en";
}

/** How somebody sounds. The same person always sounds the same, and two people in one world rarely do. */
export function mannerOf(id: string, look: PersonLook, voices: readonly Voice[], language: string): Manner {
  const roll = dice(`${id}/voice`), one = roll(), two = roll(), three = roll();
  const chosen = voices.find(({ name }) => name === look.persona?.voice);
  const spoken = voices.filter(({ lang }) => lang.toLowerCase().startsWith(language)), able = spoken.length ? spoken : voices;
  const theirs = able.filter(({ name }) => (look.body === "woman" ? WOMEN : MEN).test(name)), pool = theirs.length ? theirs : able;
  const age = { child: 1.45, adult: 1, elder: 0.88 }[look.age];
  return {
    voice: chosen ?? (pool.length ? pool[Math.floor(one * pool.length)] : null),
    pitch: Math.round(age * (1 + (two - 0.5) * 0.24) * 100) / 100,
    rate: Math.round((look.age === "elder" ? 0.92 : 1.02) * (1 + (three - 0.5) * 0.12) * 100) / 100,
  };
}

const engine = () => (typeof window === "undefined" ? undefined : window.speechSynthesis);

/** The voices on this PC, now and whenever the browser finds more. Returns how to stop asking. */
export function watchVoices(found: (voices: SpeechSynthesisVoice[]) => void): () => void {
  const speech = engine();
  if (!speech) return () => {};
  const look = () => found(localVoices(speech.getVoices()) as SpeechSynthesisVoice[]);
  look();
  speech.addEventListener?.("voiceschanged", look);
  return () => speech.removeEventListener?.("voiceschanged", look);
}

/** What is being said now. A voice that was stopped still reports its end, which must not end the next one. */
let now: SpeechSynthesisUtterance | null = null;

/** Says something out loud. Returns false when no voice on this PC can. `done` is called when they come to the end. */
export function sayAloud(text: string, id: string, look: PersonLook, done: () => void): boolean {
  const speech = engine();
  if (!speech) return false;
  const { voice, pitch, rate } = mannerOf(id, look, localVoices(speech.getVoices()), languageOf(text));
  if (!voice) return false;
  speech.cancel();
  const words = new SpeechSynthesisUtterance(text);
  Object.assign(words, { voice, lang: voice.lang, pitch, rate });
  words.onend = words.onerror = () => { if (now === words) done(); };
  now = words;
  speech.speak(words);
  return true;
}

export function stopTalking() {
  now = null;
  engine()?.cancel();
}

export function voicesOn(): boolean {
  try { return localStorage.getItem(MUTED) !== "1"; } catch { return true; }
}

export function setVoicesOn(on: boolean) {
  try { if (on) localStorage.removeItem(MUTED); else localStorage.setItem(MUTED, "1"); } catch { /* It holds until the studio closes. */ }
}
