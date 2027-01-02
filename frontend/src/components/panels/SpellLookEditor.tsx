import { PLAIN_LOOK, SHIP_COLOR, type Element, type SpellLook, type SpellPart } from "../../engine/spells";
import { Button } from "../../ui/Button";
import { ColorField, FieldGroup, Slider } from "../../ui/Field";
import { ownColour } from "../../viewport/magic/dye";

type Share = Exclude<keyof SpellLook, "color">;
/** What each kind has to change. A ship's height, speed and color are its own, and neither darkness nor rock gives light. */
const HAS: Record<Element, readonly Share[]> = {
  ice: ["bright", "size", "speed", "trail", "light", "loud", "pitch"],
  fire: ["bright", "size", "speed", "trail", "light", "loud", "pitch"],
  lightning: ["bright", "size", "light", "loud", "pitch"],
  stone: ["size", "speed", "trail", "loud", "pitch"],
  ghost: ["bright", "light", "loud", "pitch"],
  dark: ["loud", "pitch"],
  mist: ["bright", "loud", "pitch"],
  thing: ["speed", "loud", "pitch"],
};
/** How large something is that fills a space, its shape says, and it goes nowhere. */
const NOT_A_SPACE: readonly Share[] = ["size", "speed", "trail"];
/** `SpellLook` in `backend/app/services/spells.py` has the same limits. */
const SHARES: Record<Share, [label: string, least: number, most: number]> = {
  bright: ["Brightness", 0.2, 3], size: ["Size of each one", 0.3, 3], speed: ["Speed in the air", 0.3, 3], trail: ["Trail", 0, 2.5],
  light: ["Light on what is around", 0, 3], loud: ["Loudness", 0, 2], pitch: ["Pitch", 0.5, 2],
};
const isPlain = (look: SpellLook) => (Object.keys(PLAIN_LOOK) as (keyof SpellLook)[]).every((part) => look[part] === PLAIN_LOOK[part]);

/** How a spell looks and sounds, each value as a share of what its kind has by itself. */
export function SpellLookEditor({ spell, busy, onChange, onCommit, onChoose }: {
  spell: SpellPart; busy: boolean; onChange: (part: Partial<SpellPart>) => void; onCommit: () => void; onChoose: (part: Partial<SpellPart>) => void;
}) {
  const look = { ...PLAIN_LOOK, ...spell.look }, ship = spell.element === "ghost", own = ship ? !spell.color || spell.color === SHIP_COLOR : !look.color;
  const set = (part: Partial<SpellLook>) => onChange({ look: { ...look, ...part } });
  return <FieldGroup title={spell.element === "dark" ? "Sound" : spell.element === "thing" ? "Speed and sound" : "Look and sound"} hint={spell.element === "dark" ? undefined : "100% is how it comes. None of this changes how hard it hits."}>
    {spell.element !== "dark" && spell.element !== "thing" && <ColorField label="Color" value={ship ? spell.color ?? SHIP_COLOR : look.color ?? ownColour(spell.element)} onChange={(color) => (ship ? onChange({ color }) : set({ color }))} onCommit={onCommit} />}
    {HAS[spell.element].filter((part) => !spell.field || !NOT_A_SPACE.includes(part)).map((part) => {
      const [label, least, most] = SHARES[part];
      return <Slider key={part} label={label} unit="%" min={least * 100} max={most * 100} step={5} value={Math.round(look[part] * 100)} onChange={(value) => set({ [part]: value / 100 })} onCommit={onCommit} />;
    })}
    {!(own && isPlain({ ...look, color: null })) && <Button disabled={busy} onClick={() => onChoose({ look: { ...PLAIN_LOOK }, ...(ship ? { color: SHIP_COLOR } : {}) })}>Back to how it comes</Button>}
  </FieldGroup>;
}
