import { useCallback, useEffect, useState } from "react";
import { api, type KeptSpell } from "../../api";
import { ELEMENTS, FALLING, movesOf, MOVES, partsOf, TIMING, type Element, type Moves, type Spell, type SpellPart } from "../../engine/spells";
import type { FieldPulled, FieldShown } from "../../engine/fields";
import type { EditScene } from "../../lib/edits";
import { castsFor, copiedName, inWords, KEY_ROWS, takenBy } from "../../lib/spellKeys";
import { A_SECOND, fills, onlyFills, usualField } from "../../lib/fieldWords";
import { MOST_PARTS, withoutPart, withPart } from "../../lib/spellParts";
import { useDraft } from "../../lib/useDraft";
import { MOST_THINGS } from "../../lib/things";
import type { Portrait } from "../../lib/usePortraits";
import type { Preview, SceneObject } from "../../types";
import { Button, IconButton } from "../../ui/Button";
import { FieldGroup, Select, Slider, TextField } from "../../ui/Field";
import { Copy, Play, Trash } from "../Icons";
import { SpellPicture } from "../SpellPicture";
import { ThingEditor } from "../ThingEditor";
import { FieldEditor, type DrawViews } from "./FieldEditor";
import { SpellEffects } from "./SpellEffects";
import { PracticeGround, type Shows } from "../PracticeGround";
import { SpellLookEditor } from "./SpellLookEditor";
import "../Editor.css";
import "./SpellsPanel.css";

const NAMES: Record<Element, string> = { ice: "Ice", fire: "Fire", lightning: "Lightning", stone: "Stone", dark: "Dark glass", mist: "Mist", ghost: "Ghost ship", thing: "A model" };
const WHAT: Record<Element, string> = { ice: "Slows and freezes", fire: "Burns on", lightning: "Stops for a moment", stone: "Throws an enemy back", dark: "Blinds enemies", mist: "Hides you from enemies", ghost: "Runs an enemy down", thing: "Drops anything you have" };
const MOVE: Record<Moves, string> = {
  stream: "One after the other", drill: "In a spiral", lob: "In a high arc", swarm: "In wide curves", around: "From all around the enemy", rise: "Out of the ground", row: "Side by side",
};
/** How they can get there, from where they come. The usual way is the first. */
const waysFor = (way: SpellPart["way"]) => [
  { value: "fan" as const, label: way === "fall" ? "All over the enemy" : "In a fan" }, ...MOVES.filter((moves) => way !== "fall" || FALLING.includes(moves)).map((value) => ({ value, label: MOVE[value] })),
];
const MOST = 10;
/** What spells are called until somebody gives them a name. `backend/app/services/spells.py` has the same. */
const USUAL = ["Ice shards", "Fireballs", "Lightning", "Rocks", "Dark glass", "Mist", "Ghost ship"];
/** What a spell that fills a space is called until somebody gives it a name: "Ring of fire". */
const usualName = (name: string) => USUAL.includes(name) || /^(Line|Wall|Ring|Dome|Cone|Path) of (dark glass|ice|fire|lightning|mist)$/.test(name);
const newId = () => `spell_${Math.random().toString(36).slice(2, 12)}`;

