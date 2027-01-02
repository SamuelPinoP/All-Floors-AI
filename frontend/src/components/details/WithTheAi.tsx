import { useState } from "react";
import { comparisonSays, STEP_WORDS, type AiComparison, type CompareStep } from "../../lib/aiCompare";
import { number } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Facts, Notice, Section } from "../../ui/Panel";
import { CopyButton } from "./shared";

const both = ({ loaded, off, loading }: AiComparison): Array<[string, string]> => {
  const beside = (of: (result: AiComparison["loaded"]) => string) => `${of(loaded)} with it, ${of(off)} without`;
  return [
    ["Average", beside(({ fps }) => `${number(fps)} fps`)],
    ["Slowest moments", beside(({ slowest }) => `${number(slowest)} fps`)],
    ["Longest stop", beside(({ longest }) => `${number(longest)} ms`)],
    ["Loading the AI", `${number(loading)} seconds`],
  ];
};

/** Whether this world is faster while the local AI isn't on the graphics card. */
export function WithTheAi({ ready, onCompare }: { ready: boolean; onCompare: (step: (step: CompareStep) => void) => Promise<AiComparison | null> }) {
  const [step, setStep] = useState<CompareStep | null>(null);
  const [found, setFound] = useState<AiComparison | null>(null);

  async function compare() {
    setFound(null);
    setFound(await onCompare(setStep));
    setStep(null);
  }

  return (
    <Section title="With and without the local AI">
      {!found && <p className="details__hint">Flies through this world twice, once with the AI on the graphics card and once without. That takes about two minutes.</p>}
      {found && <>
        <Notice role="status">{comparisonSays(found)}</Notice>
        <Facts rows={both(found)} />
      </>}
      <div className="details__actions">
        <Button onClick={() => void compare()} disabled={!ready || step !== null}>{step ? STEP_WORDS[step] : "Compare"}</Button>
        {found && step === null && <CopyButton label="Copy the result" text={both(found).map(([name, value]) => `${name}: ${value}`).join("\n")} />}
      </div>
    </Section>
  );
}
