import { useState } from "react";
import type { Project } from "../types";
import { fileName, saveFile } from "../lib/saveFile";
import { api } from "../api";
import { PICTURE_SIDE, PICTURE_SIDES, PICTURE_WORDS, type PictureSide } from "../lib/exportPictures";
import { Button, ButtonLink, Spinner } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Select } from "../ui/Field";
import { GameDialog } from "./GameDialog";
import "./ExportDialog.css";

const SCENERY = "grass and flowers, which grow around you as you walk, and the movement of water, wind and weather";

/** Every way to take a world out of the studio, and what each file can't hold. */
export function ExportDialog({ project, model, pack, unreal, canReach, onClose }: {
  project: Project; model: (side: PictureSide) => Promise<Blob>; pack: (side: PictureSide) => Promise<Blob>; unreal: (side: PictureSide) => Promise<Blob>; canReach: (id: string) => boolean; onClose: () => void;
}) {
  const [game, setGame] = useState(false);
  const [side, setSide] = useState(PICTURE_SIDE);
  const [making, setMaking] = useState("");
  const [problem, setProblem] = useState("");
  const files = `/api/projects/${project.id}`;
  const name = fileName(project.name, "world");

  async function make(format: string, ending: string, build: () => Promise<Blob>) {
    setMaking(format);
    setProblem("");
    // Let the button show that it's working before the graphics card gets busy.
    await new Promise((resolve) => setTimeout(resolve, 60));
    try { saveFile(await build(), `${name}${ending}`); }
    catch (error) { setProblem(error instanceof Error ? error.message : "The file could not be made."); }
    finally { setMaking(""); }
  }

  if (game) return <GameDialog project={project} canReach={canReach} onBack={() => setGame(false)} onClose={onClose} />;

  const formats = [
    { title: "3D model", about: "One GLB file for Blender, Unreal, Unity and most other 3D programs. Every object has its own name and place, and people, animals and monsters have a skeleton and clips.",
      without: `${SCENERY}, and the sky`, run: () => make("3D model", ".glb", () => model(side)) },
    { title: "Game-ready models", about: "A ZIP with every model of this world for your own game, in Unreal, Unity, Godot or Blender. Each has lighter copies for further away and a simple shape to collide with, and a list says where every copy stands.",
      without: "the land, roads, water and people", run: () => make("Game-ready models", "-models.zip", () => pack(side)) },
    { title: "Godot project", about: "A game you can open and walk around in, in Godot 4.3 or newer. It has the same world with its people and animals moving, a sky and a player.",
      without: SCENERY, run: () => make("Godot project", "-godot.zip", async () => api.godotProject(project.id, await model(side))) },
    { title: "Unreal project", about: "A project for Unreal Engine 5.4 or newer that builds its own level the first time you open it: everything at its place, with Unreal's own sun, sky, clouds, mist and grass. New: nobody has opened one in Unreal yet, and its README says what to do if something is missing.",
      without: "people, animals and monsters, wind, waves and sounds", run: () => make("Unreal project", "-unreal.zip", () => unreal(side)) },
    { title: "Terrain", about: "The bare land as a heightmap, surface masks and a mesh, for a terrain tool.",
      without: "objects, plants, roads and water", href: `${files}/terrain/export` },
    { title: "World file", about: "The whole world in one file, to keep, to move to another PC or to send to someone with All Floors AI. Your undo steps and chat go along.",
      without: "nothing", href: `${files}/world` },
  ];
  return (
    <Dialog title="Export this world" onClose={onClose}>
      <div className="export__pictures">
        <Select label="Pictures on walls and objects" value={String(side)} disabled={Boolean(making)} onChange={(value) => setSide(Number(value) as PictureSide)}
          options={PICTURE_SIDES.map((value) => ({ value: String(value), label: PICTURE_WORDS[value] }))} />
        <p>Colour, bumps, and shade, roughness and metal, in every model you download. Larger pictures make larger files.</p>
      </div>
      <ul className="export">
        <li className="export__format">
          <div>
            <h3 className="export__title">Game</h3>
            <p>A finished game that plays in any web browser. Send it to a friend, or put it on a site like itch.io.</p>
            <p className="export__without">Nobody needs the studio, an installation or the internet to play it.</p>
          </div>
          <Button kind="main" disabled={Boolean(making)} onClick={() => setGame(true)}>Make a game</Button>
        </li>
        {formats.map(({ title, about, without, run, href }) => (
          <li key={title} className="export__format">
            <div>
              <h3 className="export__title">{title}</h3>
              <p>{about}</p>
              {without !== "nothing" && <p className="export__without">Leaves out {without}.</p>}
            </div>
            {run ? <Button kind="main" disabled={Boolean(making)} onClick={() => void run()} aria-label={`Download ${title}`}>
              {making === title ? <><Spinner /> Making…</> : "Download"}
            </Button> : <ButtonLink href={href} aria-label={`Download ${title}`}>Download</ButtonLink>}
          </li>
        ))}
      </ul>
      <p role="status" className="export__problem">{problem}</p>
    </Dialog>
  );
}
