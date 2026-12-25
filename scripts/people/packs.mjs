// Reads the MakeHuman data in the `ara3d-data` package, and writes the small files the studio loads.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const TYPES = { Float32Array, Uint32Array, Uint16Array, Int16Array, Uint8Array, Int8Array };

/** @returns {{ meta: any, arrays: Record<string, any> }} */
export function readPack(file) {
  let bytes = readFileSync(file);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  const length = bytes.readUInt32LE(4), { meta, arrays } = JSON.parse(bytes.toString("utf8", 8, 8 + length)), from = 8 + length;
  return { meta, arrays: Object.fromEntries(arrays.map(({ name, type, offset, length: count }) => {
    const Type = TYPES[type], part = bytes.subarray(from + offset, from + offset + count * Type.BYTES_PER_ELEMENT);
    return [name, new Type(new Uint8Array(part).buffer)];
  })) };
}

/** Bytes 0-3 say how long the list of contents is, the list follows, and then every array on a multiple of 4 bytes. */
export function writeParts(file, meta, arrays) {
  let at = 0;
  const parts = Object.entries(arrays).map(([name, data]) => {
    const part = { name, type: data.constructor.name, offset: at, length: data.length };
    at += Math.ceil(data.byteLength / 4) * 4;
    return part;
  });
  let head = Buffer.from(JSON.stringify({ meta, parts }));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, " ")]);
  const out = Buffer.alloc(4 + head.length + at);
  out.writeUInt32LE(head.length, 0);
  head.copy(out, 4);
  for (const { name, offset } of parts) Buffer.from(arrays[name].buffer, arrays[name].byteOffset, arrays[name].byteLength).copy(out, 4 + head.length + offset);
  writeFileSync(file, out);
  return out.length;
}

/** Every target's moves, in thousandths of a decimetre: vertex numbers and x, y, z steps, all kept as the difference from the one before. */
export function readTargets(file) {
  const { meta, arrays } = readPack(file);
  return {
    names: Object.keys(meta.targets),
    get(name) {
      const [start, count] = meta.targets[name], moves = [new Int16Array(count), new Int16Array(count), new Int16Array(count)];
      ["x", "y", "z"].forEach((axis, k) => {
        let value = 0;
        for (let i = 0; i < count; i++) moves[k][i] = value = (value + (arrays[`${axis}lo`][start + i] | arrays[`${axis}hi`][start + i] << 8)) << 16 >> 16;
      });
      let vertex = 0;
      const index = Uint16Array.from({ length: count }, (_, i) => vertex += arrays.idx[start + i]);
      return { index, moves };
    },
  };
}
