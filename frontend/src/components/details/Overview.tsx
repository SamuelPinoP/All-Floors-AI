import type { Project } from "../../types";
import { number, titleCase } from "../../lib/format";
import { Chips, Empty, Facts, Section } from "../../ui/Panel";
import { CopyButton, Tiles } from "./shared";

/** What the prompt was turned into: the plan of the world the engines built. */
export function Overview({ project }: { project: Project | null }) {
  const blueprint = project?.blueprint;
  const preview = project?.preview;
  if (!blueprint) {
    return <Empty title="Nothing here yet">Describe a world and its plan appears here.</Empty>;
  }
  const buildings = preview?.stats.by_category.Buildings ?? 0;
  const water = [blueprint.water.sea && "Sea", blueprint.water.river && "River", blueprint.water.lake && "Lake"]
    .filter((item): item is string => Boolean(item));
  const json = JSON.stringify(blueprint, null, 2);
  return (
    <div className="details">
      <h2 className="details__title">{blueprint.name}</h2>
      <p className="details__lead">{blueprint.summary}</p>
      <Tiles items={[
        [`${number(blueprint.terrain.size_m)} m`, "on each side"],
        [`${number(blueprint.terrain.relief_m)} m`, "from lowest to highest"],
        // Fewer than planned means there was no room. More means someone added some.
        [buildings < blueprint.buildings.count ? `${buildings} of ${blueprint.buildings.count}` : number(buildings), "buildings placed"],
        [number(preview?.stats.object_count ?? 0), "objects in the world"],
      ]} />
      <Section title="Land and water">
        <Facts rows={[
          ["Shape", titleCase(blueprint.terrain.preset)],
          ["Water", `${water.join(", ") || "None"} · ${Math.round(blueprint.terrain.water_coverage * 100)}%`],
          ["Roughness", blueprint.terrain.roughness.toFixed(2)],
          ["Plants", `${number(blueprint.vegetation.count)} ${blueprint.vegetation.species}`],
        ]} />
      </Section>
      <Section title="Streets and buildings">
        <Facts rows={[
          ["Roads", `${titleCase(blueprint.roads.network)}, ${blueprint.roads.main_roads} main, ${number(blueprint.roads.width_m)} m wide`],
          ["Style", titleCase(blueprint.buildings.style)],
          ["Heights", `${number(blueprint.buildings.min_height_m)} to ${number(blueprint.buildings.max_height_m)} m`],
          ["District", titleCase(blueprint.buildings.district)],
        ]} />
        {blueprint.props.length > 0 && (
          <Chips items={blueprint.props.map((prop) => `${titleCase(prop.kind)} × ${prop.count}`)} />
        )}
      </Section>
      <Section title="Light and color">
        <Facts rows={[
          ["Time", titleCase(blueprint.lighting.time_of_day)],
          ["Weather", titleCase(blueprint.lighting.weather)],
          ["Fog", blueprint.lighting.fog.toFixed(2)],
          ["Neon", blueprint.lighting.neon ? "Yes" : "No"],
        ]} />
        {blueprint.art_direction && (
          <div className="details__swatches">
            {[blueprint.art_direction.accent_color, blueprint.art_direction.secondary_color].map((color) => (
              <span className="details__swatch" key={color}>
                <span className="details__dot" style={{ background: color }} />{color}
              </span>
            ))}
          </div>
        )}
      </Section>
      {blueprint.key_landmarks.length > 0 && (
        <Section title="Landmarks you asked for">
          <ul className="details__list">{blueprint.key_landmarks.map((item) => <li key={item}>{item}</li>)}</ul>
        </Section>
      )}
      {blueprint.assumptions.length > 0 && (
        <Section title="What the studio assumed">
          <ul className="details__list">{blueprint.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
        </Section>
      )}
      <Section title="Blueprint file" action={<CopyButton text={json} label="Copy JSON" />}>
        <details>
          <summary className="details__summary">Show the JSON</summary>
          <pre className="details__code">{json}</pre>
        </details>
      </Section>
    </div>
  );
}
