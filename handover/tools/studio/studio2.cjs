// Drives the real studio in jsdom against a local backend, draws the 3D view with
// software WebGL, and pictures the page with WeasyPrint. Not a browser.
// node studio.cjs <repo> <flow.cjs> <outDir> [WxH]
const { JSDOM, VirtualConsole } = require("jsdom");
const createGL = require("gl"); const { createCanvas, ImageData: NImageData, Image: NImage } = require("@napi-rs/canvas"); const { PNG } = require("pngjs");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const T0 = Date.now(); const pics = new Set(); const [repo, flow, out, dim = "1440x900"] = process.argv.slice(2);
const [W, H] = dim.split("x").map(Number); const BASE = process.env.BASE || "http://127.0.0.1:8790";
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync("/tmp/studio-");
execFileSync("node_modules/.bin/esbuild", ["src/main.tsx", "--bundle", "--platform=browser", "--format=iife", "--jsx=automatic", "--define:process.env.NODE_ENV=\"development\"", `--define:import.meta.env={}`, "--loader:.svg=dataurl", "--loader:.png=dataurl", "--loader:.jpg=dataurl", "--loader:.webp=dataurl", `--outfile=${tmp}/app.js`, "--log-level=error"], { cwd: path.join(repo, "frontend"), stdio: "inherit" });
const js = fs.readFileSync(`${tmp}/app.js`, "utf8"), css = fs.existsSync(`${tmp}/app.css`) ? fs.readFileSync(`${tmp}/app.css`, "utf8") : "";
const html = fs.readFileSync(path.join(repo, "frontend/index.html"), "utf8").replace(/<script type="module".*?<\/script>/, "");
const vc = new VirtualConsole(); const problems = [];
vc.on("jsdomError", (e) => { problems.push(String(e.message).slice(0, 300)); }); vc.on("error", (...a) => problems.push(a.map(String).join(" ").slice(0, 400)));
const dom = new JSDOM(html, { url: BASE + "/", runScripts: "outside-only", pretendToBeVisual: false, virtualConsole: vc });
const { window } = dom; const doc = window.document;
window.fetch = (u, o) => { const url = String(u); if (/^https?:/.test(url) && !url.startsWith(BASE)) return Promise.reject(new Error("offline")); return fetch(new URL(url, BASE), o && { ...o, signal: undefined }); };
window.TextDecoder = TextDecoder; window.TextEncoder = TextEncoder; window.AbortController = window.AbortController; window.structuredClone = (v) => JSON.parse(JSON.stringify(v));
window.ImageData = NImageData; window.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
window.matchMedia = (q) => { const m = /max-width:\s*(\d+)px/.exec(q); const n = /min-width:\s*(\d+)px/.exec(q); return { matches: m ? W <= +m[1] : n ? W >= +n[1] : false, media: q, addEventListener() {}, removeEventListener() {} }; };
Object.defineProperty(window, "innerWidth", { value: W }); Object.defineProperty(window, "innerHeight", { value: H });
window.HTMLElement.prototype.scrollIntoView = function {}; window.Element.prototype.setPointerCapture = function {}; window.Element.prototype.releasePointerCapture = function {}; window.Element.prototype.hasPointerCapture = => false;
window.HTMLDialogElement.prototype.showModal = function { this.setAttribute("open", ""); }; window.HTMLDialogElement.prototype.show = function { this.setAttribute("open", ""); }; window.HTMLDialogElement.prototype.close = function { this.removeAttribute("open"); };
window.PointerEvent ??= class extends window.MouseEvent { constructor(t, o) { super(t, o); this.pointerId = o?.pointerId ?? 1; this.pointerType = o?.pointerType ?? "mouse"; } };
window.localStorage.setItem("p2w-quality", process.env.Q || "low");
for (const [k, v] of Object.entries(JSON.parse(process.env.LS || "{}"))) window.localStorage.setItem(k, v);
Object.defineProperty(window.HTMLCanvasElement.prototype, "naturalWidth", { get() { return this.width; } });
const size = (el) => el.classList?.contains("viewport-host") || el.closest?.(".viewport-host") ? [api.vw, api.vh] : [300, 300];
for (const [p, i] of [["clientWidth", 0], ["clientHeight", 1], ["offsetWidth", 0], ["offsetHeight", 1]]) Object.defineProperty(window.HTMLElement.prototype, p, { get() { return size(this)[i]; }, configurable: true });
const rect = window.Element.prototype.getBoundingClientRect; window.Element.prototype.getBoundingClientRect = function { const [w, h] = size(this); return { left: 0, top: 0, x: 0, y: 0, width: w, height: h, right: w, bottom: h }; }; void rect;
let glctx = null;
{ const proto = window.HTMLImageElement.prototype, was = Object.getOwnPropertyDescriptor(proto, "src"); Object.defineProperty(proto, "src", { configurable: true, get: was.get, set(v) { was.set.call(this, v); if (String(v).startsWith("data:image/png")) { const im = new NImage(); im.onload = => { const c = createCanvas(im.width, im.height); c.getContext("2d").drawImage(im, 0, 0); this._2d = c; Object.defineProperty(this, "complete", { value: true, configurable: true }); Object.defineProperty(this, "width", { value: c.width, configurable: true }); Object.defineProperty(this, "height", { value: c.height, configurable: true }); this.dispatchEvent(new window.Event("load")); }; im.src = Buffer.from(v.split(",")[1], "base64"); } } }); }
const px = (s) => { const c = s._2d ?? s; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height); return [c.width, c.height, new Uint8Array(d.data.buffer)]; };
window.HTMLCanvasElement.prototype.getContext = function (t, a) {
  if (!String(t).startsWith("webgl")) { this._2d ??= createCanvas(this.width, this.height); if (this._2d.width !== this.width || this._2d.height !== this.height) { this._2d.width = this.width; this._2d.height = this.height; } const ctx = this._2d.getContext(t); if (!ctx._w) { ctx._w = 1; const di = ctx.drawImage.bind(ctx); ctx.drawImage = (s, ...r) => { if (s._gl) { const [w, h] = [s.width, s.height]; const c = createCanvas(w, h); const p = PNG.sync.read(grab(s._gl, w, h)); c.getContext("2d").putImageData(new NImageData(new Uint8ClampedArray(p.data), w, h), 0, 0); if (r.length === 8) { const k = 1; r = [r[0] * k, r[1] * k, r[2] * k, r[3] * k, ...r.slice(4)]; } return di(c, ...r); } if (s._2d) di(s._2d, ...r); }; } return ctx; }
  if (t !== "webgl2") return null;
  if (this._gl) return this._gl;
  const g = createGL(this._w ?? api.vw, this._h ?? api.vh, { ...a, preserveDrawingBuffer: true }, { contextType: "webgl2", backend: "swiftshader" });
  if (!g) return null;
  const ti = g.texImage2D.bind(g), ts = g.texSubImage2D.bind(g); const isPic = (s) => s && typeof s === "object" && !ArrayBuffer.isView(s);
  g.texImage2D = (...r) => { const s = r[r.length - 1]; if (r.length === 6 && isPic(s)) { const [w, h, d] = px(s); return ti(r[0], r[1], r[2], w, h, 0, r[3], r[4], d); } return ti(...r); };
  g.texSubImage2D = (...r) => { const s = r[r.length - 1]; if (r.length === 7 && isPic(s)) { const [w, h, d] = px(s); return ts(r[0], r[1], r[2], r[3], w, h, r[4], r[5], d); } return ts(...r); };
  g.canvas = this; this._gl = g; if (this.closest?.(".viewport-host") || !glctx) glctx = g; g._size = [api.vw, api.vh]; return g;
};
const grab = (g, w, h) => { g.bindFramebuffer(g.FRAMEBUFFER, null); const b = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, b); const p = new PNG({ width: w, height: h }); for (let y = 0; y < h; y++) for (let x = 0; x < w * 4; x++) p.data[y * w * 4 + x] = x % 4 === 3 ? 255 : b[(h - 1 - y) * w * 4 + x]; return PNG.sync.write(p); };
window.HTMLCanvasElement.prototype.toDataURL = function (type) { if (this._gl) return "data:image/png;base64," + grab(this._gl, this.width, this.height).toString("base64"); this.getContext("2d"); return this._2d.toDataURL(type && type.includes("jpeg") ? "image/jpeg" : "image/png"); };
window.HTMLCanvasElement.prototype.toBlob = function (cb, type) { const u = this.toDataURL(type); cb(new Blob([Buffer.from(u.split(",")[1], "base64")], { type: "image/png" })); };
let rafs = [], clock = 1000; window.requestAnimationFrame = (f) => { rafs.push(f); return rafs.length; }; window.cancelAnimationFrame = => {}; const perf = window.performance; perf.now = => clock;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const visibleText = (e) => (e.textContent || "").replace(/\s+/g, " ").trim();
const nameOf = (e) => (e.getAttribute("aria-label") || (e.labels?.[0] && visibleText(e.labels[0])) || visibleText(e) || e.getAttribute("title") || "").trim();
const setValue = (e, v) => { const p = e.tagName === "TEXTAREA" ? window.HTMLTextAreaElement : e.tagName === "SELECT" ? window.HTMLSelectElement : window.HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, "value").set.call(e, v); e.dispatchEvent(new window.Event("input", { bubbles: true })); e.dispatchEvent(new window.Event("change", { bubbles: true })); };
const api = {
  vw: process.env.HQ ? W : W >> 1, vh: process.env.HQ ? H : H >> 1, window, doc, problems, sleep, BASE, W, H,
  frames: async (n = 1, dt = 33) => { for (let i = 0; i < n; i++) { clock += dt; const q = rafs; rafs = []; q.forEach((f) => f(clock)); await sleep(0); } },
  all: (s) => [...doc.querySelectorAll(s)], $: (s) => doc.querySelector(s),
  by: (name, sel = "button, a, [role], input, select, textarea, summary") => { const list = [...doc.querySelectorAll(sel)]; const ok = (e) => name instanceof RegExp ? name.test(nameOf(e)) : nameOf(e) === name; const f = list.find(ok); if (!f) throw new Error(`no control named ${name}; have: ${list.map(nameOf).slice(0, 80).join(" | ")}`); return f; },
  click: async (t, sel) => { const e = typeof t === "string" || t instanceof RegExp ? api.by(t, sel) : t; if (e.disabled) throw new Error(`disabled: ${nameOf(e)}`); for (const k of ["pointerdown", "mousedown", "pointerup", "mouseup"]) e.dispatchEvent(new (k.startsWith("p") ? window.PointerEvent : window.MouseEvent)(k, { bubbles: true, cancelable: true, button: 0 })); e.focus?.(); e.click(); await sleep(60); await api.frames(1); },
  fill: async (t, v) => { setValue(typeof t === "string" || t instanceof RegExp ? api.by(t, "input,textarea,select") : t, v); await sleep(30); },
  key: async (key, o = {}, el) => { (el || doc.activeElement || doc.body).dispatchEvent(new window.KeyboardEvent("keydown", { key, code: o.code || (/^[a-z]$/i.test(key) ? "Key" + key.toUpperCase() : key), bubbles: true, cancelable: true, ...o })); await sleep(60); await api.frames(1); },
  until: async (f, ms = 60000, what = "") => { const t = Date.now(); while (Date.now() - t < ms) { let v; try { v = typeof f === "string" ? doc.querySelector(f) : f instanceof RegExp ? f.test(doc.body.textContent) : f(); } catch { v = false; } if (v) return v; await sleep(80); await api.frames(1); } throw new Error("timed out: " + (what || f)); },
  shot: async (name) => {
    await api.frames(1);
    const live = doc.documentElement; const map = [];
    live.querySelectorAll("canvas").forEach((c, i) => { c.setAttribute("data-c", i); try { map[i] = c.toDataURL(); } catch (e) { map[i] = ""; } });
    live.querySelectorAll("input,textarea,select").forEach((e, i) => { if (e.type === "checkbox" || e.type === "radio") { e.checked ? e.setAttribute("data-on", "") : e.removeAttribute("data-on"); } else if (e.tagName === "SELECT") { e.setAttribute("data-v", e.selectedOptions[0]?.textContent || ""); } else e.setAttribute("data-v", e.value); });
    const clone = live.cloneNode(true);
    clone.querySelectorAll("canvas").forEach((c) => { const im = doc.createElement("img"); im.src = map[+c.getAttribute("data-c")]; for (const a of c.attributes) if (!["width", "height", "src"].includes(a.name)) im.setAttribute(a.name, a.value); im.classList.add("was-canvas"); if (!c.closest(".viewport-host")) { im.setAttribute("width", c.width); im.setAttribute("height", c.height); } c.replaceWith(im); });
    clone.querySelectorAll("input,textarea,select").forEach((e) => { const s = doc.createElement(e.tagName.toLowerCase() === "input" ? "x-input" : e.tagName === "SELECT" ? "x-select" : "x-textarea"); for (const a of e.attributes) s.setAttribute(a.name, a.value); if (e.type === "range") { const f = (e.value - (e.min || 0)) / ((e.max || 100) - (e.min || 0)); s.style.setProperty("--f", (Math.max(0, Math.min(1, f)) * 100).toFixed(1) + "%"); } else if (e.type === "color") s.setAttribute("style", `--c:${e.getAttribute("data-v")}`); else if (!["checkbox", "radio", "file"].includes(e.type)) { const v = e.getAttribute("data-v"); s.textContent = v || e.getAttribute("placeholder") || ""; if (!v) s.setAttribute("data-ph", ""); } e.replaceWith(s); });
    clone.querySelectorAll("button").forEach((e) => { const s = doc.createElement("x-button"); for (const a of e.attributes) s.setAttribute(a.name, a.value); s.innerHTML = e.innerHTML; e.replaceWith(s); });
    clone.querySelectorAll("script,link[rel=icon],meta").forEach((e) => e.remove());
    clone.querySelectorAll("img").forEach((im) => { if (!im.closest(".viewport-host")) { const w = doc.createElement("x-w"); im.replaceWith(w); w.append(im); }  const s = im.getAttribute("src") || ""; if (s.startsWith("/")) im.setAttribute("src", BASE + s); });
    const sheet = css.replace(/(^|[\s,>+~(}])(input|select|textarea|button)(?=[\s,.:#[>+~){]|$)/gm, "$1x-$2").replace(/::placeholder/g, "[data-ph]");
    const page = path.join(out, name + ".html");
    fs.writeFileSync(page, `<!doctype html><html lang=en><meta charset=utf-8>${clone.querySelector("head").outerHTML}<style>${sheet}</style><style>${fs.readFileSync(__dirname + "/shim.css", "utf8").replaceAll("$W", W).replaceAll("$H", api.tall || H)}</style>${clone.querySelector("body").outerHTML}</html>`);
    while (pics.size >= 3) await Promise.race(pics);
    const job = new Promise((done) => { const c = require("child_process").spawn(__dirname + "/wp/bin/python", [__dirname + "/pic.py", page, path.join(out, name + ".png")], { stdio: "ignore" }); c.on("exit", (code) => { if (code) console.log("picture failed", name); pics.delete(job); done(); }); });
    pics.add(job);
    console.log("shot", name, ((Date.now() - T0) / 1000).toFixed(1) + "s");
  },
};
{ // Textured models: their pictures are decoded by the canvas package, and files are read with Node's own classes.
  const { loadImage } = require("@napi-rs/canvas");
  for (const k of ["ArrayBuffer", "DataView", "Uint8Array", "Uint16Array", "Uint32Array", "Int8Array", "Int16Array", "Int32Array", "Float32Array", "Float64Array", "Uint8ClampedArray"]) window[k] = globalThis[k];
  window.Blob = Blob; window.File = File; window.Response = Response; window.Request = Request; window.Headers = Headers; window.URL.createObjectURL = (b) => URL.createObjectURL(b); window.URL.revokeObjectURL = => {};
  const was = window.fetch; window.fetch = (u, o) => { const url = String(u?.url ?? u); return url.startsWith("blob:") ? fetch(url) : was(url, o); };
  window.createImageBitmap = async (b) => { const i = await loadImage(Buffer.from(await b.arrayBuffer())); const c = createCanvas(i.width, i.height); c.getContext("2d").drawImage(i, 0, 0); c.close = => {}; c.isBitmap = true; return c; };
  window.ImageBitmap = class { static [Symbol.hasInstance](o) { return !!o?.isBitmap; } };
  window.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onload?.({ target: this }); this.onloadend?.(); }); } readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,` + Buffer.from(r).toString("base64"); this.onload?.({ target: this }); this.onloadend?.(); }); } };
}
window.eval(js);
(async => { try { await require(path.resolve(flow))(api); } catch (e) { console.log("FLOW FAILED", e.stack.split("\n").slice(0, 6).join("\n")); process.exitCode = 1; } await Promise.all(pics); const p = [...new Set(problems)]; if (p.length) console.log("PROBLEMS\n" + p.slice(0, 12).join("\n---\n")); process.exit(); })();
