import type { SystemInfo } from "../../types";
import { duration, number } from "../../lib/format";
import { modelControls } from "../../lib/modelControls";
import { Button, Spinner } from "../../ui/Button";
import { Facts, Notice, Section } from "../../ui/Panel";

interface Props {
  system: SystemInfo | null;
  busy: boolean;
  modelBusy: boolean;
  onLoad: () => void;
  onUnload: () => void;
}

const STATE: Record<string, string> = {
  ready: "Loaded and ready", loading: "Loading", stopped: "Not loaded", error: "Could not load",
};

/** The optional local AI model: load it, unload it, and what it needs. */
export function Model({ system, busy, modelBusy, onLoad, onUnload }: Props) {
  const model = system?.model;
  const controls = modelControls(model, { generating: busy, modelBusy });
  const wait = [controls.load.reason, controls.unload.reason].find((reason) => reason.startsWith("Wait for"));
  if (model && !model.configured) {
    return (
      <div className="details">
        <Notice>
          The local AI model isn't installed. The studio still builds worlds with its built-in planner, without AI.
        </Notice>
        <Section title="Add the model">
          <p className="details__lead">
            It's free, about 7 GB, and runs only on this PC. In the desktop app, open Studio help and choose
            Set up local AI. From the source folder, run:
          </p>
          <pre className="details__code">bash scripts/setup-local-model.sh</pre>
        </Section>
      </div>
    );
  }
  return (
    <div className="details">
      <h2 className="details__title">{model ? STATE[model.state] ?? model.state : "Checking"}</h2>
      <p className="details__lead">{model?.message ?? "Looking for the local model…"}</p>
      <div className="details__actions">
        <Button kind="main" onClick={onLoad} disabled={!controls.load.enabled} title={controls.load.reason || undefined}>
          {modelBusy && <Spinner />}{model?.state === "ready" ? "Loaded" : "Load model"}
        </Button>
        <Button onClick={onUnload} disabled={!controls.unload.enabled} title={controls.unload.reason || undefined}>Unload</Button>
      </div>
      {wait && <p className="details__sub" role="status">{wait}</p>}
      <Section title="About the model" note="runs only on this PC">
        <Facts rows={[
          ["Model", model?.model ?? null],
          ["Size", model?.model_size_gb ? `${model.model_size_gb} GB` : null],
          ["Memory it needs", model?.vram_hint_gb ? `about ${model.vram_hint_gb} GB of VRAM` : null],
          ["Context", `${number(model?.context ?? 8192)} tokens`],
          ["Last load", duration(model?.load_ms)],
          ["License", model?.license ?? null],
          ["Runs with", model?.provider ?? null],
          ["Address", model?.url ?? null],
        ]} />
      </Section>
    </div>
  );
}
