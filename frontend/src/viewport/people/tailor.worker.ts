import type { Look } from "../character/look";
import { Workshop } from "./workshop";

const workshop = new Workshop();

self.onmessage = (event: MessageEvent<{ id: number; look: Look; coarse: number }>) => {
  const { id, look, coarse } = event.data, made = workshop.make(look, coarse);
  const buffers = [made.color, ...(made.body ? Object.values(made.body) : [])].map((part) => part.buffer as ArrayBuffer);
  self.postMessage({ id, ...made }, { transfer: buffers });
};
