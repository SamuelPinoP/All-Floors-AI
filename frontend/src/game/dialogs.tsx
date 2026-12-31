import { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Select, Slider, Switch } from "../ui/Field";
import type { Spell } from "../engine/spells";
import type { GameSettings } from "./session";

const QUALITIES = [
  { value: "auto", label: "Best for this device" },
  { value: "low", label: "Low, for older computers" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "ultra", label: "Highest" },
] as const;

export function SettingsDialog({ settings, music, onChange, onClose }: {
  /** Whether the game has any. */
  music: boolean;
  settings: GameSettings; onChange: (settings: GameSettings) => void; onClose: () => void;
}) {
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const follow = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", follow);
    return () => document.removeEventListener("fullscreenchange", follow);
  }, []);
  const fill = (on: boolean) => {
    // A page that isn't allowed to fill the screen stays as it is.
    void Promise.resolve(on ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => {});
  };
  return (
    <Dialog title="Settings" onClose={onClose} actions={<Button kind="main" onClick={onClose}>Done</Button>}>
      <div className="game__settings">
        <Select label="Picture quality" value={settings.quality} options={QUALITIES} onChange={(quality) => onChange({ ...settings, quality })} />
        <Slider label="Sound" unit="%" min={0} max={100} step={5} value={Math.round(settings.sound * 100)} onChange={(sound) => onChange({ ...settings, sound: sound / 100 })} />
        {music && <Slider label="Music" unit="%" min={0} max={100} step={5} value={Math.round(settings.music * 100)} onChange={(value) => onChange({ ...settings, music: value / 100 })} />}
        <Slider label="Look speed" min={0.2} max={3} step={0.1} value={settings.look} onChange={(look) => onChange({ ...settings, look })} />
        <Switch label="Swap up and down when looking" checked={settings.inverted} onChange={(inverted) => onChange({ ...settings, inverted })} />
        {document.fullscreenEnabled && <Switch label="Full screen" checked={full} onChange={fill} />}
      </div>
    </Dialog>
  );
}

const CONTROLS: [string, string, string][] = [
  ["Walk", "W A S D", "Left stick"], ["Run", "Shift", "Trigger"], ["Jump, or swim up", "Space", "A"], ["Dive, in the water", "C", "B"], ["Look", "Mouse", "Right stick"],
  ["Use or talk", "E", "X"], ["Change view", "V", "Y"], ["Menu", "Esc", "Start"],
];

/** The buttons that cast on a gamepad, for the first spells. The others have only their key. */
const CAST_WITH = ["Right bumper", "B"];

export function ControlsDialog({ spells, onClose }: { spells: readonly Spell[]; onClose: () => void }) {
  const controls = [...CONTROLS, ...spells.map((spell, at): [string, string, string] => [spell.name, spell.key.toUpperCase(), CAST_WITH[at] ?? ""]),
    ...(spells.length ? [["Next enemy", "Tab", "Left bumper"] as [string, string, string]] : [])];
  return (
    <Dialog title="Controls" onClose={onClose} actions={<Button kind="main" onClick={onClose}>Done</Button>}>
      <table className="game__controls">
        <thead><tr><th scope="col">To</th><th scope="col">Keyboard</th><th scope="col">Gamepad</th></tr></thead>
        <tbody>{controls.map(([act, key, pad]) => (
          <tr key={act}><th scope="row">{act}</th><td><kbd className="play__key">{key}</kbd></td><td>{pad && <kbd className="play__key">{pad}</kbd>}</td></tr>
        ))}</tbody>
      </table>
      <p className="game__note">On a touch screen, push the stick to walk and drag anywhere else to look around.</p>
    </Dialog>
  );
}
