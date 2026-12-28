import { useEffect, useState } from "react";
import { api, type KeptSpell } from "../../api";
import { ELEMENTS, TIMING, type Element, type Spell } from "../../engine/spells";
import type { FieldPulled, FieldShape } from "../../engine/fields";
import type { EditScene } from "../../lib/edits";
import { castsFor, copiedName, inWords, KEY_ROWS, takenBy } from "../../lib/spellKeys";
import { useDraft } from "../../lib/useDraft";
import type { Preview } from "../../types";
import { Button, IconButton } from "../../ui/Button";
import { FieldGroup, Select, Slider, TextField } from "../../ui/Field";
import { Copy, Play, Trash } from "../Icons";
import { SpellPicture } from "../SpellPicture";
import { FieldEditor, type DrawViews } from "./FieldEditor";
import { SpellPractice } from "./SpellPractice";
import { SpellLookEditor } from "./SpellLookEditor";
import "../Editor.css";
import "./SpellsPanel.css";

const NAMES: Record<Element, string> = { ice: "Ice", fire: "Fire", lightning: "Lightning", dark: "Dark glass", ghost: "Ghost ship" };
const WHAT: Record<Element, string> = { ice: "Slows and freezes", fire: "Burns on", lightning: "Stops for a moment", dark: "Blinds enemies", ghost: "Runs an enemy down" };
const MOST = 10;
/** What spells are called until somebody gives them a name. `backend/app/services/spells.py` has the same. */
const USUAL = ["Ice shards", "Fireballs", "Lightning", "Dark glass", "Ghost ship"];
const newId = () => `spell_${Math.random().toString(36).slice(2, 12)}`;

