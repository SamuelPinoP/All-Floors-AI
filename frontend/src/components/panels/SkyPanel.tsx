import { useMemo, useState } from "react";
import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../../types";
import { atmosphereFromLighting, sampleAtmosphere } from "../../viewport/atmosphere";
import type { EditScene } from "../../lib/edits";
import { clock } from "../../lib/format";
import { SKIES } from "../../lib/skies";
import { useDraft } from "../../lib/useDraft";
import { Button } from "../../ui/Button";
import { ColorField, FieldGroup, NumberField, Slider, Switch, TextField } from "../../ui/Field";
import { Swatches } from "../../ui/Swatches";
import "../Editor.css";

type NumberKey = "hour" | "azimuth" | "sun_intensity" | "sky_intensity" | "exposure" | "fog" | "rain" | "snow" | "cloud";
type Row = readonly [label: string, key: NumberKey, min: number, max: number, step: number];

const MAIN: Row[] = [
  ["Time of day", "hour", 0, 24, 0.25], ["Fog", "fog", 0, 1, 0.01], ["Clouds", "cloud", 0, 1, 0.01], ["Rain", "rain", 0, 1, 0.01], ["Snow", "snow", 0, 1, 0.01],
];
const LIGHT: Row[] = [
  ["Brightness", "exposure", 0.1, 4, 0.05], ["Sunlight", "sun_intensity", 0, 10, 0.1], ["Sky light", "sky_intensity", 0, 5, 0.05],
  ["Sun direction", "azimuth", -360, 360, 1],
];
/** Looks that came with the studio before the pictures. Worlds may use them by name. */
const NAMED = ["Sunlit valley", "Rainy forest"];

