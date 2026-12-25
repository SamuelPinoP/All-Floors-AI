import type { ArrivalPart } from "../viewport/arrival";
import "./ArrivalSteps.css";

/** The parts of a new world, lit up as each one appears. */
export function ArrivalSteps({ parts, now }: { parts: ArrivalPart[]; now: ArrivalPart }) {
  const at = parts.indexOf(now);
  return (
    <ol className="arrival" aria-label="Your world is appearing">
      {parts.map((part, index) => (
        <li key={part} className="arrival__part" data-state={index < at ? "done" : index === at ? "now" : "next"}
          aria-current={index === at ? "step" : undefined}>{part}</li>
      ))}
    </ol>
  );
}
