import type { Take } from "../types";

/** What is needed of an AudioBuffer here, so that tests need no browser. */
export interface Samples { sampleRate: number; length: number; numberOfChannels: number; getChannelData: (channel: number) => Float32Array }
export interface Cut { start: number; end: number; fadeIn: number; fadeOut: number; loud: number; pitch: number }

export const cutOf = ({ start = 0, end, fade_in = 0, fade_out = 0 }: Take, loud = 1, pitch = 1): Cut => ({ start, end, fadeIn: fade_in, fadeOut: fade_out, loud, pitch });

/** The loudest point in each of some columns, from 0 to 1, to draw a sound with. */
export function peaksOf(sound: Samples, columns: number): number[] {
  const peaks = new Array<number>(columns).fill(0), each = sound.length / columns;
  for (let channel = 0; channel < sound.numberOfChannels; channel++) {
    const data = sound.getChannelData(channel);
    for (let column = 0; column < columns; column++) {
      const from = Math.floor(column * each), to = Math.max(from + 1, Math.floor((column + 1) * each)), step = Math.max(1, Math.floor((to - from) / 400));
      for (let i = from; i < to && i < data.length; i += step) peaks[column] = Math.max(peaks[column], Math.abs(data[i]));
    }
  }
  return peaks.map((peak) => Math.min(1, peak));
}

/** A part of a sound with everything that was changed about it, as numbers of its own. */
export function shaped(sound: Samples, { start, end, fadeIn, fadeOut, loud, pitch }: Cut): Float32Array[] {
  const { sampleRate: rate } = sound, from = Math.max(0, start) * rate, length = Math.max(1, Math.round((Math.min(end * rate, sound.length) - from) / pitch));
  const rise = fadeIn * rate / pitch, fall = fadeOut * rate / pitch;
  return Array.from({ length: sound.numberOfChannels }, (_, channel) => {
    const data = sound.getChannelData(channel), out = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const at = from + i * pitch, left = Math.floor(at), here = data[left] ?? 0, next = data[left + 1] ?? here;
      const fade = Math.min(1, rise ? i / rise : 1, fall ? (length - 1 - i) / fall : 1);
      out[i] = (here + (next - here) * (at - left)) * loud * Math.max(0, fade);
    }
    return out;
  });
}

/** The same part, made to go round: its end runs into its beginning over `seam` seconds, so no click tells where it starts again. */
export function rounded(sound: Samples, cut: Pick<Cut, "start" | "end">, seam: number): Float32Array[] {
  const whole = shaped(sound, { fadeIn: 0, fadeOut: 0, loud: 1, pitch: 1, ...cut }), length = whole[0].length, over = Math.min(Math.floor(seam * sound.sampleRate), Math.floor(length / 3));
  return whole.map((data) => {
    const out = data.slice(0, length - over);
    for (let i = 0; i < over; i++) {
      // Two sounds that have nothing to do with each other stay as loud when their squares add up to one.
      const turn = (i + 0.5) / over * Math.PI / 2;
      out[i] = data[i] * Math.sin(turn) + data[length - over + i] * Math.cos(turn);
    }
    return out;
  });
}

/** A WAV file, which every audio program opens. */
export function wavOf(channels: Float32Array[], rate: number): Uint8Array {
  const count = channels.length, length = channels[0].length, size = length * count * 2, bytes = new Uint8Array(44 + size), view = new DataView(bytes.buffer);
  const word = (at: number, text: string) => { for (let i = 0; i < 4; i++) bytes[at + i] = text.charCodeAt(i); };
  word(0, "RIFF"); view.setUint32(4, 36 + size, true); word(8, "WAVE"); word(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, count, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * count * 2, true); view.setUint16(32, count * 2, true); view.setUint16(34, 16, true);
  word(36, "data"); view.setUint32(40, size, true);
  for (let i = 0; i < length; i++) for (let channel = 0; channel < count; channel++) {
    view.setInt16(44 + (i * count + channel) * 2, Math.round(Math.max(-1, Math.min(1, channels[channel][i])) * 32767), true);
  }
  return bytes;
}
