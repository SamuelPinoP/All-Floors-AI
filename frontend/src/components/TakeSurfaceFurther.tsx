import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { api, type Handover, type SurfacePart } from "../api";
import { AT_ONCE, greenPointsDown, PICTURE_NAMES, pictureUrl, PREVIEW, returnedPictures, seams, SHADE, surfaceFile, turnGreen, withPictures } from "../lib/surfaceFiles";
import { drawSurface, litPicture, shadeOf, surfaceMaterial, toCanvas, type Surface } from "../lib/surfaces";
import { useHere, useLook, words } from "../lib/useLook";
import { studiosFor } from "../studios/studios";
import type { MaterialChannel, MaterialSettings } from "../types";
import { Button, ButtonLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Switch } from "../ui/Field";
import { Notice } from "../ui/Panel";
import { FolderPlace, Programs } from "./Handover";
import "./TakeFurther.css";

const choices = studiosFor("surface");
/** Dots along one side of a picture that the studio draws for another program. */
const SIDE = 1024;

/** What a surface belongs to, and how it gets back there. */
export interface FurtherSurface {
  projectId: string; part: SurfacePart; thing?: string; label: string;
  /** How many other things have the very same surface. */
  others: number;
  /** Draws a surface on a ball and a wall. */
  look: (settings: MaterialSettings, wide: number, tall: number) => Promise<HTMLCanvasElement | null>;
  /** Puts other pictures on the surface, here or on everything that has it. False when it couldn't. */
  onUse: (maps: MaterialSettings["maps"], every: boolean) => Promise<boolean>;
}

async function pixelsOf(picture: Blob | string): Promise<HTMLCanvasElement> {
  const address = typeof picture === "string" ? pictureUrl(picture) : URL.createObjectURL(picture);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return canvas;
  } finally {
    if (typeof picture !== "string") URL.revokeObjectURL(address);
  }
}
const readOf = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
const fileOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("A picture couldn't be made."))), "image/png"));

/** The pictures of a surface as they go out. One that the studio draws itself goes out finer than it is shown. */
async function goingOut(settings: MaterialSettings, drawn: Surface | null): Promise<{ pictures: Partial<Record<MaterialChannel, HTMLCanvasElement>>; shade?: HTMLCanvasElement }> {
  const own = drawn && surfaceMaterial(drawn, 1, 1).maps, fine = drawn && drawSurface(drawn, SIDE);
  const finer: Partial<Record<MaterialChannel, ImageData>> = fine ? { base_color: fine.colour, normal: fine.normal, roughness: fine.rough } : {};
  const all = await Promise.all((Object.entries(settings.maps) as Array<[MaterialChannel, string]>).map(async ([channel, picture]) => {
    // Somebody may have changed one picture of the three.
    const better = own?.[channel] === picture ? finer[channel] : undefined;
    return [channel, better ? toCanvas(better) : await pixelsOf(picture)] as const;
  }));
  return { pictures: Object.fromEntries(all), ...(fine && drawn?.bumps && { shade: toCanvas(shadeOf(fine.heights, SIDE)) }) };
}

/** What was read, and from which files: `of` is what lay in the folder then. */
interface Ready { of: string; maps: MaterialSettings["maps"]; changed: MaterialChannel[]; warnings: string[]; turned: boolean }

/** A picture drawn somewhere else, shown here. */
function Shown({ draw, label }: { draw: () => Promise<HTMLCanvasElement | null>; label: string }) {
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    draw().then((canvas) => { if (live && canvas) setPicture(canvas.toDataURL("image/png")); }, () => undefined);
    return () => { live = false; };
    // It is drawn once: whoever shows another surface gives it another key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <figure className="further__look">
    {picture ? <img src={picture} alt={`${label}, on a ball and a wall`} /> : <span className="further__blank" />}
    <figcaption>{label}</figcaption>
  </figure>;
}

