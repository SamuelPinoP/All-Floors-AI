import { useState } from "react";
import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../types";
import { atmosphereFromLighting, sampleAtmosphere } from "../viewport/atmosphere";
import { clock } from "../lib/format";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, NumberField, Select, Slider, Switch, TextField } from "../ui/Field";
import "./Editor.css";

export function AtmosphereEditor({ preview, busy, edit, close }: {
  preview: Preview; busy: boolean; edit: (command: Record<string, unknown>) => Promise<boolean>; close: () => void;
}) {
  const initial = (): AtmosphereTrack => preview.atmosphere ?? {
    settings: atmosphereFromLighting(preview.lighting, preview.wind), keyframes: [], duration: 60, cursor: 0, playing: false,
  };
  const [track, setTrack] = useState<AtmosphereTrack>(initial);
  const [frame, setFrame] = useState(-1);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState("Sunlit valley");
  const settings = frame < 0 ? track.settings : track.keyframes[frame]?.settings ?? track.settings;
  function change(value: AtmosphereSettings) {
    setTrack((t) => frame < 0 ? { ...t, settings: value } :
      { ...t, keyframes: t.keyframes.map((f, i) => i === frame ? { ...f, settings: value } : f) });
  }
  const fields = [
    ["Time of day", "hour", 0, 24, 0.25], ["Sun direction", "azimuth", -360, 360, 1],
    ["Sunlight", "sun_intensity", 0, 10, 0.1], ["Sky light", "sky_intensity", 0, 5, 0.05],
    ["Brightness", "exposure", 0.1, 4, 0.05], ["Fog", "fog", 0, 1, 0.01],
    ["Rain", "rain", 0, 1, 0.01], ["Clouds", "cloud", 0, 1, 0.01],
  ] as const;
  function addFrame() {
    if (track.keyframes.length >= 16 || track.keyframes.some((f) => Math.abs(f.time - track.cursor) < 0.001)) return;
    const keyframes = [...track.keyframes, { time: track.cursor, settings: structuredClone(settings) }].sort((a, b) => a.time - b.time);
    setTrack({ ...track, keyframes });
    setFrame(keyframes.findIndex((f) => f.time === track.cursor));
  }
  const presets = [...new Set(["Sunlit valley", "Rainy forest", ...Object.keys(preview.atmosphere_presets ?? {})])];
  return <div className="editor">
    <FieldGroup title="Looks">
      <Select label="Preset" value={preset} onChange={setPreset} options={presets.map((value) => ({ value, label: value }))} />
      <Button disabled={busy} onClick={() => void edit({ type: "apply_atmosphere_preset", name: preset })}>Apply preset</Button>
      <TextField label="New preset name" value={name} maxLength={60} onChange={setName} />
      <Button disabled={busy || !name.trim()} onClick={() => void edit({
        type: "save_atmosphere_preset", name: name.trim(), settings,
      }).then((ok) => { if (ok) { setPreset(name.trim()); setName(""); } })}>Save preset</Button>
    </FieldGroup>
    <FieldGroup title="Sun and weather">
      {fields.map(([label, key, min, max, step]) => <Slider key={key} label={label} min={min} max={max} step={step}
        value={settings[key]} format={key === "hour" ? clock : undefined}
        onChange={(value) => change({ ...settings, [key]: value })} />)}
      <Switch label="Set the sun's height by hand" checked={settings.elevation !== null}
        onChange={(on) => change({ ...settings, elevation: on ? 35 : null })} />
      {settings.elevation !== null && <Slider label="Sun height" unit="°" min={-90} max={90} step={1} value={settings.elevation}
        onChange={(elevation) => change({ ...settings, elevation })} />}
    </FieldGroup>
    <FieldGroup title="Colors">
      {([["Sky", "sky_top"], ["Horizon", "horizon"], ["Fog", "fog_color"], ["Sunlight", "sun_color"]] as const)
        .map(([label, key]) => <ColorField key={key} label={label} value={settings[key]}
          onChange={(value) => change({ ...settings, [key]: value })} />)}
    </FieldGroup>
    <FieldGroup title="Wind">
      {([["Direction", "direction", -360, 360, 1], ["Strength", "strength", 0, 2, 0.05], ["Speed", "speed", 0, 5, 0.1]] as const)
        .map(([label, key, min, max, step]) => <Slider key={key} label={label} min={min} max={max} step={step}
          value={settings.wind[key]} onChange={(value) => change({ ...settings, wind: { ...settings.wind, [key]: value } })} />)}
    </FieldGroup>
    <FieldGroup title="Weather over time" hint="Add moments and the sky changes smoothly from one to the next.">
      <Slider label="Moment" min={0} max={1} step={0.01} value={track.cursor}
        onChange={(cursor) => setTrack({ ...track, cursor })} />
      <NumberField label="Length" unit="s" min={5} max={600} value={track.duration}
        onChange={(value) => setTrack({ ...track, duration: Number(value) })} />
      <div className="editor__actions">
        <Button aria-pressed={frame === -1} onClick={() => setFrame(-1)}>Start</Button>
        {track.keyframes.map((f, i) => <Button key={f.time} aria-pressed={frame === i}
          onClick={() => { setFrame(i); setTrack({ ...track, cursor: f.time }); }}>{Math.round(f.time * 100)}%</Button>)}
        <Button disabled={track.keyframes.length >= 16} onClick={addFrame}>Add moment</Button>
        <Button disabled={frame < 0} onClick={() => {
          setTrack({ ...track, keyframes: track.keyframes.filter((_, i) => i !== frame) }); setFrame(-1);
        }}>Remove moment</Button>
      </div>
      <div className="editor__actions">
        <Button disabled={busy} onClick={() => void edit({ type: "set_atmosphere", track: { ...track, playing: false } })
          .then((ok) => { if (ok) close(); })}>Show this moment</Button>
        <Button disabled={busy} onClick={() => void edit({ type: "set_atmosphere", track: { ...track, playing: !track.playing } })
          .then((ok) => { if (ok) close(); })}>{track.playing ? "Pause" : "Play"}</Button>
      </div>
    </FieldGroup>
    <div className="editor__wide editor__actions">
      <Button kind="main" disabled={busy} onClick={() => void edit({ type: "set_atmosphere", track })}>Apply atmosphere</Button>
      <span>{clock(sampleAtmosphere(track, track.cursor).hour)} at this moment</span>
    </div>
  </div>;
}
