import clearing from "../../assets/starts/clearing.jpg";
import scene from "../../assets/starts/scene.jpg";
import { useState, type ReactNode, type Ref } from "react";
import { pictureUrl } from "../../api";
import type { PromptPreset } from "../../lib/presets";
import type { ProjectSummary, Together } from "../../types";
import { number, timeAgo } from "../../lib/format";
import { arranged, ORDERS, type Order } from "../../lib/worlds";
import { Button } from "../../ui/Button";
import { FileButton, Select } from "../../ui/Field";
import { Menu } from "../../ui/Menu";
import { MapIcon, More } from "../Icons";
import { TogetherDialog } from "../maps/TogetherDialog";
import { RenameDialog } from "./RenameDialog";
import { MasterCard } from "./MasterCard";
import { WorldCard } from "./WorldCard";
import "./Home.css";

/** With more worlds than this, there is a box to find one. */
const FEW = 8;

/** Where the studio opens: a place to type, ideas to start from, and the saved worlds. */
export function Home({ mainRef, projects, presets, busy, prompt, onStart, onOpen, onRename, onDuplicate, onDelete, onOpenFile, onClearing, onNewFloor, onTogether }: {
  mainRef: Ref<HTMLElement>; projects: ProjectSummary[]; presets: PromptPreset[]; busy: boolean;
  /** The prompt bar, or the progress while a world is built. */
  prompt: ReactNode;
  onStart: (text: string) => void; onOpen: (id: string) => void; onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void; onDelete: (id: string) => void;
  /** A world file that was chosen or dropped here. */
  onOpenFile: (file: File) => void;
  onNewFloor: (master: string) => void;
  /** Joins saved worlds in a new one. */
  onTogether: (wish: Together) => void;
  /** Opens a copy of the small place that ships with the studio. */
  onClearing: () => void;
}) {
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [joining, setJoining] = useState(false);
  const [typed, setTyped] = useState("");
  const [order, setOrder] = useState<Order>("changed");
  const worlds = projects.filter((item) => item.has_preview && !item.master_id), many = worlds.length > FEW;
  const shown = many ? arranged(worlds, typed, order) : worlds;
  const floorsOf = (id: string) => projects.filter((item) => item.master_id === id).sort((a, b) => (a.place?.number ?? 0) - (b.place?.number ?? 0));
  const alone = (item: ProjectSummary) => !floorsOf(item.id).length, masters = shown.filter((item) => !alone(item)), others = shown.filter(alone);
  const options = (item: ProjectSummary, up?: boolean) => (
    <Menu label={`${item.name} options`} up={up} icon disabled={busy} items={[
      { label: "Rename", onSelect: () => setRenaming(item) },
      { label: "Duplicate", onSelect: () => onDuplicate(item.id) },
      { label: "Delete", onSelect: () => onDelete(item.id) },
    ]}><More size={16} /></Menu>
  );
  return (
    <main className="home" ref={mainRef} tabIndex={-1}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
      onDrop={(event) => {
        const file = event.dataTransfer.files[0];
        if (!file) return;
        event.preventDefault();
        onOpenFile(file);
      }}>
      <div className="home__scene"><img className="home__picture" src={scene} alt="" /></div>
      <div className="home__page">
        <div className="home__top">
          <h1 className="home__title">What do you want to build?</h1>
          {prompt}
        </div>
        <section aria-labelledby="home-start">
          <div className="home__head">
            <h2 className="home__heading" id="home-start">Start from an idea</h2>
            <span className="home__note">Pictures of worlds this studio made</span>
          </div>
          <div className="home__grid">
            <WorldCard name="The clearing" meta="Ready made: a cottage, an old tree, a stone path" picture={clearing} busy={busy} onOpen={onClearing} />
            {presets.map((preset) => (
              <WorldCard key={preset.title} name={preset.title} meta={preset.tag} picture={preset.picture} busy={busy}
                onOpen={() => onStart(preset.text)} />
            ))}
          </div>
        </section>
        <section aria-labelledby="home-worlds">
          <div className="home__head">
            <h2 className="home__heading" id="home-worlds">Your worlds</h2>
            <div className="home__side">
              <span className="home__note" role="status">
                {!worlds.length ? "None yet" : shown.length < worlds.length ? `${number(shown.length)} of ${number(worlds.length)}` : `${number(worlds.length)}, saved on this PC`}
              </span>
              {worlds.filter(alone).length > 1 && <Button disabled={busy} onClick={() => setJoining(true)}><MapIcon size={15} />Put worlds together</Button>}
              <FileButton label="Open a world file" accept=".allfloors,.json" onFile={onOpenFile} />
            </div>
          </div>
          {many && (
            <div className="home__find">
              <input className="field__input home__search" type="search" aria-label="Search your worlds" placeholder="Search names and descriptions"
                value={typed} onChange={(event) => setTyped(event.target.value)} />
              <Select label="Sort by" hideLabel value={order} options={ORDERS} onChange={setOrder} />
            </div>
          )}
          {many && !shown.length && <p className="home__none">No world has “{typed.trim()}” in its name or description.</p>}
          {masters.map((item) => (
            <MasterCard key={item.id} master={item} floors={floorsOf(item.id)} busy={busy} onOpen={onOpen} onNewFloor={() => onNewFloor(item.id)}
              menu={(world) => options(world, world !== item)} />
          ))}
          <div className="home__grid">
            {others.map((item) => (
              <WorldCard key={item.id} name={item.name} meta={`${timeAgo(item.updated_at)} · ${number(item.object_count)} objects`}
                picture={pictureUrl(item)} busy={busy} onOpen={() => onOpen(item.id)} menu={options(item, true)} />
            ))}
          </div>
        </section>
      </div>
      {joining && <TogetherDialog worlds={others} busy={busy} onClose={() => setJoining(false)}
        onJoin={(wish) => { setJoining(false); onTogether(wish); }} />}
      {renaming && <RenameDialog name={renaming.name} onClose={() => setRenaming(null)}
        onRename={(name) => onRename(renaming.id, name)} />}
    </main>
  );
}
