import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "../../api";
import type { MapWorld } from "../../lib/worldMap";
import type { FloorInfo, Maps, Place, Project, ProjectSummary } from "../../types";
import { RenameDialog } from "../home/RenameDialog";
import { FloorBar } from "./FloorBar";
import { MapsPanel, type FloorActions } from "./MapsPanel";
import { NewFloorDialog, type NewFloor } from "./NewFloorDialog";

/** What the floors need of the studio around them. */
export interface FloorStudio {
  project: Project | null;
  projects: ProjectSummary[];
  /** Whether the Maps panel is open. */
  open: boolean;
  busy: boolean;
  /** Runs one thing that takes a while. What goes wrong is told to the person. */
  run: (work: () => Promise<void>) => Promise<void>;
  show: (project: Project) => void;
  say: (text: string) => void;
  goTo: (id: string) => void;
  refresh: () => Promise<unknown>;
  /** Makes a world from words in a floor that is still empty. */
  make: (floor: Project, words: string) => void;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** Turns the view to a place in the world that is open. */
  lookAt: (place: Place) => void;
}

export interface Floors {
  panel: ReactNode;
  bar: ReactNode;
  windows: ReactNode;
  /** Asks where a new floor goes, once this master is open. */
  startIn: (master: string) => void;
}

/** The master that is open, or the master of the floor that is open, with everything that can be done with its floors. */
export function useFloors({ project, projects, open, busy, run, show, say, goTo, refresh, make, rename, remove, lookAt }: FloorStudio): Floors {
  const [maps, setMaps] = useState<Maps | null>(null);
  const [far, setFar] = useState<{ stamp: string; world: MapWorld } | null>(null);
  const [asking, setAsking] = useState<{ master?: string; moving?: FloorInfo } | null>(null);
  const [naming, setNaming] = useState<FloorInfo | null>(null);
  const [version, setVersion] = useState(0);
  const id = project?.id, made = Boolean(project?.preview);
  // Most worlds have no floors. A change in one of those can't change its maps, so nothing is asked.
  const known = maps && (maps.master.id === id || maps.floors.some((floor) => floor.id === id)), family = known && maps.floors.length > 0;
  const saved = open || family ? project?.updated_at : "";

  useEffect(() => {
    if (!id) return;
    let live = true;
    api.maps(id).then((found) => { if (live) setMaps(found); }, () => undefined);
    return () => { live = false; };
  }, [id, saved, made, version]);

  const here = maps && id && (maps.master.id === id || maps.floors.some((floor) => floor.id === id)) ? maps : null;
  const master = here?.master, floor = here?.floors.find((item) => item.id === id);
  const stamp = floor && master ? `${master.id} ${master.updated_at}` : null, wanted = Boolean(stamp) && (open || Boolean(asking));
  useEffect(() => {
    if (!wanted || !stamp || !master || far?.stamp === stamp) return;
    let live = true;
    // On a floor, the map is of the master, which isn't the world that is open.
    api.project(master.id).then(({ preview }) => { if (live && preview) setFar({ stamp, world: preview }); }, () => undefined);
    return () => { live = false; };
  }, [wanted, stamp, master, far]);
  const world: MapWorld | null = floor ? (far?.stamp === stamp ? far!.world : null) : project?.preview ?? null;

  const again = useCallback(() => setVersion((count) => count + 1), []);
  const step = (command: "bring_floor" | "take_out_floor", item: FloorInfo, theirs?: boolean) => void run(async () => {
    const { project: joined, said } = await api.edit(master!.id, [{ type: command, floor: item.number, ...(theirs ? { theirs } : {}) }]);
    show(joined);
    if (joined.id !== id) goTo(joined.id);
    if (command === "bring_floor") lookAt(item.place);
    if (said) say(said);
    await refresh();
    again();
  });
  const actions: FloorActions = {
    open: goTo,
    bring: (item, theirs) => step("bring_floor", item, theirs),
    takeOut: (item) => step("take_out_floor", item),
    start: () => setAsking({ master: master?.id }),
    move: (moving) => setAsking({ master: master?.id, moving }),
    rename: setNaming,
    leave: (item) => void run(async () => {
      const alone = await api.leaveMaster(item.id!);
      if (alone.id === id) show(alone);
      say(`${item.name} is a world of its own now.`);
      await refresh();
      again();
    }),
    remove: (item) => {
      if (item.id === id) goTo(master!.id);
      remove(item.id!);
      again();
    },
  };

  const start = ({ how, place, name, world_id, words }: NewFloor) => void run(async () => {
    const started = await api.startFloor(master!.id, { how, place, name, world_id });
    setAsking(null);
    await refresh();
    again();
    if (how === "words" && words) return make(started, words);
    show(started);
    goTo(started.id);
    say(how === "land" ? `${started.name} starts as the land that is there. Work on it, then bring it into the master.`
      : `${started.name} is under ${master!.name} now. Bring it in when it's ready.`);
  });
  const move = (place: Place) => void run(async () => {
    const moved = await api.moveFloor(asking!.moving!.id!, place);
    if (moved.id === id) show(moved);
    setAsking(null);
    say(`${moved.name} has its new place. Bring it in again and the master follows.`);
    again();
  });

  return {
    panel: <MapsPanel maps={here} world={world} projectId={id ?? ""} projects={projects} busy={busy} actions={actions} />,
    bar: here && floor && <FloorBar maps={here} floor={floor} busy={busy} onMaster={() => goTo(here.master.id)} onBring={() => actions.bring(floor)} />,
    windows: <>
      {asking && here && world && (!asking.master || asking.master === here.master.id) && (
        <NewFloorDialog key={asking.moving?.number ?? "new"} maps={here} world={world} projects={projects} busy={busy} moving={asking.moving?.number}
          onStart={start} onMove={move} onClose={() => setAsking(null)} />
      )}
      {naming && <RenameDialog name={naming.name} onClose={() => setNaming(null)}
        onRename={(name) => { rename(naming.id!, name); again(); }} />}
    </>,
    startIn: (id) => setAsking({ master: id }),
  };
}
