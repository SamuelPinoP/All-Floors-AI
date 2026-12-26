import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PersonLook, Preview, SceneObject } from "../../types";
import { EXPLORER } from "../../viewport/character/look";
import { CUTS, FEATURE_NAMES, FEATURES, OUTFITS, tallAt } from "../../viewport/people/figure";
import { PersonEditor } from "../PersonEditor";
import { BodyTab, ClothesTab, FaceTab, HairTab, SkinTab, type Shaping } from "./FigureTabs";

const LOOK = { ...EXPLORER, age: "adult", face: 7, described: "old fisherman with a grey beard" } as PersonLook;
const shaping = (look: Partial<PersonLook> = {}): Shaping => ({ look: { ...LOOK, ...look, tall: 1.8 }, face: "7", busy: false, change: () => {}, commit: () => {} });
const text = (html: string) => html.replaceAll("&#x27;", "'");

describe("shaping somebody by hand", () => {
  it("has a slider for every part of the body and the head, and the rest of the face folded away", () => {
    const all = text(renderToStaticMarkup(<><BodyTab {...shaping()} /><FaceTab {...shaping()} onAnother={() => {}} /></>));
    const open = FEATURE_NAMES.filter((name) => ["Body", "Head"].includes(FEATURES[name].group));
    for (const name of open) expect(all, name).toContain(`>${FEATURES[name].label}</label>`);
    expect(all.match(/type="range"/g)).toHaveLength(open.length + 4);
    for (const { group } of Object.values(FEATURES)) if (group !== "Body" && group !== "Head") expect(all).toContain(group);
  });

  it("offers every haircut and outfit, and the colours that show on what is worn", () => {
    const hair = text(renderToStaticMarkup(<HairTab {...shaping()} />)), clothes = text(renderToStaticMarkup(<ClothesTab {...shaping({ figure: { outfit: "suit" } })} />));
    for (const { label } of CUTS) expect(hair).toContain(`>${label}</option>`);
    for (const { label } of OUTFITS) expect(clothes).toContain(`>${label}</option>`);
    for (const label of ["Jacket color", "Shirt color", "Tie color", "Trousers color"]) expect(clothes).toContain(label);
    expect(renderToStaticMarkup(<HairTab {...shaping({ beard: "full" })} />)).toContain("Beard length");
  });

  it("shows make-up only where there is some", () => {
    expect(renderToStaticMarkup(<SkinTab {...shaping()} />)).not.toContain("Lipstick color");
    expect(renderToStaticMarkup(<SkinTab {...shaping({ figure: { marks: { lipstick: "#a3162a" } } })} />)).toContain("Lipstick color");
  });

  it("starts with a box for words, and says what somebody was made from", () => {
    const object = { id: "a", kind: "person", label: "Bruno", position: [0, 0, 0], size: [0.55, 1.8, 0.4], rotation_y: 0, color: "#ffffff", person: LOOK } as unknown as SceneObject;
    const html = text(renderToStaticMarkup(<PersonEditor object={object} person={LOOK} terrain={{} as Preview["terrain"]} busy={false} edit={async () => true as never}
      onTry={() => {}} onBrush={() => {}} onRegard={() => {}} onSay={() => {}} />));
    expect(html).toContain("In your own words");
    expect(html).toContain("Made from: old fisherman with a grey beard");
    for (const tab of ["Body", "Face", "Hair", "Clothes", "Skin", "Life"]) expect(html).toContain(`>${tab}</button>`);
  });

  it("lets children grow, and leaves grown-ups as tall as they are", () => {
    expect(tallAt(8, "man", 1.9)).toBe(1.27);
    expect(tallAt(30, "woman", 1.1)).toBe(1.65);
    expect(tallAt(70, "man", 1.92)).toBe(1.92);
  });
});
