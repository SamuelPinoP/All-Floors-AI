import { make, type Order } from "./make";
import { Library, readFrom } from "./library";

let library = new Library();

self.onmessage = async (event: MessageEvent<(Order & { id: number }) | { files: Record<string, ArrayBuffer> }>) => {
  if ("files" in event.data) {
    library = new Library(readFrom(event.data.files));
    return;
  }
  const { id, ...order } = event.data;
  try {
    const built = await make(library, order);
    const buffers = built.portions.flatMap((portion) => [portion.position, portion.normals, portion.uv, portion.color, portion.skinIndex, portion.skinWeight, portion.index].map((part) => part.buffer as ArrayBuffer));
    self.postMessage({ id, built }, { transfer: buffers });
  } catch (error) {
    self.postMessage({ id, problem: String(error) });
  }
};
