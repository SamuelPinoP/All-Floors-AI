import type { ModelStatus } from "../types";

export interface ButtonState {
  enabled: boolean;
  /** Why the button is disabled, shown as its tooltip and under the buttons. Empty when enabled. */
  reason: string;
}

export interface ModelControls {
  load: ButtonState;
  unload: ButtonState;
}

const ok: ButtonState = { enabled: true, reason: "" };
const off = (reason: string): ButtonState => ({ enabled: false, reason });

/**
 * Whether Load model and Unload can be pressed. A generation may be loading or
 * using the model, so both wait for it: loading twice used to orphan the
 * server (#3), and unloading mid-generation stops the server under it (#13).
 */
export function modelControls(
  model: ModelStatus | null | undefined,
  { generating, modelBusy }: { generating: boolean; modelBusy: boolean },
): ModelControls {
  if (!model) {
    const waiting = off("Checking the local runtime…");
    return { load: waiting, unload: waiting };
  }
  if (modelBusy) {
    const pending = off("Wait for the current load or unload to finish.");
    return { load: pending, unload: pending };
  }
  const running = "Wait for the current generation or rebuild to finish.";

  let load: ButtonState;
  if (!model.configured) load = off("No local model is installed. Run the model setup first.");
  else if (model.state === "ready") load = off("The model is already loaded.");
  else if (model.state === "loading") load = off("The model is loading.");
  else if (generating) load = off(running);
  else load = ok;

  let unload: ButtonState;
  if (model.state !== "ready") unload = off("The model isn't loaded.");
  else if (!model.managed) unload = off("This model server was started outside the app. Stop it there.");
  else if (generating) unload = off(running);
  else unload = ok;

  return { load, unload };
}
