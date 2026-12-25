export interface LocalAi {
  state: "idle" | "downloading" | "pausing" | "paused" | "failed" | "installed";
  message: string;
  done: number;
  total: number | null;
  /** The file being worked on, from 1 to `steps`. 0 before the first. */
  step: number;
  steps: number;
  space_gb: number;
}

const GB = 1024 ** 3;

function size(bytes: number): string {
  return bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** One line that says what is happening and how far it is. */
export function progressText(ai: LocalAi): string {
  if (ai.state === "pausing") return "Pausing. What's downloaded is kept.";
  const part = ai.step ? ` · part ${ai.step} of ${ai.steps}` : "";
  const amount = ai.total ? ` · ${size(ai.done)} of ${size(ai.total)}` : "";
  return `${ai.message}${part}${amount}`;
}

/** Local AI needs an NVIDIA card with 8 GB. Cards report a little less than their name says. */
export function supportsLocalAi(vramMb: number | null | undefined): boolean {
  return (vramMb ?? 0) >= 7600;
}
