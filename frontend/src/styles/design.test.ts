// The studio's design rules, checked on every pull request: one palette, one type
// scale, readable text, and one stylesheet per component.
import { describe, expect, it } from "vitest";

const files = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const sheets = Object.entries(files).map(([path, text]) => ({
  name: path.split("/").pop()!, css: text.replace(/\/\*[\s\S]*?\*\//g, ""),
}));
const tokens = sheets.find((sheet) => sheet.name === "tokens.css")!.css;
const others = sheets.filter((sheet) => sheet.name !== "tokens.css");
const token = (name: string) => {
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1];
  if (!value) throw new Error(`no --${name} token`);
  return value;
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(token(a)), luminance(token(b))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe("the studio's design", () => {
  it("finds the stylesheets", () => {
    expect(sheets.length).toBeGreaterThan(10);
    for (const { name, css } of sheets) expect(css, name).toContain("{");
  });

  it("takes every colour from the tokens", () => {
    const strays = others.flatMap(({ name, css }) =>
      [...css.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|color-mix)a?\(/gi)].map((match) => `${name}: ${match[0]}`));
    expect(strays).toEqual([]);
  });

  it("keeps the palette small", () => {
    const colours = new Set([...tokens.matchAll(/#[0-9a-f]{6}|rgba\([^)]+\)/gi)].map((match) => match[0]));
    expect(colours.size).toBeLessThanOrEqual(30);
  });

  it("takes every text size from the scale, none under 12 px", () => {
    const strays = others.flatMap(({ name, css }) =>
      [...css.matchAll(/font-size:\s*([^;]+);/g)].filter((match) => !/^(inherit|var\(--type-\w+\))$/.test(match[1]))
        .map((match) => `${name}: ${match[1]}`));
    expect(strays).toEqual([]);
    const sizes = [...tokens.matchAll(/--type-\w+:\s*([\d.]+)rem/g)].map((match) => Number(match[1]) * 16);
    expect(sizes.length).toBeLessThanOrEqual(6);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });

  it("keeps text readable: 4.5:1 or better", () => {
    for (const text of ["text-1", "text-2", "text-3", "accent", "good", "warn", "bad"]) {
      for (const surface of ["surface-0", "surface-1", "surface-2", "surface-field"]) {
        expect(contrast(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast("text-2", "surface-3")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
  });

  it("styles each class in one stylesheet only", () => {
    const homes = new Map<string, Set<string>>();
    for (const { name, css } of sheets) {
      for (const [, selector] of css.matchAll(/([^{}]+)\{/g)) {
        if (selector.trim().startsWith("@")) continue;
        for (const [, className] of selector.matchAll(/\.([a-z][\w-]*)/gi)) {
          homes.set(className, (homes.get(className) ?? new Set()).add(name));
        }
      }
    }
    const shared = [...homes].filter(([, names]) => names.size > 1).map(([className, names]) => `.${className}: ${[...names].join(", ")}`);
    expect(shared).toEqual([]);
  });

  it("uses only tokens that exist", () => {
    const known = new Set([...tokens.matchAll(/--([\w-]+):/g)].map((match) => match[1]).concat("fill"));
    const unknown = sheets.flatMap(({ name, css }) =>
      [...css.matchAll(/var\(--([\w-]+)/g)].filter((match) => !known.has(match[1])).map((match) => `${name}: --${match[1]}`));
    expect(unknown).toEqual([]);
  });
});
