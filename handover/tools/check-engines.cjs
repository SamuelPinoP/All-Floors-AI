// node check.cjs <folder with .glb> : opens every model in three other programs and compares what each saw.
const fs = require("fs"), path = require("path");
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter((name) => name.endsWith(".glb")).sort();
const round = (value) => Math.round(value * 1000) / 1000;
const problems = [];
const seen = {};
const note = (file, tool, what) => { (seen[file] ??= {})[tool] = what; };

async function transform() {
  const { NodeIO, getBounds } = require("@gltf-transform/core"), { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (const file of files) {
    const doc = await io.read(path.join(dir, file)), root = doc.getRoot(), scene = root.getDefaultScene() ?? root.listScenes()[0];
    const box = getBounds(scene); let triangles = 0; const meshes = [];
    scene.traverse((node) => { const mesh = node.getMesh(); if (!mesh) return; meshes.push(node.getName());
      for (const p of mesh.listPrimitives()) triangles += (p.getIndices() ?? p.getAttribute("POSITION")).getCount() / 3; });
    note(file, "reference", { triangles, meshes: meshes.length, names: meshes, size: box.max.map((v, i) => round(v - box.min[i])), materials: root.listMaterials().length, textures: root.listTextures().length });
  }
}

async function babylon() {
  // Babylon reads files as a browser does; here they come from the disk.
  globalThis.XMLHttpRequest = class { constructor() { this.l = {}; this.readyState = 0; this.status = 0; this.responseType = ""; }
    open(method, url) { this.url = decodeURIComponent(url.replace(/^file:\/\//, "").replace(/\?.*$/, "")); this.readyState = 1; }
    setRequestHeader() {} getResponseHeader() { return null; } abort() {} addEventListener(n, f) { (this.l[n] ??= []).push(f); } removeEventListener(n, f) { this.l[n] = (this.l[n] ?? []).filter((x) => x !== f); }
    fire(n) { const e = { target: this }; this[`on${n}`]?.(e); (this.l[n] ?? []).slice().forEach((f) => f(e)); }
    send() { setImmediate(() => { this.readyState = 4; this.responseURL = this.url; try { const b = fs.readFileSync(this.url); this.status = 200; this.response = this.responseType === "arraybuffer" ? b.buffer.slice(b.byteOffset, b.byteOffset + b.length) : b.toString(); this.responseText = this.response; } catch { this.status = 404; this.statusText = `no ${this.url}`; } this.fire("readystatechange"); this.fire("load"); this.fire("loadend"); }); } }; const B = require("babylonjs"); globalThis.BABYLON = B; require("babylonjs-loaders");
  const said = []; B.Logger.LogLevels = B.Logger.ErrorLogLevel | B.Logger.WarningLogLevel;
  for (const kind of ["Warn", "Error"]) { const old = B.Logger[kind]; B.Logger[kind] = (m) => said.push(`${kind}: ${m}`); }
  for (const file of files) {
    const engine = new B.NullEngine(), scene = new B.Scene(engine); said.length = 0;
    try {
      B.SceneLoader.OnPluginActivatedObservable.addOnce((loader) => {
        loader.validate = false; loader.useLODScreenCoverage = true;
      });
      const result = await B.SceneLoader.ImportMeshAsync("", `file://${path.resolve(dir)}/`, file, scene, undefined, ".glb");
      const meshes = result.meshes.filter((m) => m.getTotalVertices() > 0); let triangles = 0, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
      for (const m of meshes) { m.computeWorldMatrix(true); triangles += (m.getTotalIndices() || m.getTotalVertices()) / 3; const b = m.getBoundingInfo().boundingBox;
        b.minimumWorld.asArray().forEach((v, i) => { min[i] = Math.min(min[i], v); }); b.maximumWorld.asArray().forEach((v, i) => { max[i] = Math.max(max[i], v); }); }
      note(file, "babylon", { triangles, size: max.map((v, i) => round(v - min[i])), materials: scene.materials.length, textures: scene.textures.length, names: meshes.map((m) => m.name), said: [...new Set(said)] });
    } catch (error) { note(file, "babylon", { error: String(error.message ?? error).slice(0, 300) }); }
    scene.dispose(); engine.dispose();
  }
}

async function assimp() {
  const ajs = await require("assimpjs")();
  for (const file of files) {
    const list = new ajs.FileList(); list.AddFile(file, new Uint8Array(fs.readFileSync(path.join(dir, file))));
    const textures = path.join(dir, "Textures"); if (fs.existsSync(textures)) for (const t of fs.readdirSync(textures)) list.AddFile(`Textures/${t}`, new Uint8Array(fs.readFileSync(path.join(textures, t))));
    const out = ajs.ConvertFileList(list, "assjson");
    if (!out.IsSuccess() || !out.FileCount()) { note(file, "assimp", { error: out.GetErrorCode() }); continue; }
    const scene = JSON.parse(new TextDecoder().decode(out.GetFile(0).GetContent())); let triangles = 0, used = 0;
    const walk = (node) => { for (const i of node.meshes ?? []) { used += 1; triangles += scene.meshes[i].faces.length; } (node.children ?? []).forEach(walk); }; walk(scene.rootnode);
    note(file, "assimp", { triangles, meshes: used, materials: scene.materials.length, textures: new Set(scene.materials.flatMap((m) => m.properties.filter((p) => p.key === "$tex.file").map((p) => p.value))).size });
  }
}

async function playcanvas() {
  const canvas = { width: 64, height: 64, clientWidth: 64, clientHeight: 64, style: {}, id: "c", getBoundingClientRect: => ({ left: 0, top: 0, width: 64, height: 64 }), addEventListener() {}, removeEventListener() {} };
  const nothing = { addEventListener() {}, removeEventListener() {} };
  globalThis.window ??= Object.assign(globalThis, nothing); globalThis.document ??= { ...nothing, createElement: => canvas, visibilityState: "visible", hidden: false };
  globalThis.self ??= globalThis; globalThis.requestAnimationFrame ??= => 0;
  const pc = await import("playcanvas"); const device = new pc.NullGraphicsDevice(canvas), options = new pc.AppOptions();
  Object.assign(options, { graphicsDevice: device, componentSystems: [pc.RenderComponentSystem], resourceHandlers: [pc.ContainerHandler, pc.TextureHandler, pc.RenderHandler, pc.MaterialHandler] });
  const app = new pc.AppBase(canvas); app.init(options);
  for (const file of files) {
    try {
      const bytes = fs.readFileSync(path.join(dir, file));
      const asset = new pc.Asset(file, "container", { url: file, contents: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) }, undefined, { image: { processAsync: (image, done) => { const t = new pc.Asset("t", "texture"); t.resource = new pc.Texture(device, { width: 4, height: 4 }); t.loaded = true; done(null, t); } } });
      app.assets.add(asset);
      await new Promise((ok, no) => { asset.ready(ok); asset.on("error", no); app.assets.load(asset); });
      const entity = asset.resource.instantiateRenderEntity(); app.root.addChild(entity); app.root.syncHierarchy();
      let triangles = 0; const names = [], box = new pc.BoundingBox(); let first = true;
      for (const part of entity.findComponents("render")) { names.push(part.entity.name); for (const mi of part.meshInstances) { triangles += mi.mesh.primitive[0].count / 3; if (first) { box.copy(mi.aabb); first = false; } else box.add(mi.aabb); } }
      const size = box.halfExtents; note(file, "playcanvas", { triangles, meshes: names.length, size: [size.x, size.y, size.z].map((v) => round(v * 2)), materials: asset.resource.materials.length, names });
      entity.destroy(); asset.unload();
    } catch (error) { note(file, "playcanvas", { error: String(error?.stack ?? error).slice(0, 400) }); }
  }
}

(async => {
  await transform(); await playcanvas().catch((e) => console.log("playcanvas", e.stack.slice(0, 500))); await babylon().catch((e) => console.log("babylon", e.message)); await assimp().catch((e) => console.log("assimp", e.message));
  for (const file of files) {
    const { reference: r, babylon: b, assimp: a, playcanvas: p } = seen[file];
    const bad = [];
    for (const [name, tool] of [["Babylon.js", b], ["Assimp", a], ["PlayCanvas", p]]) {
      if (!tool || tool.error) { bad.push(`${name}: ${tool?.error}`); continue; }
      if (tool.triangles !== r.triangles) bad.push(`${name}: ${tool.triangles} triangles, not ${r.triangles}`);
      if (tool.size && tool.size.some((v, i) => Math.abs(v - r.size[i]) > 0.02)) bad.push(`${name}: size ${tool.size}, not ${r.size}`);
      if (tool.said?.length) bad.push(`${name}: ${tool.said.join(" / ").slice(0, 300)}`);
    }
    if (bad.length) problems.push([file, bad]);
  }
  fs.writeFileSync("seen.json", JSON.stringify(seen, null, 1));
  console.log(files.length, "models,", problems.length, "with problems"); for (const [f, bad] of problems.slice(0, 6)) console.log(f, bad);
  const first = files.find((f) => f.includes("Vehicle")) ?? files[0]; console.log(first, JSON.stringify(seen[first]).slice(0, 900));
  process.exit(0);
})();
