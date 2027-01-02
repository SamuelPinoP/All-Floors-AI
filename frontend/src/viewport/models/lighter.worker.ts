import type { Order } from "./lighterCopies";
import { lighter } from "./simplify";

self.onmessage = ({ data: { id, order } }: MessageEvent<{ id: number; order: Order }>) => {
  const levels = lighter(...order);
  self.postMessage({ id, levels }, { transfer: levels.flatMap(({ corners, into }) => [corners.buffer, into.buffer]) });
};
