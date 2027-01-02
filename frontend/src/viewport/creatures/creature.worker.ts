import { sculpt } from "./recipe";

self.onmessage = ({ data: { id, key } }: MessageEvent<{ id: number; key: string }>) => {
  try {
    const made = sculpt(key);
    const buffers = made.parts.flatMap(({ levels }) => levels.flatMap((level) => Object.values(level).map(({ buffer }) => buffer)));
    self.postMessage({ id, made }, { transfer: buffers });
  } catch (problem) {
    self.postMessage({ id, problem: String(problem) });
  }
};