/** Takes the pictures of a surface to a paint program, and brings the changed ones back. */
export function TakeSurfaceFurther({ settings, drawn, further: { projectId, part, thing, label, others, look, onUse }, onClose }: {
  settings: MaterialSettings;
  /** The studio's own surface that these pictures are, if they are one. */
  drawn: Surface | null;
  further: FurtherSurface; onClose: () => void;
}) {
  const [picked, pick] = useState(choices[0].studio.id), [out, setOut] = useState<Handover | null>(null), [known, setKnown] = useState(false);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState(""), [opened, setOpened] = useState(true);
  const [every, setEvery] = useState(false), [read, setRead] = useState<Ready | null>(null);
  // What went out last week is still out.
  useEffect(() => {
    api.sentFurther(projectId).then(({ sent }) => { setOut(sent.find((item) => item.of === "surface" && item.part === part && item.thing === thing) ?? null); setKnown(true); }, () => setKnown(true));
  }, [projectId, part, thing]);
  useLook(out?.id, setOut, setTrouble);
  const program = out?.program ?? choices.find(({ studio }) => studio.id === picked)!.studio.name, used = choices.find(({ studio }) => studio.name === program)?.studio, here = useHere(), starts = used && here.includes(used.id);
  const { back, strangers } = useMemo(() => (out ? returnedPictures(out) : { back: {}, strangers: [] }), [out]);
  // What lies there now, so that a picture that is saved again is read again.
  const lies = JSON.stringify(Object.values(back).map((name) => [name, out?.found.find((file) => file.name === name)?.bytes])), ready = read?.of === lies ? read : null;

  async function send() {
    setBusy(true);
    setTrouble("");
    let made: Handover | null = null;
    try {
      const { pictures, shade } = await goingOut(settings, drawn), files: Array<[string, HTMLCanvasElement]> = Object.entries(pictures).map(([channel, canvas]) => [surfaceFile(label, channel as MaterialChannel), canvas]);
      if (shade) files.push([surfaceFile(label, SHADE), shade]);
      if (pictures.base_color) files.push([surfaceFile(label, PREVIEW), litPicture(readOf(pictures.base_color), pictures.normal && readOf(pictures.normal), pictures.roughness && readOf(pictures.roughness))]);
      made = await api.sendFurther({ project: projectId, of: "surface", part, thing, label, program, files: files.map(([name]) => ({ name })) });
      for (const [name, canvas] of files) await api.putFurther(made.id, name, await fileOf(canvas));
      setOpened((await api.showFurther(made.id).catch(() => ({ shown: false }))).shown);
      setOut(await api.lookFurther(made.id));
    } catch (error) {
      if (made) void api.endFurther(made.id).catch(() => undefined);
      setTrouble(words(error, "The pictures couldn't be made. Try again."));
    }
    setBusy(false);
  }

  const collect = useEffectEvent(async (): Promise<Ready> => {
    const maps = { ...settings.maps }, warnings: string[] = [], { pictures: went } = await goingOut(settings, drawn);
    let turned = false;
    for (const [channel, name] of Object.entries(back) as Array<[MaterialChannel, string]>) {
      let file = new Blob([await api.fetchFurther(out!.id, name)]);
      const canvas = await pixelsOf(file), pixels = readOf(canvas), sent = went[channel], first = sent ? readOf(sent) : null, { sideways, upright } = seams(pixels, first);
      if (sideways || upright) warnings.push(`${PICTURE_NAMES[channel]} has a seam ${sideways && upright ? "on all sides" : sideways ? "from left to right" : "from top to bottom"}.`);
      if (channel === "normal" && greenPointsDown(name, pixels, first)) {
        turnGreen(pixels);
        canvas.getContext("2d")!.putImageData(pixels, 0, 0);
        file = await fileOf(canvas);
        turned = true;
      }
      maps[channel] = await api.keepPicture(file);
    }
    return { of: lies, maps, changed: Object.keys(back) as MaterialChannel[], warnings, turned };
  });
  // Pictures that came back are read at once, and again when they change.
  useEffect(() => {
    let live = true;
    if (lies !== "[]") collect().then((now) => { if (live) { setRead(now); setTrouble(""); } },
      (error) => { if (live) setTrouble(words(error, "A picture couldn't be read. Save it as PNG or JPG, up to 4096 pixels on each side.")); });
    return () => { live = false; };
  }, [lies]);

  async function start() {
    setTrouble("");
    const { started } = await api.startFurther(out!.id, used!.id).catch(() => ({ started: false }));
    if (!started) setTrouble(`${program} didn't start. Open it yourself, and the pictures from the folder.`);
  }
  async function use() {
    setBusy(true);
    if (await onUse(ready!.maps, every && others > 0)) {
      await api.endFurther(out!.id).catch(() => undefined);
      onClose();
      return;
    }
    setTrouble("The surface couldn't be put on. Try again.");
    setBusy(false);
  }
  async function stop() {
    await api.endFurther(out!.id).catch(() => undefined);
    onClose();
  }

  if (!out) {
    return <Dialog title={`Take ${label} further`} onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="main" disabled={busy || !known} onClick={() => void send()}>{busy ? "Getting the pictures ready…" : "Get the pictures ready"}</Button>
    </>}>
      <div className="further">
        <p>The color, the bumps and the roughness of this surface go out as pictures. Change any of them in another program, and they come back as a new surface.</p>
        <Programs choices={choices} here={here} picked={picked} onPick={pick} />
        <p className="further__note">The pictures stay in a folder on this PC. Nobody pays to be in this list.</p>
        {trouble && <Notice tone="bad" role="alert">{trouble}</Notice>}
      </div>
    </Dialog>;
  }
  return <Dialog wide title={`${out.label} in ${program || "another program"}`} onClose={onClose} actions={<>
    <Button kind="quiet" onClick={() => void stop()}>Call it off</Button>
    {ready ? <Button kind="main" disabled={busy} onClick={() => void use()}>Use it</Button>
      : starts ? <Button kind="main" onClick={() => void start()}>Open in {program}</Button> : <Button onClick={onClose}>Later</Button>}
  </>}>
    <div className="further">
      {ready ? <>
        <div className="further__looks">
          <Shown key="first" label="Now" draw={() => look(settings, 420, 320)} />
          <Shown key={lies} label="Changed" draw={() => look(withPictures(settings, ready.maps), 420, 320)} />
        </div>
        <p className="further__note" role="status">{ready.changed.map((channel) => PICTURE_NAMES[channel]).join(", ")} changed. The rest stays as it is. {every && others >= AT_ONCE ? `Undo brings back ${AT_ONCE} things at a time.` : "One undo brings the first surface back."}</p>
        {ready.turned && <p className="further__note">Green pointed down in the picture of the bumps, as Unreal wants it, so it was turned round.</p>}
        {ready.warnings.length > 0 && <Notice tone="warn">{ready.warnings.join(" ")} It will show as a line wherever the surface starts again.</Notice>}
        {others > 0 && <Switch label={`Change all ${others + 1} things with this surface`} checked={every} onChange={setEvery} />}
      </> : <>
        <ol className="further__steps">
          <li>{starts ? `Press Open in ${program}, and the picture of the color opens. The others lie in the folder.` : `Open the pictures from this folder in ${program || "the program"}.`}</li>
          <li>Save what you changed as PNG or JPG into the same folder, under the same name.</li>
          <li>Come back here, also next week. What you didn't change stays as it is.</li>
        </ol>
        <p className="further__note">In the picture of the bumps green points up. If your program saves it the other way round, it is turned when it comes back.</p>
      </>}
      <FolderPlace out={out} opened={opened} quiet={Boolean(ready)} />
      {strangers.length > 0 && <Notice tone="warn">{strangers.join(", ")}: the studio has no use for {strangers.length > 1 ? "these pictures" : "this picture"}. Names have to end in BaseColor, Normal, Roughness, Metallic or Opacity.</Notice>}
      {out.others.length > 0 && <Notice tone="warn">{out.others.join(", ")} can't be shown here. Save it as PNG or JPG as well.</Notice>}
      {!ready && <p className="further__note" role="status">{lies !== "[]" ? "Reading what changed…" : "Nothing in the folder has changed yet."}</p>}
      {!ready && used && <ButtonLink kind="quiet" className="further__get" href={used.page} target="_blank" rel="noreferrer">Get {program}</ButtonLink>}
      {trouble && <Notice tone="bad" role="alert">{trouble}</Notice>}
    </div>
  </Dialog>;
}