/** The sky, light, weather and wind. Every slider shows its effect while it moves, and saves when you let go. */
export function SkyPanel({ preview, busy, edit, tryOut }: {
  preview: Preview; busy: boolean; edit: EditScene; tryOut: (change: Partial<Preview> | null) => void;
}) {
  const saved = useMemo((): AtmosphereTrack => preview.atmosphere ?? {
    settings: atmosphereFromLighting(preview.lighting, preview.wind), keyframes: [], duration: 60, cursor: 0, playing: false,
  }, [preview.atmosphere, preview.lighting, preview.wind]);
  const draft = useDraft(saved, (track) => tryOut(track && { atmosphere: { ...track, playing: false } }),
    (track) => edit({ type: "set_atmosphere", track }));
  const track = draft.value;
  const [chosen, setFrame] = useState(-1);
  const [name, setName] = useState("");
  // Undo can take a moment away.
  const frame = chosen < track.keyframes.length ? chosen : -1;
  const settings = frame < 0 ? track.settings : track.keyframes[frame].settings;

  const withSettings = (value: AtmosphereSettings): AtmosphereTrack => frame < 0 ? { ...track, settings: value }
    : { ...track, keyframes: track.keyframes.map((item, i) => (i === frame ? { ...item, settings: value } : item)) };
  const change = (part: Partial<AtmosphereSettings>) => draft.change(withSettings({ ...settings, ...part }));
  const choose = (part: Partial<AtmosphereSettings>) => void draft.choose(withSettings({ ...settings, ...part }));
  const commit = () => void draft.commit();

  const rows = (list: Row[]) => list.map(([label, key, min, max, step]) => (
    <Slider key={key} label={label} min={min} max={max} step={step} value={settings[key]} format={key === "hour" ? clock : undefined}
      onChange={(value) => change({ [key]: value })} onCommit={commit} />
  ));
  const look = SKIES.find((sky) => Object.entries(sky.settings).every(([key, value]) => JSON.stringify(settings[key as keyof AtmosphereSettings]) === JSON.stringify(value)));
  const own = [...new Set([...NAMED, ...Object.keys(preview.atmosphere_presets ?? {})])];

  function addMoment() {
    if (track.keyframes.length >= 16 || track.keyframes.some((item) => Math.abs(item.time - track.cursor) < 0.001)) return;
    const keyframes = [...track.keyframes, { time: track.cursor, settings: structuredClone(settings) }].sort((a, b) => a.time - b.time);
    void draft.choose({ ...track, keyframes });
    setFrame(keyframes.findIndex((item) => item.time === track.cursor));
  }

  return <div className="editor editor--panel">
    <Swatches wide label="Skies" disabled={busy} picked={look?.label ?? null}
      items={SKIES.map((sky) => ({ id: sky.label, label: sky.label, picture: sky.picture }))}
      onPick={(id) => choose(SKIES.find((sky) => sky.label === id)!.settings)} />
    <FieldGroup title="Time and weather">{rows(MAIN)}</FieldGroup>
    <FieldGroup folded title="Light">
      {rows(LIGHT)}
      <Switch label="Set the sun's height by hand" checked={settings.elevation !== null}
        onChange={(on) => choose({ elevation: on ? 35 : null })} />
      {settings.elevation !== null && <Slider label="Sun height" unit="°" min={-90} max={90} step={1} value={settings.elevation}
        onChange={(elevation) => change({ elevation })} onCommit={commit} />}
    </FieldGroup>
    <FieldGroup folded title="Colors">
      {([["Sky", "sky_top"], ["Horizon", "horizon"], ["Fog", "fog_color"], ["Sunlight", "sun_color"]] as const)
        .map(([label, key]) => <ColorField key={key} label={label} value={settings[key]}
          onChange={(value) => change({ [key]: value })} onCommit={commit} />)}
    </FieldGroup>
    <FieldGroup folded title="Wind">
      {([["Strength", "strength", 0, 2, 0.05], ["Speed", "speed", 0, 5, 0.1], ["Direction", "direction", -360, 360, 1]] as const)
        .map(([label, key, min, max, step]) => <Slider key={key} label={label} min={min} max={max} step={step}
          value={settings.wind[key]} onChange={(value) => change({ wind: { ...settings.wind, [key]: value } })} onCommit={commit} />)}
    </FieldGroup>
    <FieldGroup folded title="Your own looks" hint="Keep the sky you have now under a name.">
      <div className="editor__actions">
        {own.map((item) => <Button key={item} disabled={busy} onClick={() => void edit({ type: "apply_atmosphere_preset", name: item })}>{item}</Button>)}
      </div>
      <TextField label="Name" value={name} maxLength={60} onChange={setName} />
      <Button disabled={busy || !name.trim()} onClick={() => void edit({
        type: "save_atmosphere_preset", name: name.trim(), settings,
      }).then((ok) => { if (ok) setName(""); })}>Save this look</Button>
    </FieldGroup>
    <FieldGroup folded title="Weather over time" hint="Add moments and the sky changes smoothly from one to the next.">
      <Slider label="Moment" min={0} max={1} step={0.01} value={track.cursor} format={() => clock(sampleAtmosphere(track, track.cursor).hour)}
        onChange={(cursor) => draft.change({ ...track, cursor })} onCommit={commit} />
      <div className="editor__actions">
        <Button aria-pressed={frame === -1} onClick={() => setFrame(-1)}>Start</Button>
        {track.keyframes.map((item, i) => <Button key={item.time} aria-pressed={frame === i}
          onClick={() => { setFrame(i); void draft.choose({ ...track, cursor: item.time }); }}>{Math.round(item.time * 100)}%</Button>)}
        <Button disabled={busy || track.keyframes.length >= 16} onClick={addMoment}>Add moment</Button>
        <Button disabled={busy || frame < 0} onClick={() => {
          void draft.choose({ ...track, keyframes: track.keyframes.filter((_, i) => i !== frame) }); setFrame(-1);
        }}>Remove moment</Button>
      </div>
      <NumberField label="Length" unit="s" min={5} max={600} value={track.duration}
        onChange={(value) => { if (Number(value) >= 5 && Number(value) <= 600) draft.change({ ...track, duration: Number(value) }); }} onCommit={commit} />
      <Button disabled={busy || track.keyframes.length < 2} onClick={() => void draft.choose({ ...track, playing: !track.playing })}>
        {track.playing ? "Pause" : "Play"}</Button>
    </FieldGroup>
  </div>;
}
