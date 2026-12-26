import type { EditScene } from "../lib/edits";
import { MUSIC } from "../lib/music";
import { versionNow, type Of } from "../sound/further";
import type { Preview, SoundVersion } from "../types";
import { Button, IconButton } from "../ui/Button";
import { Check, Play, Trash } from "./Icons";
import "./SoundVersions.css";

const nameOf = ({ piece, name }: SoundVersion) => MUSIC.find(({ value }) => value === piece)?.label.split(":")[0] ?? name;
const when = (made?: string) => (made ? new Date(made).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

/** What a sound was before and what came back better, to listen to and to choose from. */
export function SoundVersions({ of, preview, busy, edit, onListen }: {
  of: Of; preview: Preview; busy: boolean; edit: EditScene; onListen: (version: SoundVersion) => void;
}) {
  const versions = preview.sound_versions?.[of] ?? [], now = versionNow(of, preview);
  if (versions.length < 2) return null;
  return <ul className="versions" aria-label="Versions">
    {versions.map((version) => {
      const name = nameOf(version), before = versions.find(({ id }) => id === version.made_from), used = version.id === now?.id;
      const about = [version.program, when(version.made), before && `from ${nameOf(before)}`].filter(Boolean).join(", ");
      return <li key={version.id} className="versions__row" data-used={used || undefined}>
        <span className="versions__name">{name}{about && <span className="versions__about">{about}</span>}</span>
        <IconButton label={`Listen to ${name}`} onClick={() => onListen(version)}><Play size={14} /></IconButton>
        {used ? <span className="versions__used"><Check size={14} />In use</span> : <>
          {version.id !== "first" && <IconButton label={`Take ${name} away`} disabled={busy} onClick={() => void edit({ type: "remove_sound_version", of, version: version.id })}><Trash size={14} /></IconButton>}
          <Button aria-label={`Use ${name}`} disabled={busy} onClick={() => void edit({ type: "use_sound_version", of, version: version.id })}>Use</Button>
        </>}
      </li>;
    })}
  </ul>;
}