/** What the player can cast. Every spell is a card; the chosen one opens under the list. */
export function SpellsPanel({ first = null, preview, busy, volume, edit, onPlay, onField, drawViews, draw, file }: { /** The one that is open from the start. */ first?: string | null; preview: Preview; busy: boolean; volume: number; edit: EditScene; onPlay: () => void; onField: (shown: FieldShown | null, pulled?: FieldPulled) => void; drawViews: DrawViews; /** Draws a model the way the world would show it, and gives its file. */ draw: (thing: SceneObject) => Portrait; file: (thing: SceneObject) => Promise<Blob> }) {
  const [kept, setKept] = useState<KeptSpell[]>([]), [said, setSaid] = useState("");
  useEffect(() => {
    let here = true;
    // Without them the rest of the panel works as well.
    api.keptSpells().then((all) => { if (here) setKept(all.spells); }).catch(() => {});
    return () => { here = false; };
  }, []);
  const spells = preview.spells ?? [], [chosen, setChosen] = useState<string | null>(first), [at, setAt] = useState(0);
  const saved = spells.find(({ id }) => id === chosen) ?? null, foe = preview.objects.find(({ parts }) => parts?.foe);
  const draft = useDraft<Spell | null>(saved, () => {}, async (spell) => spell && edit({ type: "set_spell", spell })), spell = draft.value;
  const change = (part: Partial<Spell>) => { if (spell) draft.change({ ...spell, ...part }); };
  const choose = (part: Partial<Spell>) => { if (spell && !busy) void draft.choose({ ...spell, ...part }); };
  const commit = () => void draft.commit();
  /** What one press sends out, and the one of them that is open for changes. */
  const parts = spell ? partsOf(spell) : [], here = Math.min(at, Math.max(0, parts.length - 1)), part = parts[here], several = parts.length > 1;
  const changePart = (values: Partial<SpellPart>) => { if (spell) draft.change(withPart(spell, here, values)); };
  const choosePart = (values: Partial<SpellPart>) => { if (spell && !busy) void draft.choose(withPart(spell, here, values)); };
  /** One that runs ahead has no place that it goes for. */
  const ahead = spell?.field && spell.field.at !== "aim";
  const open = (id: string | null) => { setChosen(id); setAt(0); setSaid(""); };

  /** Another kind keeps its key and where it goes. What made it an ice or a fire spell goes. */
  function turnInto(element: Element) {
    if (!spell || busy) return;
    const { id, key, aim, reach, cooldown, name, more = [] } = spell;
    if (here > 0) void edit({ type: "set_spell", spell: { ...spell, more: more.map((each, i) => (i === here - 1 ? { element, after: each.after } : each)) } });
    else void edit({ type: "set_spell", spell: { id, key, aim, reach, cooldown, element, ...(more.length ? { more } : {}), ...(usualName(name) ? {} : { name }) } });
  }

  /** It's thrown, falls, or fills a space for a while. */
  function comes(way: SpellPart["way"] | "fill") {
    if (way === "fill") return choosePart({ field: usualField(part.element, "wall"), way: "throw", moves: undefined, count: 1, damage: A_SECOND });
    // How many there are and how hard they hit are what its kind has by itself.
    choosePart(part.field ? { field: undefined, way, count: undefined, damage: undefined } as Partial<SpellPart> : { way });
  }

  const shows = useCallback<Shows>((ground) => { if (spell) ground.show(spell); }, [spell]);

  /** One more thing that comes with the same press. */
  async function addPart(element: Element) {
    if (spell && await edit({ type: "set_spell", spell: { ...spell, more: [...(spell.more ?? []), { element }] } })) setAt(parts.length);
  }

  /** A new one, or one like another. The first key that is free becomes its own. */
  async function add(like: Omit<Partial<Spell>, "element"> & { element: Element }) {
    const id = newId();
    if (await edit({ type: "set_spell", spell: { ...like, id, key: undefined } })) open(id);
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
          <button type="button" className="spells__card" aria-pressed={item.id === chosen} onClick={() => open(item.id === chosen ? null : item.id)}>
            <SpellPicture element={shown.element} look={shown.look} color={shown.color} className="spells__picture" />
            <span className="spells__words"><span className="spells__name">{shown.name}</span><span className="spells__what">{inWords(shown)}</span></span>
            <kbd className="spells__key">{shown.key.toUpperCase()}</kbd>
          </button>
        </li>;
      })}
    </ul>}

    {spell && <>
      {parts.some(({ element, field }) => !field || element !== "dark") && <PracticeGround key={spell.id} shows={shows} label={`${spell.name}, cast at a stone golem again and again`} preview={preview} volume={volume} file={file} />}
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
      <FieldGroup title="When you cast it">
        <TextField label="Name" value={spell.name} maxLength={60} onChange={(name) => change({ name })} onBlur={() => { if (spell.name.trim()) commit(); else choose({ name: saved?.name ?? NAMES[spell.element] }); }} />
        <Select label={ahead ? "Runs" : "Goes for"} value={spell.aim} options={ahead ? [{ value: "look", label: "Where you look" }, { value: "enemy", label: "To the enemy you aim at" }] : [{ value: "enemy", label: "The enemy you aim at" }, { value: "look", label: "The spot you look at" }]} onChange={(aim) => choose({ aim })} />
        {parts.some(({ field }) => !field || field.at === "aim") && <Slider label="Reach" unit="m" min={3} max={150} step={1} value={spell.reach} onChange={(reach) => change({ reach })} onCommit={commit} />}
        <Slider label="Wait between casts" unit="s" min={0} max={60} step={0.5} value={Math.min(60, spell.cooldown)} onChange={(cooldown) => change({ cooldown })} onCommit={commit} />
      </FieldGroup>
      <FieldGroup title="What it sends out" hint={several ? "Choose one to change it below." : "One press can send out up to four things."}>
        {several && <ul className="spells__parts" aria-label="What it sends out">
          {parts.map((each, i) => <li key={each.id} className="spells__kept">
            <button type="button" className="spells__card" aria-pressed={i === here} onClick={() => setAt(i)}>
              <SpellPicture element={each.element} look={each.look} color={each.color} className="spells__small" />
              <span className="spells__words"><span className="spells__name">{NAMES[each.element]}</span><span className="spells__what">{inWords(each)}{each.after ? `, ${Number(each.after.toFixed(1))} s later` : ""}</span></span>
            </button>
            <IconButton label={`Take ${NAMES[each.element].toLowerCase()} out of ${spell.name}`} disabled={busy} onClick={() => { setAt(0); void draft.choose(withoutPart(spell, i)); }}><Trash size={14} /></IconButton>
          </li>)}
        </ul>}
        {parts.length < MOST_PARTS && <div className="spells__also" role="group" aria-label="Send out something else as well">
          <span>With it</span>
          {ELEMENTS.map((element) => <IconButton key={element} label={`Also ${NAMES[element].toLowerCase()}`} disabled={busy} onClick={() => void addPart(element)}><SpellPicture element={element} className="spells__small" /></IconButton>)}
        </div>}
        <Select label="Kind" value={part.element} options={ELEMENTS.map((value) => ({ value, label: `${NAMES[value]}: ${WHAT[value].toLowerCase()}` }))} onChange={(element) => turnInto(element)} />
        {!onlyFills(part.element) && !part.thing && part.element !== "ghost" && <Select label="Comes" value={part.field ? "fill" : part.way} options={[{ value: "throw", label: "From your hands" }, { value: "fall", label: "From the sky" }, ...(fills(part.element) ? [{ value: "fill", label: "Fills a space" }] : [])]} onChange={(way) => comes(way as SpellPart["way"] | "fill")} />}
        {!part.field && !part.thing && part.element !== "ghost" && <Select label="Moves" value={movesOf(part) ?? "fan"} options={waysFor(part.way)} onChange={(moves) => choosePart({ moves })} />}
        {several && <Slider label="Begins after" unit="s" min={0} max={10} step={0.1} value={part.after ?? 0} onChange={(after) => changePart({ after })} onCommit={commit} />}
      </FieldGroup>
      {part.thing && <ThingEditor key={`${spell.id}-${here}`} thing={part.thing} busy={busy} objects={preview.objects} draw={draw} onChange={(thing) => changePart({ thing })} onCommit={commit} onChoose={(thing) => choosePart({ thing, way: thing.goes === "fall" ? "fall" : "throw" })} />}
      {part.field ? <FieldEditor key={here} shape={part.field} of={part.element} look={part.look} onChange={(field) => changePart({ field })} onCommit={commit} onChoose={(field) => choosePart({ field })} onField={onField} drawViews={drawViews} blinds={!part.does?.length} /> : null}
      {part.field ? !onlyFills(part.element) && !part.does?.length && <FieldGroup title="Power" hint="It works on every enemy who stands in it.">
        <Slider label="Health it takes each second" min={0} max={300} step={1} value={Math.min(300, part.damage)} onChange={(damage) => changePart({ damage })} onCommit={commit} />
      </FieldGroup> : <FieldGroup title="Power" hint={part.does?.length ? undefined : power(part, foe?.parts?.foe?.health ?? null)}>
        {part.element === "ghost" ? <>
          <Slider label="Height" unit="m" min={1} max={30} step={0.1} value={part.tall ?? 6} onChange={(tall) => changePart({ tall })} onCommit={commit} />
          <Slider label="Speed" unit="m/s" min={3} max={60} step={0.5} value={part.speed ?? TIMING.ghost.speed} onChange={(speed) => changePart({ speed })} onCommit={commit} />
        </>
          : <Slider label="How many" min={1} max={part.thing ? MOST_THINGS : 60} step={1} value={part.count} onChange={(count) => changePart({ count })} onCommit={commit} />}
        {!part.does?.length && <Slider label={part.element === "ghost" ? "Health it takes" : "Health each one takes"} min={0.5} max={300} step={0.5} value={Math.min(300, part.damage)} onChange={(damage) => changePart({ damage })} onCommit={commit} />}
      </FieldGroup>}
      <SpellEffects part={part} busy={busy} onChange={changePart} onCommit={commit} onChoose={choosePart} />
      <SpellLookEditor spell={part} busy={busy} onChange={changePart} onCommit={commit} onChoose={choosePart} />
      <div className="editor__actions">
        <Button kind="main" disabled={busy} onClick={onPlay}><Play size={14} /> Try it in Play</Button>
        <Button disabled={busy || spells.length >= MOST} onClick={() => void add({ ...spell, name: copiedName(spell.name, spells) })}><Copy size={14} /> Copy</Button>
        <Button disabled={busy} onClick={() => void keep(spell)}>Keep for other worlds</Button>
        <Button kind="danger" disabled={busy} onClick={() => void edit({ type: "remove_spell", spell_id: spell.id }).then((ok) => { if (ok) setChosen(null); })}><Trash size={14} /> Remove</Button>
      </div>
      {said && <p className="editor__note" role="status">{said}</p>}
      {!foe && <p className="editor__note">Nobody in this world can be fought yet. Add a creature from Add, or describe one in the chat, such as “three wolves that circle me”.</p>}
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