/** What the player can cast. Every spell is a card; the chosen one opens under the list. */
export function SpellsPanel({ preview, busy, volume, edit, onPlay, onField, drawViews }: { preview: Preview; busy: boolean; volume: number; edit: EditScene; onPlay: () => void; onField: (shape: FieldShape | null, pulled?: FieldPulled) => void; drawViews: DrawViews }) {
  const [kept, setKept] = useState<KeptSpell[]>([]), [said, setSaid] = useState("");
  useEffect(() => {
    let here = true;
    // Without them the rest of the panel works as well.
    api.keptSpells().then((all) => { if (here) setKept(all.spells); }).catch(() => {});
    return () => { here = false; };
  }, []);
  const spells = preview.spells ?? [], [chosen, setChosen] = useState<string | null>(null);
  const saved = spells.find(({ id }) => id === chosen) ?? null, foe = preview.objects.find(({ parts }) => parts?.foe);
  const draft = useDraft<Spell | null>(saved, () => {}, async (spell) => spell && edit({ type: "set_spell", spell })), spell = draft.value;
  const change = (part: Partial<Spell>) => { if (spell) draft.change({ ...spell, ...part }); };
  const choose = (part: Partial<Spell>) => { if (spell && !busy) void draft.choose({ ...spell, ...part }); };
  const commit = () => void draft.commit();

  /** Another kind keeps its key and where it goes. What made it an ice or a fire spell goes. */
  function turnInto(element: Element) {
    if (!spell || busy) return;
    const { id, key, aim, reach, cooldown, name } = spell;
    void edit({ type: "set_spell", spell: { id, key, aim, reach, cooldown, element, ...(USUAL.includes(name) ? {} : { name }) } });
  }

  /** A new one, or one like another. The first key that is free becomes its own. */
  async function add(like: Omit<Partial<Spell>, "element"> & { element: Element }) {
    const id = newId();
    if (await edit({ type: "set_spell", spell: { ...like, id, key: undefined } })) setChosen(id);
  }

  async function keep(mine: Spell) {
    try {
      const made = await api.keepSpell(mine);
      setKept((all) => [made, ...all.filter(({ id }) => id !== made.id)]);
      setSaid(`${mine.name} is under Your spells now, in every world.`);
    } catch (cause) { setSaid(cause instanceof Error ? cause.message : "That didn't work. Try again."); }
  }

  async function drop({ id }: KeptSpell) {
    try {
      await api.dropSpell(id);
      setKept((all) => all.filter((each) => each.id !== id));
    } catch (cause) { setSaid(cause instanceof Error ? cause.message : "That didn't work. Try again."); }
  }

  return <div className="editor editor--panel spells">
    {spells.length > 0 && <ul className="spells__list" aria-label="Spells in this world">
      {spells.map((item) => {
        const shown = item.id === spell?.id ? spell : item;
        return <li key={item.id}>
          <button type="button" className="spells__card" aria-pressed={item.id === chosen} onClick={() => { setChosen(item.id === chosen ? null : item.id); setSaid(""); }}>
            <SpellPicture element={shown.element} look={shown.look} color={shown.color} className="spells__picture" />
            <span className="spells__words"><span className="spells__name">{shown.name}</span><span className="spells__what">{inWords(shown)}</span></span>
            <kbd className="spells__key">{shown.key.toUpperCase()}</kbd>
          </button>
        </li>;
      })}
    </ul>}

    {spell && <>
      {!spell.field && <SpellPractice key={spell.id} spell={spell} preview={preview} volume={volume} />}
      <FieldGroup title="Key">
        <div className="spells__keys" role="group" aria-label="Key">
          {KEY_ROWS.map((row) => <div key={row} className="spells__row">
            {[...row].map((key) => {
              const taken = takenBy(key, spells, spell.id), said = key.toUpperCase();
              return <button key={key} type="button" className="spells__cap" aria-pressed={spell.key === key} aria-disabled={Boolean(taken) || undefined}
                aria-label={taken ? `${said}, taken: ${taken}` : said} title={taken ?? undefined} onClick={() => { if (!taken) choose({ key }); }}>{said}</button>;
            })}
          </div>)}
        </div>
      </FieldGroup>
      <FieldGroup title="What it does">
        <TextField label="Name" value={spell.name} maxLength={60} onChange={(name) => change({ name })} onBlur={() => { if (spell.name.trim()) commit(); else choose({ name: saved?.name ?? NAMES[spell.element] }); }} />
        <Select label="Kind" value={spell.element} options={ELEMENTS.map((value) => ({ value, label: `${NAMES[value]}: ${WHAT[value].toLowerCase()}` }))} onChange={(element) => turnInto(element)} />
        {!spell.field && spell.element !== "ghost" && <Select label="Comes" value={spell.way} options={[{ value: "throw", label: "From your hands" }, { value: "fall", label: "From the sky" }]} onChange={(way) => choose({ way })} />}
        <Select label={spell.field ? "Runs" : "Goes for"} value={spell.aim} options={spell.field ? [{ value: "look", label: "Where you look" }, { value: "enemy", label: "To the enemy you aim at" }] : [{ value: "enemy", label: "The enemy you aim at" }, { value: "look", label: "The spot you look at" }]} onChange={(aim) => choose({ aim })} />
      </FieldGroup>
      {spell.field ? <FieldEditor shape={spell.field} cooldown={spell.cooldown} onChange={(field) => change({ field })} onCommit={commit} onCooldown={(cooldown) => change({ cooldown })} onField={onField} drawViews={drawViews} onBlinds={(blinds) => spell.field && choose({ field: { ...spell.field, blinds } })} />
      : <FieldGroup title="Power" hint={power(spell, foe?.parts?.foe?.health ?? null)}>
        {spell.element === "ghost" ? <>
          <Slider label="Height" unit="m" min={1} max={30} step={0.1} value={spell.tall ?? 6} onChange={(tall) => change({ tall })} onCommit={commit} />
          <Slider label="Speed" unit="m/s" min={3} max={60} step={0.5} value={spell.speed ?? TIMING.ghost.speed} onChange={(speed) => change({ speed })} onCommit={commit} />
        </>
          : <Slider label="How many" min={1} max={60} step={1} value={spell.count} onChange={(count) => change({ count })} onCommit={commit} />}
        <Slider label={spell.element === "ghost" ? "Health it takes" : "Health each one takes"} min={0.5} max={300} step={0.5} value={Math.min(300, spell.damage)} onChange={(damage) => change({ damage })} onCommit={commit} />
        <Slider label="Reach" unit="m" min={3} max={150} step={1} value={spell.reach} onChange={(reach) => change({ reach })} onCommit={commit} />
        <Slider label="Wait between casts" unit="s" min={0} max={60} step={0.5} value={Math.min(60, spell.cooldown)} onChange={(cooldown) => change({ cooldown })} onCommit={commit} />
      </FieldGroup>}
      <SpellLookEditor spell={spell} busy={busy} onChange={change} onCommit={commit} onChoose={choose} />
      <div className="editor__actions">
        <Button kind="main" disabled={busy} onClick={onPlay}><Play size={14} /> Try it in Play</Button>
        <Button disabled={busy || spells.length >= MOST} onClick={() => void add({ ...spell, name: copiedName(spell.name, spells) })}><Copy size={14} /> Copy</Button>
        <Button disabled={busy} onClick={() => void keep(spell)}>Keep for other worlds</Button>
        <Button kind="danger" disabled={busy} onClick={() => void edit({ type: "remove_spell", spell_id: spell.id }).then((ok) => { if (ok) setChosen(null); })}><Trash size={14} /> Remove</Button>
      </div>
      {said && <p className="editor__note" role="status">{said}</p>}
      {!foe && <p className="editor__note">Nobody in this world can be fought yet. Add a stone golem from Add, under For games.</p>}
    </>}

    <FieldGroup title={spells.length ? "Add another" : "Add a spell"} hint={spells.length ? undefined : "Or say it in the chat: an ice spell that lands 20 shards on the enemy with Q."}>
      <div className="spells__kinds">
        {ELEMENTS.map((element) => <button key={element} type="button" className="spells__kind" disabled={busy || spells.length >= MOST} onClick={() => void add({ element })}>
          <SpellPicture element={element} className="spells__picture" />
          <span className="spells__name">{NAMES[element]}</span>
          <span className="spells__what">{WHAT[element]}</span>
        </button>)}
      </div>
    </FieldGroup>
    {kept.length > 0 && <FieldGroup title="Your spells" hint="Kept for any world. Choose one to add it here.">
      <ul className="spells__list" aria-label="Your spells">
        {kept.map((item) => <li key={item.id} className="spells__kept">
          <button type="button" className="spells__card" disabled={busy || spells.length >= MOST} onClick={() => void add(item.spell)}>
            <SpellPicture element={item.spell.element} look={item.spell.look} color={item.spell.color} className="spells__picture" />
            <span className="spells__words"><span className="spells__name">{item.spell.name}</span><span className="spells__what">{inWords(item.spell)}</span></span>
          </button>
          <IconButton label={`Remove ${item.spell.name} from your spells`} onClick={() => void drop(item)}><Trash size={14} /></IconButton>
        </li>)}
      </ul>
    </FieldGroup>}
  </div>;
}

function power(spell: Spell, enemy: number | null): string {
  const health = enemy ?? 300, casts = castsFor(spell, health), all = `One cast takes ${Number((spell.count * spell.damage).toFixed(1))} health.`;
  return casts === Infinity ? all : `${all} ${enemy === null ? "A stone golem" : "The enemy here"} has ${health}, so ${casts === 1 ? "one cast is" : `${casts} casts are`} enough.`;
}
