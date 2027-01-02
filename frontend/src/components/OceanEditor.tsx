import type { EditScene } from "../lib/edits";
import { useDraft } from "../lib/useDraft";
import type { Preview } from "../types";
import { Button } from "../ui/Button";
import { FieldGroup, Select, Slider } from "../ui/Field";
import { Trash } from "./Icons";

type Side = "north" | "east" | "south" | "west";
const SIDES: { value: Side; label: string }[] = [{ value: "north", label: "North" }, { value: "east", label: "East" }, { value: "south", label: "South" }, { value: "west", label: "West" }];
interface Shape { side: Side | null; share: number; island: number }

/** The sea along one side of the world and the island in it. What stands on the island and the bridge to it go along. */
export function OceanEditor({ preview, busy, edit }: { preview: Preview; busy: boolean; edit: EditScene }) {
  const ocean = preview.ocean ?? null;
  const saved: Shape = { side: ocean?.side ?? null, share: ocean?.share ?? 0.32, island: ocean?.island?.radius_m ?? 0 };
  // The land is only shaped once a slider is let go, because the whole world is laid out again.
  const draft = useDraft(saved, () => {}, (next) => edit({ type: "set_ocean", ...(next.side ? { side: next.side, share: next.share } : {}), island_m: next.island }));
  const shape = draft.value, commit = () => void draft.commit();
  if (!ocean) return (
    <FieldGroup title="Ocean" hint="The sea comes in along one side of the world, where the least stands in its way.">
      <Button disabled={busy} onClick={() => void edit({ type: "set_ocean", island_m: 0, ...(preview.water.visible && preview.water.kind.startsWith("sea") ? { side: "west" } : {}) })}>Add an ocean</Button>
      <Button disabled={busy} onClick={() => void edit({ type: "set_ocean", island_m: 24 })}>Add an ocean with an island</Button>
    </FieldGroup>
  );
  return (
    <FieldGroup title="Ocean" hint="What stands in its way is gone while it is there. Undo brings it back.">
      {ocean.side && <>
        <Select label="Side" value={shape.side ?? "north"} options={SIDES} disabled={busy} onChange={(side) => void draft.choose({ ...shape, side })} />
        <Slider label="How much of the world" unit="%" min={15} max={60} step={1} value={Math.round(shape.share * 100)} disabled={busy} onChange={(value) => draft.change({ ...shape, share: value / 100 })} onCommit={commit} />
      </>}
      <Slider label="Island" unit="m" min={0} max={80} step={1} value={shape.island} disabled={busy} onChange={(island) => draft.change({ ...shape, island: island < 8 ? 0 : island })} onCommit={commit} />
      <Button kind="danger" disabled={busy} onClick={() => void edit({ type: "set_ocean", remove: true })}><Trash size={14} /> Remove the ocean</Button>
    </FieldGroup>
  );
}
