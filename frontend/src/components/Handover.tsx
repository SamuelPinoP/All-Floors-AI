import { useState } from "react";
import { api, type Handover } from "../api";
import { labelOf, type Choice } from "../studios/studios";
import { Button, IconButton } from "../ui/Button";
import { Check, Copy, Folder } from "./Icons";
import "./TakeFurther.css";

const day = (date: string) => new Date(`${date}T12:00`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

function Program({ choice: { studio, use }, here, picked, onPick }: { choice: Choice; here: boolean; picked: boolean; onPick: () => void }) {
  return <label className="further__program" data-picked={picked || undefined}>
    <input type="radio" name="program" className="further__pick" checked={picked} onChange={onPick} />
    <span className="further__about">
      <span className="further__head">
        <span className="further__name">{studio.name}</span>
        {use.label && <span className={`further__label further__label--${use.label}`}>{labelOf(use)}</span>}
        <span className="further__price">{here ? "On this PC" : studio.price}</span>
      </span>
      <span className="further__best">{use.best}</span>
      {picked && <span className="further__why">{use.why} For {studio.systems}. Looked up on {day(studio.checked)}.</span>}
      {picked && <span className="further__links">
        {use.source && <a href={use.source} target="_blank" rel="noreferrer">Where this comes from</a>}
        <a href={studio.page} target="_blank" rel="noreferrer">{studio.name}'s own page</a>
      </span>}
    </span>
  </label>;
}

/** The programs for a kind of thing, to pick one from. */
export function Programs({ choices, here, picked, onPick }: { choices: Choice[]; here: string[]; picked: string; onPick: (id: string) => void }) {
  return <div className="further__programs" role="radiogroup" aria-label="Program">
    {choices.map((choice) => <Program key={choice.studio.id} choice={choice} here={here.includes(choice.studio.id)} picked={choice.studio.id === picked} onPick={() => onPick(choice.studio.id)} />)}
  </div>;
}

/** Where the files lie, with the way there. `opened`: whether the folder opened by itself. */
export function FolderPlace({ out, opened, quiet }: { out: Handover; opened: boolean; quiet: boolean }) {
  const [copied, setCopied] = useState(false), [shut, setShut] = useState(!opened), [refused, setRefused] = useState(false);
  return <>
    <div className="further__folder">
      <code className="further__place">{out.folder}</code>
      <IconButton label={copied ? "Copied" : "Copy the place"} onClick={() => void navigator.clipboard.writeText(out.folder).then(() => setCopied(true), () => setRefused(true))}>{copied ? <Check size={14} /> : <Copy size={14} />}</IconButton>
      <Button onClick={() => void api.showFurther(out.id).then(({ shown }) => setShut(!shown), () => setShut(true))}><Folder size={14} />Open the folder</Button>
    </div>
    {shut && !quiet && <p className="further__note" role="status">The folder didn't open by itself. Copy its place, then paste it into your file window.</p>}
    {refused && !copied && <p className="further__note" role="status">The place couldn't be copied. Select it and press Ctrl C.</p>}
  </>;
}
