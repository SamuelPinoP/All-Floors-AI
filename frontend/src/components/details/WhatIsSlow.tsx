import { useState } from "react";
import { number } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Notice, Section } from "../../ui/Panel";
import { PART_NAMES, verdictOf, type Costs } from "../../viewport/costs";
import "./WhatIsSlow.css";

const ms = (value: number) => value < 0.1 ? "under 0.1 ms" : `${value} ms`;

/** What each part of the picture costs from where you're looking, the heaviest objects, and what to do about them. */
export function WhatIsSlow({ ready, onFind, onSelect }: { ready: boolean; onFind: () => Promise<Costs | null>; onSelect: (ids: string[]) => void }) {
  const [finding, setFinding] = useState(false);
  const [costs, setCosts] = useState<Costs | null>(null);
  const most = Math.max(...(costs?.parts ?? []).map((part) => part.ms), 0.1);

  async function find() {
    setFinding(true);
    setCosts(null);
    setCosts(await onFind());
    setFinding(false);
  }

  return (
    <Section title="What makes it slow">
      {!costs && <p className="details__hint">Draws the world from where you&rsquo;re looking, with and without each part, and says what takes the time. Look at a slow spot first.</p>}
      {costs && <div data-costs={JSON.stringify(costs)}>
        <Notice role="status">{verdictOf(costs)}</Notice>
        <ul className="costs" aria-label="Parts of the picture">
          {costs.parts.map((part) => (
            <li key={part.name}>
              <div className="details__bar">
                <span>{PART_NAMES[part.name]}</span>
                <span className="details__track"><span className="details__fill" style={{ width: `${part.ms / most * 100}%` }} /></span>
                <span className="details__bar-value">{ms(part.ms)}</span>
              </div>
              <p className="details__sub">{part.tip}</p>
            </li>
          ))}
        </ul>
        {costs.things.length > 0 && <>
          <h4 className="costs__title">The heaviest things</h4>
          <ol className="costs" aria-label="The heaviest things">
            {costs.things.map((thing) => (
              <li key={`${thing.part}-${thing.label}`}>
                <button type="button" className="costs__thing" onClick={() => onSelect(thing.ids)}>
                  <span>{thing.label}{thing.ids.length > 1 && ` × ${number(thing.ids.length)}`}</span>
                  <span className="details__time">about {ms(thing.ms)}, {number(Math.round(thing.triangles))} triangles</span>
                </button>
                <p className="details__sub">{thing.tip}</p>
              </li>
            ))}
          </ol>
          <p className="details__hint">Press one to select it in the world. An object&rsquo;s time is its share of its part, by the triangles it has.</p>
        </>}
      </div>}
      <div className="details__actions">
        <Button onClick={find} disabled={finding || !ready}>{finding ? "Trying each part…" : costs ? "Look again" : "Find what's slow"}</Button>
      </div>
    </Section>
  );
}
