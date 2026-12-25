import { sculptFigure } from "./figure";
import type { Look } from "./look";

self.onmessage = (event: MessageEvent<{ look: Look; coarse: number }>) => {
  const figure = sculptFigure(event.data.look, event.data.coarse);
  self.postMessage(figure, { transfer: Object.values(figure).map((part) => part.buffer as ArrayBuffer) });
};
