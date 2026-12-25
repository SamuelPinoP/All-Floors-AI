import { useEffect, useRef, useState } from "react";
import { clock } from "../lib/format";
import { hasChosenPicture, setChosenPicture } from "../lib/chosenPicture";
import { fileName, saveFile } from "../lib/saveFile";
import { Button } from "../ui/Button";
import { Slider, Switch } from "../ui/Field";
import { LENSES, type PhotoSettings } from "../viewport/photo";
import type { SceneView } from "../viewport/SceneView";
import "./PhotoPanel.css";

/** Distances are easier to set when near ones get most of the slider. */
const FAR = 400, NEAR = 0.3;
const toSlider = (metres: number) => Math.log(metres / NEAR) / Math.log(FAR / NEAR) * 100;
const toMetres = (value: number) => Math.round(NEAR * (FAR / NEAR) ** (value / 100) * 10) / 10;

/** Photo mode: the world stands still, the camera flies, and the picture is drawn at up to 4K. */
export function PhotoPanel({ view, settings, onSettings, projectId, worldName, onPicture, onDone }: {
  view: () => SceneView | null; settings: PhotoSettings; onSettings: (settings: PhotoSettings) => void; projectId: string; worldName: string; onPicture: (id: string, picture: Blob) => void; onDone: () => void;
}) {
  const [thirds, setThirds] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [chosen, setChosen] = useState(() => hasChosenPicture(projectId));
  const panel = useRef<HTMLElement>(null);

  useEffect(() => { panel.current?.focus(); }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!busy) onDone();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onDone]);

  function change(part: Partial<PhotoSettings>) {
    const next = { ...settings, ...part };
    onSettings(next);
    view()?.setPhoto(next);
  }

  async function take(use: "save" | "cover") {
    const scene = view();
    if (!scene) return;
    setBusy(true);
    setNotice("Drawing the photo at the highest quality…");
    // Let the message appear before the graphics card gets busy.
    await new Promise((resolve) => setTimeout(resolve, 60));
    try {
      const { photo, cover } = await scene.takePhoto();
      if (use === "save") {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
        saveFile(photo, `${fileName(worldName, "world")}-${stamp}.png`);
        setNotice("Saved to your downloads.");
      } else if (cover) {
        onPicture(projectId, cover);
        setChosenPicture(projectId, true);
        setChosen(true);
        setNotice("This is now the world's picture on the home screen.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The photo could not be drawn.");
    } finally {
      setBusy(false);
    }
  }

  return (<>
    {thirds && <div className="photo__thirds" aria-hidden="true" />}
    <aside className="photo" aria-label="Photo" ref={panel} tabIndex={-1}>
      <h2 className="photo__title">Photo</h2>
      <Slider label="Lens" unit="mm" min={LENSES.min} max={LENSES.max} step={1} value={settings.lens} disabled={busy} onChange={(lens) => change({ lens })} />
      <Slider label="Blur" unit="%" min={0} max={100} step={1} value={Math.round(settings.blur * 100)} disabled={busy} onChange={(value) => change({ blur: value / 100 })} />
      <Slider label="Focus" min={0} max={100} step={0.5} value={toSlider(Math.min(FAR, Math.max(NEAR, settings.focus)))} disabled={busy || settings.blur === 0}
        format={(value) => `${toMetres(value)} metres`} onChange={(value) => change({ focus: toMetres(value) })} />
      <p className="photo__hint">{settings.blur ? `Sharp at ${settings.focus} m. Double-click something to focus on it.` : "Double-click something to focus on it."}</p>
      <Slider label="Hour" min={0} max={23.9} step={0.1} value={settings.hour} format={clock} disabled={busy} onChange={(hour) => change({ hour })} />
      <Slider label="Exposure" min={-2} max={2} step={0.1} value={settings.exposure} disabled={busy} onChange={(exposure) => change({ exposure })} />
      <Switch label="Show the player" checked={settings.people} disabled={busy} onChange={(people) => change({ people })} />
      <Switch label="Lines at thirds" checked={thirds} onChange={setThirds} />
      <Button kind="main" large wide disabled={busy} onClick={() => void take("save")}>{busy ? "Drawing…" : "Save photo"}</Button>
      <Button wide disabled={busy} onClick={() => void take("cover")}>Use as the world's picture</Button>
      {chosen && <Button wide disabled={busy} onClick={() => { setChosenPicture(projectId, false); setChosen(false); setNotice("The app takes the picture again the next time you open this world."); }}>Let the app pick the picture</Button>}
      <Button wide disabled={busy} onClick={onDone}>Back to the game</Button>
      <p className="photo__notice" role="status">{notice}</p>
      <p className="photo__hint">Fly with W A S D, up and down with E and Q, faster with Shift. Drag to look around.</p>
    </aside>
  </>);
}
