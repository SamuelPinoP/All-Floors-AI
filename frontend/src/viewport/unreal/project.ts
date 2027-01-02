import * as THREE from "three";
import { strToU8, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { plainName, type PackFile, type Placement } from "../gamePack";
import { toGlb } from "../worldExport";
import build from "./build_world.py?raw";
import { forUnreal } from "./glb";

/** A whole world for Unreal, in metres with y up, as the studio has it. */
export interface UnrealWorld {
  title: string;
  files: PackFile[];
  placements: Placement[];
  /** The land with its roads and paving, and what is wet, each as one file of named meshes. */
  land: Uint8Array;
  water: Uint8Array | null;
  /** Where grass and flowers stand: x, y, z, a turn and a size for each, by the name of the model. */
  meadow: Record<string, number[][]>;
  /** The way to the sun or the moon, and how much of a night it is. */
  sun: { way: number[]; night: number };
  /** Share of a view that haze hides in one metre. */
  haze: number;
  clouds: number;
  /** Where the player begins: x, y, z and a turn. */
  start: [number, number, number, number];
}

/** A box that says how a version of Unreal turns and scales a file. build_world.py measures it. */
export function checkBox(): THREE.Object3D {
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3).translate(1.5, 3, 4.5), new THREE.MeshStandardMaterial({ name: "Check" }));
  box.name = "SM_Check";
  box.position.set(10, 0, 0);
  return new THREE.Group().add(box);
}

const PROJECT = JSON.stringify({
  FileVersion: 3, EngineAssociation: "5.5", Category: "", Description: "Made with All Floors AI",
  Plugins: [{ Name: "PythonScriptPlugin", Enabled: true }, { Name: "EditorScriptingUtilities", Enabled: true }],
}, null, "\t");

/** Lumen, virtual shadows and distance fields on, the level to open, and the script that builds it. */
const ENGINE = `[/Script/EngineSettings.GameMapsSettings]
EditorStartupMap=/Game/World/World.World
GameDefaultMap=/Game/World/World.World

[/Script/Engine.RendererSettings]
r.DynamicGlobalIlluminationMethod=1
r.ReflectionMethod=1
r.Shadow.Virtual.Enable=1
r.GenerateMeshDistanceFields=True
r.AllowStaticLighting=False
r.DefaultFeature.AutoExposure.ExtendDefaultLuminanceRange=True

[/Script/WindowsTargetPlatform.WindowsTargetSettings]
DefaultGraphicsRHI=DefaultGraphicsRHI_DX12
!D3D12TargetedShaderFormats=ClearArray
+D3D12TargetedShaderFormats=PCD3D_SM6

[/Script/PythonScriptPlugin.PythonScriptPluginSettings]
+StartupScripts=build_world.py
`;

const README = (world: UnrealWorld, name: string, without: string[]) => `${world.title}: a project for Unreal Engine 5
Made with All Floors AI. Everything in it is yours to use in any game, sold or free.

This is new. It was written after Epic's own pages and tested against a stand-in, and nobody has opened it in Unreal yet.
If something is missing, World/what-happened.txt says what Unreal answered.

1. Unpack the whole ZIP, and open ${name}.uproject with Unreal Engine 5.4 or newer. If Unreal asks to convert it, say yes.
2. Wait. The first time, the project imports its models, puts ${world.placements.length} things in their places and saves the level as Content/World/World.
   A bar shows how far it is. It never does that again, so what you change stays yours.
3. Press Play. W A S D fly through the level.

What comes along
  - every building, car, tree, rock and street thing at its place, with lighter copies for further away and shapes to collide with
  - doors, wheels and other parts that move, as actors of their own beside the thing they belong to
  - the land, its roads and its water, as meshes
  - Unreal's own sun, sky, clouds and mist at the hour and in the weather of this world, with Lumen and virtual shadows on
  - grass and flowers around the place where you start, as Unreal's own foliage

What doesn't
${without.map((line) => `  - ${line}`).join("\n")}

To build the level again, delete the folder Content/World and open the project once more.
`;

/** The project as a ZIP. Unreal builds its level from it the first time it opens. */
export async function unrealProject(world: UnrealWorld): Promise<Blob> {
  const name = plainName(world.title).replace(/^(\d)/, "W$1").slice(0, 20).replace(/_+$/, ""), models: object[] = [], entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  const model = (file: PackFile, folder: string, solid: "shapes" | "itself" | null) => {
    const { bytes, parts } = forUnreal(file.bytes, file.name, file.kind === "Plants" || file.kind === "Meadow");
    entries[`World/Models/${file.name}.glb`] = [bytes, { level: 0 }];
    models.push({ name: file.name, folder, solid, parts });
  };
  const placements = world.placements.filter(({ model: used }) => world.files.some((file) => file.name === used && file.kind !== "Creatures"));
  const here = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  model({ name: "SM_Land", bytes: world.land }, "Land", "itself");
  placements.push({ model: "SM_Land", name: "Land", ...here });
  if (world.water) { model({ name: "SM_Water", bytes: world.water }, "Land", null); placements.push({ model: "SM_Water", name: "Water", ...here }); }
  for (const file of world.files) if (file.kind !== "Creatures") model(file, file.kind ?? "Things", file.airy ? null : "shapes");
  entries["World/Models/SM_Check.glb"] = [forUnreal(new Uint8Array(await (await toGlb(checkBox())).arrayBuffer()), "SM_Check", false).bytes, { level: 0 }];
  const { title, sun, haze, clouds, start, meadow } = world, text = (words: string): [Uint8Array, { level: 6 }] => [strToU8(words), { level: 6 }];
  entries["World/world.json"] = text(JSON.stringify({ name: title, sun, haze, clouds, start, models, placements, meadow }));
  entries[`${name}.uproject`] = text(PROJECT);
  entries["Config/DefaultEngine.ini"] = text(ENGINE);
  entries["Content/Python/build_world.py"] = text(build);
  entries["README.txt"] = text(README(world, name, [
    "people, animals and monsters, who need their movements in Unreal's own way",
    "wind in the leaves, waves on the water, sounds and what things do in Play",
    "land as an Unreal landscape: it is one mesh, and can't be sculpted there",
  ]));
  return new Blob([zipSync(Object.fromEntries(Object.entries(entries).map(([path, entry]) => [`${name}/${path}`, entry]))) as BlobPart], { type: "application/zip" });
}
