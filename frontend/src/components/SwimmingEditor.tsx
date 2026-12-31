import { useState } from "react";
import type { EditScene } from "../lib/edits";
import type { Preview } from "../types";
import { Button } from "../ui/Button";
import { FieldGroup, Slider } from "../ui/Field";

/** As deep as any water gets: down to the bottom. `backend/app/services/swimming.py` has the same numbers. */
const USUAL = { speed: 1, depth: 100, breath: 45 };
type Part = keyof typeof USUAL;

/** How people swim in this world: how fast, how deep they dive and how long their breath lasts. */
export function SwimmingEditor({ preview, busy, edit }: { preview: Preview; busy: boolean; edit: EditScene }) {
  const saved = { ...USUAL, ...preview.swimming }, [held, hold] = useState<Partial<typeof USUAL>>({}), now = { ...saved, ...held };
  const save = (part: Part) => () => {
    if (held[part] === undefined || held[part] === saved[part]) return hold({});
    void edit({ type: "set_swimming", [part]: held[part] }).finally(() => hold({}));
  };
  const row = (part: Part, scale = 1) => ({ value: Math.round(now[part] * scale), disabled: busy, onChange: (value: number) => hold({ [part]: value / scale }), onCommit: save(part) });
  return <FieldGroup folded title="Swimming" hint="In Play, people swim where the water is too deep to stand. C dives and Space swims up.">
    <Slider label="Speed" unit="%" min={25} max={400} step={5} {...row("speed", 100)} />
    <Slider label="Dives down to" unit="m" min={0} max={100} step={1} {...row("depth")} />
    <Slider label="A breath lasts" unit="s" min={5} max={300} step={5} {...row("breath")} />
    {preview.swimming && <div className="editor__actions"><Button disabled={busy} onClick={() => void edit({ type: "set_swimming", ...USUAL })}>Back to how it came</Button></div>}
  </FieldGroup>;
}
