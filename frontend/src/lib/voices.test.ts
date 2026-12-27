import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersonLook } from "../types";
import { languageOf, localVoices, mannerOf, sayAloud, type Voice } from "./voices";

const voice = (name: string, lang = "en-US", localService = true): Voice => ({ name, lang, localService, default: false });
const DAVID = voice("Microsoft David - English (United States)"), ZIRA = voice("Microsoft Zira - English (United States)"), PABLO = voice("Microsoft Pablo - Spanish (Spain)", "es-ES");
const ONLINE = voice("Microsoft Aria Online (Natural) - English (United States)", "en-US", false);
const look = (change: Partial<PersonLook> = {}) => ({ age: "adult", body: "man", ...change }) as PersonLook;

describe("voices", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("never uses a voice that sends words to a server", () => {
    expect(localVoices([ONLINE, DAVID, { name: "Unmarked", lang: "en-US", default: false } as Voice])).toEqual([DAVID]);
    const speak = vi.fn();
    vi.stubGlobal("window", { speechSynthesis: { getVoices: () => [ONLINE], speak, cancel: vi.fn() } });
    expect(sayAloud("Hello", "a", look(), () => {})).toBe(false);
    expect(speak).not.toHaveBeenCalled();
  });

  it("gives each person a voice of their own that stays the same", () => {
    const all = [DAVID, ZIRA, PABLO], sam = mannerOf("sam", look(), all, "en");
    expect(sam.voice).toBe(DAVID);
    expect(mannerOf("sam", look(), all, "en")).toEqual(sam);
    expect(mannerOf("mia", look({ body: "woman" }), all, "en").voice).toBe(ZIRA);
    expect(new Set(["a", "b", "c", "d", "e"].map((id) => mannerOf(id, look(), all, "en").pitch)).size).toBeGreaterThan(2);
    expect(mannerOf("kid", look({ age: "child" }), all, "en").pitch).toBeGreaterThan(1.2);
  });

  it("speaks the language of the answer when it can, and uses the voice that was chosen", () => {
    expect(mannerOf("sam", look(), [DAVID, PABLO], languageOf("Hola, soy Sam. ¿Qué tal?")).voice).toBe(PABLO);
    expect(mannerOf("sam", look(), [DAVID], "es").voice).toBe(DAVID);
    const chosen = look({ persona: { about: "", wants: "", manner: "", voice: ZIRA.name } });
    expect(mannerOf("sam", chosen, [DAVID, ZIRA], "en").voice).toBe(ZIRA);
    expect(languageOf("The well is 20 metres to the east.")).toBe("en");
    expect(mannerOf("sam", look(), [], "en").voice).toBeNull();
  });
});
