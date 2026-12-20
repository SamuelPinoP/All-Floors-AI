import { useState } from "react";
import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../types";
import { atmosphereFromLighting, sampleAtmosphere } from "../viewport/atmosphere";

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
    ["Time of day", "hour", 0, 24, 0.25], ["Sun azimuth", "azimuth", -360, 360, 1],
    ["Sun intensity", "sun_intensity", 0, 10, 0.1], ["Sky intensity", "sky_intensity", 0, 5, 0.05],
    ["Exposure", "exposure", 0.1, 4, 0.05], ["Fog", "fog", 0, 1, 0.01],
    ["Rain", "rain", 0, 1, 0.01], ["Cloud cover", "cloud", 0, 1, 0.01],
  ] as const;
  function addFrame() {
    if (track.keyframes.length >= 16 || track.keyframes.some((f) => Math.abs(f.time - track.cursor) < 0.001)) return;
    const keyframes = [...track.keyframes, { time: track.cursor, settings: structuredClone(settings) }].sort((a, b) => a.time - b.time);
    setTrack({ ...track, keyframes });
    setFrame(keyframes.findIndex((f) => f.time === track.cursor));
  }
  return <section className="atmosphere-editor">
    <header><span className="eyebrow">Environment lighting</span><h3>Atmosphere studio</h3>
      <p>Shape the sky, weather and light. Keyframes interpolate across the timeline.</p></header>
    <div className="atmosphere-presets">
      <label>Preset<select value={preset} onChange={(e) => setPreset(e.target.value)}>
        {[...new Set(["Sunlit valley", "Rainy forest", ...Object.keys(preview.atmosphere_presets ?? {})])]
          .map((p) => <option key={p}>{p}</option>)}
      </select></label>
      <button disabled={busy} onClick={() => void edit({ type: "apply_atmosphere_preset", name: preset })}>Apply preset</button>
      <label>New preset name<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      <button disabled={busy || !name.trim()} onClick={() => void edit({
        type: "save_atmosphere_preset", name: name.trim(), settings,
      }).then((ok) => { if (ok) { setPreset(name.trim()); setName(""); } })}>Save preset</button>
    </div>
    <div className="authoring-fields atmosphere-fields">
      {fields.map(([label, key, min, max, step]) => <label key={key}>{label}
        <input type="range" aria-label={label} min={min} max={max} step={step} value={settings[key]}
          onChange={(e) => change({ ...settings, [key]: Number(e.target.value) })} />
        <small>{settings[key].toFixed(step < 0.1 ? 2 : 1)}</small>
      </label>)}
      <label>Manual sun elevation<input type="checkbox" checked={settings.elevation !== null}
        onChange={(e) => change({ ...settings, elevation: e.target.checked ? 35 : null })} /></label>
      {settings.elevation !== null && <label>Elevation<input type="number" min={-90} max={90} value={settings.elevation}
        onChange={(e) => change({ ...settings, elevation: Number(e.target.value) })} /></label>}
      {(["sky_top", "horizon", "fog_color", "sun_color"] as const).map((key) => <label key={key}>
        {key.replace("_", " ")}<input type="color" value={settings[key]} onChange={(e) => change({ ...settings, [key]: e.target.value })} />
      </label>)}
      {([["Wind direction", "direction", -360, 360, 1], ["Wind strength", "strength", 0, 2, 0.05],
        ["Wind speed", "speed", 0, 5, 0.1], ["Wind time", "time", 0, 86400, 1]] as const)
        .map(([label, key, min, max, step]) => <label key={key}>{label}<input type="number" min={min} max={max} step={step}
          value={settings.wind[key]} onChange={(e) => change({ ...settings, wind: { ...settings.wind, [key]: Number(e.target.value) } })} /></label>)}
    </div>
    <div className="atmosphere-timeline"><h3>Weather timeline</h3>
      <label>Cursor<input type="range" min={0} max={1} step={0.01} value={track.cursor}
        onChange={(e) => setTrack({ ...track, cursor: Number(e.target.value) })} /></label>
      <label>Duration (seconds)<input type="number" min={5} max={600} value={track.duration}
        onChange={(e) => setTrack({ ...track, duration: Number(e.target.value) })} /></label>
      <div className="timeline-frames">
        <button className={frame === -1 ? "active" : ""} onClick={() => setFrame(-1)}>Base settings</button>
        {track.keyframes.map((f, i) => <button key={f.time} className={frame === i ? "active" : ""}
          onClick={() => { setFrame(i); setTrack({ ...track, cursor: f.time }); }}>{Math.round(f.time * 100)}%</button>)}
        <button disabled={track.keyframes.length >= 16} onClick={addFrame}>Add keyframe</button>
        <button disabled={frame < 0} onClick={() => {
          setTrack({ ...track, keyframes: track.keyframes.filter((_, i) => i !== frame) }); setFrame(-1);
        }}>Remove keyframe</button>
      </div>
      <small>Preview at cursor shows the interpolated settings when the editor closes.</small>
      <div className="timeline-frames">
        <button disabled={busy} onClick={() => void edit({ type: "set_atmosphere", track: { ...track, playing: false } }).then((ok) => { if (ok) close(); })}>Preview at cursor</button>
        <button disabled={busy} onClick={() => void edit({ type: "set_atmosphere", track: { ...track, playing: !track.playing } }).then((ok) => { if (ok) close(); })}>
          {track.playing ? "Pause timeline" : "Play timeline"}</button>
      </div>
    </div>
    <button disabled={busy} onClick={() => void edit({ type: "set_atmosphere", track })}>Apply atmosphere</button>
    <small>Current timeline sample · {sampleAtmosphere(track, track.cursor).hour.toFixed(1)} h</small>
  </section>;
}
