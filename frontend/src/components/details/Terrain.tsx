import { useEffect, useRef } from "react";
import type { Preview, Project } from "../../types";
import { duration, number, titleCase } from "../../lib/format";
import { ButtonLink } from "../../ui/Button";
import { Empty, Facts, Section } from "../../ui/Panel";
import { Download } from "../Icons";
import { Tiles } from "./shared";

type Rgb = [number, number, number];
const BIOMES: Array<{ key: "water" | "sand" | "grass" | "rock" | "snow"; label: string; rgb: Rgb }> = [
  { key: "water", label: "Water", rgb: [72, 138, 156] },
  { key: "sand", label: "Sand", rgb: [214, 193, 145] },
  { key: "grass", label: "Grass", rgb: [108, 141, 84] },
  { key: "rock", label: "Rock", rgb: [142, 139, 131] },
  { key: "snow", label: "Snow", rgb: [234, 239, 243] },
];

function decodeMask(encoded?: string): Uint8Array | null {
  if (!encoded) return null;
  try {
    return Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The world from above: biome colours shaded by height. */
function BiomeMap({ terrain }: { terrain: Preview["terrain"] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context || !terrain.masks) return;
    const size = terrain.resolution;
    const masks = Object.fromEntries(BIOMES.map(({ key }) => [key, decodeMask(terrain.masks?.[key])]));
    const image = context.createImageData(size, size);
    let low = Infinity;
    let high = -Infinity;
    for (const height of terrain.heights) {
      low = Math.min(low, height);
      high = Math.max(high, height);
    }
    const span = Math.max(1, high - low);
    const order = ["water", "snow", "rock", "sand", "grass"];
    for (let i = 0; i < size * size; i++) {
      const key = order.find((name) => (masks[name]?.[i] ?? 0) > 127) ?? "grass";
      const rgb = BIOMES.find((biome) => biome.key === key)!.rgb;
      const shade = 0.62 + ((terrain.heights[i] - low) / span) * 0.38;
      image.data.set([rgb[0] * shade, rgb[1] * shade, rgb[2] * shade, 255], i * 4);
    }
    context.putImageData(image, 0, 0);
  }, [terrain]);
  return (
    <canvas ref={ref} width={terrain.resolution} height={terrain.resolution} className="details__map"
      role="img" aria-label="Map of the world from above" />
  );
}

function MaskMap({ encoded, rgb }: { encoded?: string; rgb: Rgb }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const bytes = decodeMask(encoded);
    if (!canvas || !bytes) return;
    const size = Math.round(Math.sqrt(bytes.length));
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return;
    const image = context.createImageData(size, size);
    for (let i = 0; i < bytes.length; i++) {
      const value = 0.12 + (bytes[i] / 255) * 0.88;
      image.data.set([rgb[0] * value, rgb[1] * value, rgb[2] * value, 255], i * 4);
    }
    context.putImageData(image, 0, 0);
  }, [encoded, rgb]);
  return <canvas ref={ref} className="details__maskmap" aria-hidden="true" />;
}

export function Terrain({ project }: { project: Project | null }) {
  const preview = project?.preview;
  if (!project || !preview?.terrain.engine) {
    return <Empty title="No terrain yet">Generate a world to see its map, rivers and ground types.</Empty>;
  }
  const { terrain, stats, stage_ms: ms } = preview;
  const summary = terrain.hydrology?.mask_summary ?? {};
  const built = (ms.terrain ?? 0) + (ms.erosion ?? 0) + (ms.hydrology ?? 0) + (ms.analysis ?? 0);
  return (
    <div className="details">
      <BiomeMap terrain={terrain} />
      <Tiles items={[
        [`${number(terrain.size_m)} m`, "on each side"],
        [String(preview.rivers.length), preview.rivers.length === 1 ? "river" : "rivers"],
        [number(stats.terrain_triangles), "triangles"],
        [duration(built), "to build"],
      ]} />
      <Section title="Ground types">
        <div className="details__masks">
          {BIOMES.map(({ key, label, rgb }) => (
            <div className="details__mask" key={key}>
              <MaskMap encoded={terrain.masks?.[key]} rgb={rgb} />
              <span>{label} {summary[`${key}_fraction`] != null && `${Math.round(summary[`${key}_fraction`] * 100)}%`}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Water">
        <Facts rows={[
          ["Kind", titleCase(preview.water.kind)],
          ["Level", `${number(preview.water.level_m)} m`],
          ["Lakes", preview.water.bodies?.length ?? 0],
          ["River length", `${number(stats.river_length_m ?? 0)} m`],
          ["Method", terrain.hydrology?.method],
        ]} />
      </Section>
      <Section title="Erosion" note="measured while building">
        <Facts rows={[
          ["Water drops", number(terrain.erosion?.hydraulic_droplets ?? 0)],
          ["Moved by water", `${number(terrain.erosion?.hydraulic_moved_m3 ?? 0)} m³`],
          ["Moved by slides", `${number(terrain.erosion?.thermal_moved_m3 ?? 0)} m³`],
          ["Time", duration(terrain.erosion?.duration_ms ?? 0)],
        ]} />
      </Section>
      <Section title="Shape">
        <Facts rows={[
          ["Preset", titleCase(terrain.preset)],
          ["Seed", terrain.seed],
          ["Grid", `${terrain.resolution} × ${terrain.resolution}`],
          ["Average slope", number(summary.slope_mean ?? 0, 3)],
          ["Engine", terrain.engine],
        ]} />
      </Section>
      <ButtonLink wide href={`/api/projects/${project.id}/terrain/export`}>
        <Download size={14} /> Export the terrain
      </ButtonLink>
    </div>
  );
}
