import { useState } from "react";
import type { SystemInfo } from "../types";
import { DEFAULTS, LIMITS, MOVE_STEPS, TURN_STEPS, type Settings } from "../lib/settings";
import { SHORTCUTS } from "../lib/shortcuts";
import { RELEASES_URL } from "../lib/releases";
import { Button, ButtonLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FieldGroup, Select, Slider } from "../ui/Field";
import { Tabs } from "../ui/Panel";
import type { QualityChoice, QualityLevel } from "../viewport/quality";
import type { UpdateNews } from "../lib/studioWindow";
import { AboutWindow } from "./AboutWindow";
import { QualityField } from "./QualityField";
import "./SettingsDialog.css";

export type SettingsTab = "view" | "shortcuts" | "about";
const TABS = [{ id: "view", label: "View" }, { id: "shortcuts", label: "Shortcuts" }, { id: "about", label: "About" }] as const;
const MADE_WITH = [
  ["React", "MIT"], ["three.js", "MIT"], ["FastAPI", "MIT"], ["SQLite", "public domain"], ["llama.cpp", "MIT"], ["Qwen3-VL, the local AI", "Apache 2.0"],
];

/** The studio's own settings, every shortcut, and what this program is. */
export function SettingsDialog({ tab, onTab, settings, onChange, quality, level, onQuality, system, news, onGreet, onClose }: {
  tab: SettingsTab; onTab: (tab: SettingsTab) => void; settings: Settings; onChange: (settings: Settings) => void;
  /** `level` is what Automatic settled on for the open world. */
  quality: QualityChoice; level?: QualityLevel; onQuality: (choice: QualityChoice) => void;
  system: SystemInfo | null; news: UpdateNews | null;
  /** Shows the first steps again. */
  onGreet: () => void; onClose: () => void;
}) {
  const [found, setFound] = useState("");
  const set = (change: Partial<Settings>) => onChange({ ...settings, ...change });
  const usual = quality === "auto" && Object.entries(DEFAULTS).every(([key, value]) => settings[key as keyof Settings] === value);
  const wanted = found.trim().toLowerCase();
  const groups = SHORTCUTS.map(({ group, rows }) => ({ group, rows: rows.filter(({ keys, does }) => `${keys} ${does}`.toLowerCase().includes(wanted)) }))
    .filter(({ rows }) => rows.length);

  return (
    <Dialog title="Settings" large live onClose={onClose}>
      <Tabs label="Settings" value={tab} tabs={TABS} onChange={onTab} />
      <div role="tabpanel" aria-label={TABS.find((item) => item.id === tab)?.label} className="settings">
        {tab === "view" && <>
          <QualityField quality={quality} level={level} onQuality={onQuality} />
          <FieldGroup title="Looking">
            <Slider label="Field of view" unit="°" min={LIMITS.field[0]} max={LIMITS.field[1]} step={1} value={settings.field} onChange={(field) => set({ field })} />
            <Slider label="Mouse speed" min={LIMITS.mouse[0]} max={LIMITS.mouse[1]} step={0.1} value={settings.mouse} onChange={(mouse) => set({ mouse })} />
            <Slider label="Mouse speed in Play" min={LIMITS.look[0]} max={LIMITS.look[1]} step={0.1} value={settings.look} onChange={(look) => set({ look })} />
          </FieldGroup>
          <FieldGroup title="Sound">
            <Slider label="Volume in Play" unit="%" min={LIMITS.sound[0]} max={LIMITS.sound[1]} step={5} value={settings.sound} onChange={(sound) => set({ sound })} />
            <Slider label="Music in Play" unit="%" min={LIMITS.music[0]} max={LIMITS.music[1]} step={5} value={settings.music} onChange={(music) => set({ music })} />
          </FieldGroup>
          <FieldGroup title="Snapping">
            <div className="settings__pair">
              <Select label="Move in steps of" value={String(settings.moveStep)} onChange={(step) => set({ moveStep: Number(step) })}
                options={MOVE_STEPS.map((step) => ({ value: String(step), label: `${step} m` }))} />
              <Select label="Turn in steps of" value={String(settings.turnStep)} onChange={(step) => set({ turnStep: Number(step) })}
                options={TURN_STEPS.map((step) => ({ value: String(step), label: `${step}°` }))} />
            </div>
          </FieldGroup>
          <p className="settings__foot">
            Kept on this PC, for every world.
            <Button disabled={usual} onClick={() => { onChange(DEFAULTS); if (quality !== "auto") onQuality("auto"); }}>Reset</Button>
          </p>
        </>}
        {tab === "shortcuts" && <>
          <input type="search" className="field__input" aria-label="Search shortcuts" placeholder="Search" value={found} onChange={(event) => setFound(event.target.value)} />
          <div className="settings__keys">
            {groups.map(({ group, rows }) => (
              <section key={group}>
                <h3 className="settings__group">{group}</h3>
                <dl>{rows.map(({ keys, does }) => <div key={keys + does} className="settings__key"><dt><kbd>{keys}</kbd></dt><dd>{does}</dd></div>)}</dl>
              </section>
            ))}
            {!groups.length && <p>No shortcut has “{found}”.</p>}
          </div>
          <p className="settings__foot">New here, or showing someone?<Button onClick={onGreet}>Show the first steps</Button></p>
        </>}
        {tab === "about" && <>
          <p className="settings__version">All Floors AI {system?.app.version}</p>
          <p>A studio that turns words into 3D worlds you can walk in. It runs on this PC and is free. Your words, pictures and worlds never leave it.</p>
          <AboutWindow news={news} onLocalAi={() => { onClose(); window.dispatchEvent(new Event("open-local-ai")); }} />
          <dl className="settings__facts">
            {system?.app.data_folder && <div><dt>Your worlds</dt><dd className="settings__path">{system.app.data_folder}</dd></div>}
            <div><dt>License</dt><dd>{system?.app.license ?? "MIT"}</dd></div>
            <div><dt>Made with</dt><dd>{MADE_WITH.map(([name, license]) => `${name} (${license})`).join(", ")}</dd></div>
          </dl>
          <ButtonLink className="settings__news" href={RELEASES_URL} target="_blank" rel="noreferrer">What's new in each version</ButtonLink>
        </>}
      </div>
    </Dialog>
  );
}
