import type { EditScene } from "../lib/edits";
import type { SceneObject } from "../types";
import { Button, IconButton } from "../ui/Button";
import { Check, Trash } from "./Icons";
import "./SoundVersions.css";

const when = (made?: string) => (made ? new Date(made).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

/** The models that stood here before and what came back better, to choose from. */
export function ModelVersions({ object, busy, edit }: { object: SceneObject; busy: boolean; edit: EditScene }) {
  const { versions = [], version: now = "first" } = object;
  if (versions.length < 2) return null;
  return <ul className="versions" aria-label="Versions">
    {versions.map(({ id, name, program, made }) => {
      const about = [program, when(made)].filter(Boolean).join(", ");
      return <li key={id} className="versions__row" data-used={id === now || undefined}>
        <span className="versions__name">{name}{about && <span className="versions__about">{about}</span>}</span>
        {id === now ? <span className="versions__used"><Check size={14} />In use</span> : <>
          {id !== "first" && <IconButton label={`Take ${name} away`} disabled={busy} onClick={() => void edit({ type: "remove_model_version", object_ids: [object.id], version: id })}><Trash size={14} /></IconButton>}
          <Button aria-label={`Use ${name}`} disabled={busy} onClick={() => void edit({ type: "use_model_version", object_ids: [object.id], version: id })}>Use</Button>
        </>}
      </li>;
    })}
  </ul>;
}
