import type { Preview, Project, ProjectSummary, SavedView } from "../types";
import type { Side } from "../viewport/SceneView";
import type { Findable } from "./find";
import { DETAILS_TABS, type DetailsTab, type Tool } from "./panels";
import { KEYS } from "./shortcuts";
import { SKIES } from "./skies";
import type { Addable } from "./starters";

export interface Studio {
  project: Project | null;
  projects: ProjectSummary[];
  addable: Addable[];
  busy: boolean;
  selected: string[];
  hidden: number;
  openWorld: (id: string) => void;
  goHome: () => void;
  settings: (tab: "view" | "shortcuts" | "about") => void;
  play: () => void;
  exportWorld: () => void;
  history: (step: -1 | 1) => void;
  tool: (tool: Tool) => void;
  details: (tab: DetailsTab) => void;
  look: (side: Side | "first" | "world") => void;
  showView: (view: SavedView) => void;
  sky: (settings: (typeof SKIES)[number]["settings"]) => void;
  add: (item: Addable) => void;
  pick: (id: string) => void;
  showAll: () => void;
  /** The settings of the grass, as after a click on it. */
  grass: () => void;
  /** What can be done with what is selected, as in its menu. */
  selection: Array<{ label: string; keys?: string; disabled?: boolean; run: () => void }>;
}

const TOOLS: Array<[Tool, string, string]> = [
  ["maps", "Maps", "floors master merge join bring combine bigger world split"],
  ["objects", "Objects", "list outliner scene search hide rename"], ["library", "Add", "library assets new place insert import model"],
  ["sky", "Sky", "light weather time day night fog clouds rain sun atmosphere wind"], ["water", "Water", "river lake sea waterfall ocean stream"],
  ["plants", "Plants", "trees forest brush paint shrubs grass foliage"], ["ground", "Ground", "terrain surface material sand gravel texture"],
  ["sound", "Sound", "volume loud quiet mute steps footsteps music piece audio noise"],
];
const DETAILS: Record<DetailsTab, string> = {
  world: "about seed", terrain: "map erosion heightmap", steps: "plan rebuild", checks: "validation problems", history: "changes undo",
  ai: "model local language", speed: "fps performance quality triangles graphics",
};
const name = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Everything that can be found by typing: what the studio does, then what is in the world, then other worlds. */
export function findables(studio: Studio): Findable[] {
  const { project, busy } = studio, preview: Preview | null = project?.preview ?? null, history = project?.edit_history;
  const list: Array<Findable | false | null | undefined> = [];
  if (preview) list.push(
    ...studio.selection.filter(({ disabled }) => !disabled).map(({ label, keys, run }) => ({ name: label, kind: "What is selected", keys, run })),
    !busy && { name: "Play world", kind: "World", words: "walk explore game start", run: studio.play },
    !busy && { name: "Export", kind: "World", words: "download save file glb godot blender unreal unity model", run: studio.exportWorld },
    !busy && history && history.cursor > 0 && { name: "Undo", kind: "World", keys: KEYS.undo, words: "back", run: () => studio.history(-1) },
    !busy && history && history.cursor < history.entries.length && { name: "Redo", kind: "World", keys: KEYS.redo, words: "forward", run: () => studio.history(1) },
    ...TOOLS.map(([tool, label, words]) => ({ name: label, kind: "Panel", words, run: () => studio.tool(tool) })),
    { name: "Grass", kind: "Panel", words: "lawn meadow color colour flowers dry tall brush paint", run: studio.grass },
    { name: "Whole world", kind: "View", keys: KEYS.world, words: "camera map overview outside geography mountains names heights", run: () => studio.look("world") },
    { name: "Back to the first view", kind: "View", words: "camera reset home frame", run: () => studio.look("first") },
    { name: "Look from above", kind: "View", words: "camera top map", run: () => studio.look("above") },
    { name: "Look from the front", kind: "View", words: "camera", run: () => studio.look("front") },
    { name: "Look from the back", kind: "View", words: "camera behind", run: () => studio.look("back") },
    { name: "Look from the left", kind: "View", words: "camera side", run: () => studio.look("left") },
    { name: "Look from the right", kind: "View", words: "camera side", run: () => studio.look("right") },
    ...(preview.views ?? []).map((view) => ({ name: view.name, kind: "View", words: "camera look kept saved", run: () => studio.showView(view) })),
    studio.hidden > 0 && { name: "Show what is hidden", kind: "View", words: "unhide all", run: studio.showAll },
    ...(busy ? [] : SKIES.map(({ label, settings }) => ({ name: label, kind: "Sky", words: "light time weather look", run: () => studio.sky(settings) }))),
    ...DETAILS_TABS.map((tab) => ({ name: tab === "ai" ? "AI" : name(tab), kind: "Details", words: DETAILS[tab], run: () => studio.details(tab) })),
  );
  list.push(
    { name: "Settings", kind: "Studio", keys: "Ctrl ,", words: "preferences options mouse field of view snapping", run: () => studio.settings("view") },
    { name: "Shortcuts", kind: "Studio", keys: "?", words: "keys keyboard help", run: () => studio.settings("shortcuts") },
    { name: "About All Floors AI", kind: "Studio", words: "version license folder", run: () => studio.settings("about") },
    project && { name: "Home", kind: "Studio", words: "new world start projects", run: studio.goHome },
  );
  if (preview) list.push(
    ...(busy ? [] : studio.addable.map((item) => ({ name: `Add ${item.label.toLowerCase()}`, kind: item.group, words: "new place put insert", run: () => studio.add(item) }))),
    ...preview.objects.map(({ id, label, category, group_name }) => ({ name: label, kind: category, words: group_name, run: () => studio.pick(id) })),
  );
  list.push(...studio.projects.filter(({ id }) => id !== project?.id)
    .map((world) => ({ name: world.name, kind: "Your worlds", words: `open ${world.prompt ?? ""}`, run: () => studio.openWorld(world.id) })));
  return list.filter((item): item is Findable => Boolean(item));
}
