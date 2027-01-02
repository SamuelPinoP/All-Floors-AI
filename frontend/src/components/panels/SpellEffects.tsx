import type { Effect, SpellPart } from "../../engine/spells";
import { canDo, doing, EFFECTS, MOST_EFFECTS, usualEffects, whomFor } from "../../lib/spellParts";
import { Button, IconButton } from "../../ui/Button";
import { FieldGroup, Select, Slider, Switch } from "../../ui/Field";
import { HelperEditor } from "../HelperEditor";
import { Trash } from "../Icons";

const WHOM: Record<Effect["whom"], string> = { enemies: "Enemies", you: "You", everyone: "Everyone", allies: "Your allies" };
const KINDS = Object.keys(EFFECTS) as Effect["what"][];

/** What one part of a spell does and to whom. Until somebody takes it over, its kind decides. */
export function SpellEffects({ part, busy, onChange, onCommit, onChoose }: {
  part: SpellPart; busy: boolean; onChange: (values: Partial<SpellPart>) => void; onCommit: () => void; onChoose: (values: Partial<SpellPart>) => void;
}) {
  const does = part.does ?? [], own = does.length > 0, stays = Boolean(part.field);
  // Somebody comes once with each cast, and a helper more than one of them would only take the place of the other.
  const kinds = (now?: Effect["what"]) => KINDS.filter((what) => what === now || canDo(what, part) && !(what === "summon" || what === "jump" ? does.some((effect) => effect.what === what) : false));
  const put = (at: number, values: Partial<Effect>) => does.map((effect, i) => (i === at ? { ...effect, ...values } : effect));
  return <FieldGroup title="What it does, and to whom" folded opened={own} hint={!own ? "Its kind decides. Take it over to make it heal you, push enemies away and more." : stays ? "It works on whoever stands inside, again every second." : "It works each time one of them lands."}>
    <Switch label="Choose it myself" checked={own} disabled={busy} onChange={(mine) => {
      const usual = usualEffects(part);
      onChoose({ does: mine ? (usual.length ? usual : [EFFECTS.heal.starts]) : [] });
    }} />
    {own && <ul className="spells__effects" aria-label="Effects">
      {does.map((effect, i) => {
        const { much, lasts } = EFFECTS[effect.what], longest = effect.what === "summon" ? 120 : 30, share = effect.what === "slow" ? 100 : 1, most = much?.[2] ?? 1;
        return <li key={i} className="spells__effect">
          <div className="spells__pair">
            <Select label="Does" value={effect.what} options={kinds(effect.what).map((value) => ({ value, label: EFFECTS[value].name }))} disabled={busy} onChange={(what) => onChoose({ does: does.map((each, k) => (k === i ? doing(effect, what) : each)) })} />
            <Select label="To" value={effect.whom} options={whomFor(effect.what).map((value) => ({ value, label: WHOM[value] }))} disabled={busy} onChange={(whom) => onChoose({ does: put(i, { whom }) })} />
            <IconButton label={`Remove "${EFFECTS[effect.what].name}"`} disabled={busy || does.length === 1} onClick={() => onChoose({ does: does.filter((_, k) => k !== i) })}><Trash size={14} /></IconButton>
          </div>
          {much && <Slider label={stays && much[0] === "Health" ? "Health each second" : much[0]} unit={much[1] || undefined} min={0} max={most} step={most > 100 ? 1 : 0.5} value={Math.min(most, effect.much * share)} onChange={(value) => onChange({ does: put(i, { much: value / share }) })} onCommit={onCommit} />}
          {lasts && <Slider label={effect.what === "summon" ? "Stays" : "Lasts"} unit="s" min={effect.what === "summon" ? 1 : 0.2} max={longest} step={effect.what === "summon" ? 1 : 0.1} value={Math.min(longest, effect.lasts || EFFECTS[effect.what].starts.lasts)} onChange={(seconds) => onChange({ does: put(i, { lasts: seconds }) })} onCommit={onCommit} />}
          {effect.helper?.size && <HelperEditor effect={effect} helper={effect.helper} busy={busy} onChange={(next) => onChange({ does: put(i, next) })} onCommit={onCommit} onChoose={(next) => onChoose({ does: put(i, next) })} />}
        </li>;
      })}
    </ul>}
    {own && does.length < MOST_EFFECTS && <Button disabled={busy} onClick={() => onChoose({ does: [...does, EFFECTS[kinds().find((what) => !does.some((effect) => effect.what === what)) ?? "damage"].starts] })}>Add an effect</Button>}
  </FieldGroup>;
}
