// Sound for the studio in Node: ffmpeg decodes, and what would be heard is written down.
const { spawnSync } = require("child_process");
class Buf {
  constructor({ length, numberOfChannels, sampleRate }) { Object.assign(this, { length, numberOfChannels, sampleRate, duration: length / sampleRate }); this.d = Array.from({ length: numberOfChannels }, => new Float32Array(length)); }
  getChannelData(c) { return this.d[c]; } copyToChannel(s, c) { this.d[c].set(s); }
}
const decode = (bytes, rate) => {
  const inp = Buffer.from(new Uint8Array(bytes)), info = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=channels", "-of", "csv=p=0", "-i", "-"], { input: inp });
  const ch = Math.min(2, parseInt(info.stdout.toString()) || 0); if (!ch) throw new Error("can't decode");
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", "-", "-f", "f32le", "-ar", String(rate), "-ac", String(ch), "-"], { input: inp, maxBuffer: 1 << 30 });
  const f = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length)), b = new Buf({ length: f.length / ch, numberOfChannels: ch, sampleRate: rate });
  for (let i = 0; i < f.length; i++) b.d[i % ch][Math.floor(i / ch)] = f[i]; return b;
};
module.exports = (window) => {
  window.heard = [];
  const node = => ({ connect: (n) => n, disconnect() {}, gain: param(), pan: param(), playbackRate: param(), frequency: param(), Q: param(), threshold: param(), ratio: param(), attack: param(), release: param(), knee: param(), start(...a) { window.heard.push([this.buffer?.duration, ...a]); }, stop() {} });
  const param = => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, exponentialRampToValueAtTime() {} });
  class Ctx { constructor(c, l, r) { this.sampleRate = r || 48000; this.currentTime = 0; this.destination = {}; this.state = "running"; } resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); }
    decodeAudioData(b) { return new Promise((ok, no) => { try { ok(decode(b, this.sampleRate)); } catch (e) { no(e); } }); } createBuffer(numberOfChannels, length, sampleRate) { return new Buf({ length, numberOfChannels, sampleRate }); } }
  for (const k of ["createBufferSource", "createGain", "createStereoPanner", "createBiquadFilter", "createDynamicsCompressor"]) Ctx.prototype[k] = node;
  window.AudioContext = Ctx; window.OfflineAudioContext = Ctx; window.AudioBuffer = Buf; window.Blob = Blob;
  window.navigator.clipboard = { writeText: => Promise.resolve() };
};
