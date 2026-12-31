import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { canvasOf } from "./picture";
import { isBuilt } from "./wings";

const WIDE = 320, TALL = 240;
/** From a little above and to the side, as in a catalogue. */
const FROM = new THREE.Vector3(0.82, 0.42, 1).normalize();

/** Buildings reach into the ground, so that they fit on a slope. Only what is above it shows. */
const ABOVE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.001);
const NOTHING = new THREE.Scene();
/** What windows and car paint mirror, made once for each renderer. */
const rooms = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
function room(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (!rooms.has(renderer)) {
    const maker = new THREE.PMREMGenerator(renderer);
    rooms.set(renderer, maker.fromScene(new RoomEnvironment(), 0.04).texture);
    maker.dispose();
  }
  return rooms.get(renderer)!;
}

/** Some of a thing's corners above the ground, enough to know how wide and high it looks. */
function outline(thing: THREE.Object3D): THREE.Vector3[] {
  const corners: THREE.Vector3[] = [];
  thing.updateMatrixWorld(true);
  thing.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    // Somebody with a skeleton is measured in the pose they stand in, not the one they were modelled in.
    if (part instanceof THREE.SkinnedMesh) part.skeleton.update();
    const position = part.geometry.getAttribute("position"), step = Math.max(1, Math.floor(position.count / 3000));
    for (let i = 0; i < position.count; i += step) {
      const corner = part.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(part.matrixWorld);
      corner.y = Math.max(0, corner.y);
      corners.push(corner);
    }
  });
  return corners;
}

/** The soft shadow a thing stands on. */
function standingShadow(box: THREE.Box3): THREE.Mesh {
  const size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: "varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 at; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.5 * pow(max(0.0, 1.0 - length(at)), 1.4)); }",
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(middle.x, box.min.y + 0.01, middle.z);
  mesh.scale.set(size.x * 1.7 + size.y * 0.15, size.z * 1.7 + size.y * 0.15, 1);
  return mesh;
}

/** Even daylight around one thing, for pictures of it with nothing behind it. */
export class Booth {
  readonly corners: THREE.Vector3[];
  readonly box: THREE.Box3;
  /** Holds the thing and its shadow. Turning it leaves the light where it is. */
  readonly table = new THREE.Group();
  private scene = new THREE.Scene();
  private shadow: THREE.Mesh;
  private light = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private shown = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private page: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor(private renderer: THREE.WebGLRenderer, thing: THREE.Object3D) {
    this.corners = outline(thing);
    this.box = new THREE.Box3().setFromPoints(this.corners);
    this.shadow = standingShadow(this.box);
    const sun = new THREE.DirectionalLight("#fff0d8", 5), rim = new THREE.DirectionalLight("#bcd4ff", 1.6);
    sun.position.set(-0.75, 1, 0.7);
    rim.position.set(0.9, 0.4, -0.6);
    this.table.add(thing, this.shadow);
    this.scene.add(this.table, sun, rim, new THREE.HemisphereLight("#dfeaf8", "#6f685c", 0.75));
    this.scene.environment = room(renderer);
    this.scene.environmentIntensity = 0.75;
    // Render targets hold plain light. This turns it into what a screen shows.
    this.page = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { light: { value: this.light.texture } },
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        varying vec2 at;
        uniform sampler2D light;
        void main() {
          vec4 seen = texture2D(light, at);
          vec3 tone = seen.rgb / max(seen.a, 0.001) * 0.72;
          tone = tone * (1.0 + tone / 6.0) / (1.0 + tone * 0.55);
          gl_FragColor = vec4(pow(clamp(tone, 0.0, 1.0), vec3(1.0 / 2.2)), seen.a);
        }`,
    }));
    this.page.frustumCulled = false;
  }

  private looks: THREE.Material[] | null = null;
  /** Has the looks of the thing built for this light, beside the running world. True once it can be drawn without a wait. */
  isReady(camera: THREE.Camera): boolean {
    const { renderer } = this;
    if (!this.looks) {
      const before = { target: renderer.getRenderTarget(), clip: renderer.clippingPlanes, shadows: renderer.shadowMap.needsUpdate };
      renderer.clippingPlanes = [ABOVE];
      renderer.setRenderTarget(this.light);
      // A look is built for the planes that cut the last picture, so one of nothing comes first.
      renderer.render(NOTHING, camera);
      this.looks = [...renderer.compile(this.scene, camera), ...renderer.compile(this.page, camera)];
      renderer.clippingPlanes = before.clip;
      renderer.setRenderTarget(before.target);
      renderer.shadowMap.needsUpdate = before.shadows;
    }
    return this.looks.every((look) => isBuilt(renderer, look));
  }

  /** `over` is drawn on top of the finished picture, such as handles to hold. Then the whole thing shows, also what would be in the ground. */
  take(camera: THREE.Camera, wide: number, tall: number, over?: THREE.Scene): HTMLCanvasElement {
    const { renderer, light, shown } = this;
    light.setSize(wide, tall);
    shown.setSize(wide, tall);
    const before = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), colour: renderer.getClearColor(new THREE.Color()), shadows: renderer.shadowMap.needsUpdate, clip: renderer.clippingPlanes };
    renderer.clippingPlanes = over ? [] : [ABOVE];
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(light);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.clippingPlanes = before.clip;
    renderer.setRenderTarget(shown);
    renderer.clear();
    renderer.render(this.page, camera);
    if (over) {
      const { autoClear } = renderer;
      renderer.autoClear = false;
      renderer.render(over, camera);
      renderer.autoClear = autoClear;
    }
    const canvas = canvasOf(renderer, shown);
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.colour, before.alpha);
    renderer.shadowMap.needsUpdate = before.shadows;
    return canvas;
  }

  /** The thing itself stays whole: it may be used elsewhere. */
  dispose() {
    this.table.clear();
    this.shadow.geometry.dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.page.geometry.dispose();
    for (const used of [this.light, this.shown, this.page.material]) used.dispose();
  }
}

/** A small picture of one thing in even daylight, with nothing behind it. */
export function portrait(renderer: THREE.WebGLRenderer, thing: THREE.Object3D): HTMLCanvasElement {
  const sitter = new Sitter(renderer, thing), canvas = sitter.take();
  sitter.dispose();
  return canvas;
}

/** One thing that a picture is taken of, now or once it can be drawn without a wait. */
export class Sitter {
  private booth: Booth;
  private camera: THREE.PerspectiveCamera;

  constructor(renderer: THREE.WebGLRenderer, thing: THREE.Object3D) {
    this.booth = new Booth(renderer, thing);
    this.camera = cameraFor(this.booth);
  }

  isReady(): boolean { return this.booth.isReady(this.camera); }
  take(): HTMLCanvasElement { return this.booth.take(this.camera, WIDE, TALL); }
  dispose() { this.booth.dispose(); }
}

function cameraFor(booth: Booth): THREE.PerspectiveCamera {
  const { corners } = booth, middle = booth.box.getCenter(new THREE.Vector3());

  // As close as every corner allows, looking a little down on it.
  const camera = new THREE.PerspectiveCamera(24, WIDE / TALL, 0.1, 5000), way = FROM.clone();
  camera.position.copy(middle).add(way);
  camera.lookAt(middle);
  camera.updateMatrixWorld();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.88;
  // First the middle of what shows, then how far away it all fits.
  for (const axis of [up, right]) {
    let low = Infinity, high = -Infinity;
    for (const corner of corners) { const at = corner.dot(axis); low = Math.min(low, at); high = Math.max(high, at); }
    middle.addScaledVector(axis, (low + high) / 2 - middle.dot(axis));
  }
  let far = 0;
  for (const corner of corners) {
    corner.sub(middle);
    far = Math.max(far, corner.dot(way) + Math.max(Math.abs(corner.dot(up)) / tan, Math.abs(corner.dot(right)) / (tan * camera.aspect)));
  }
  camera.position.copy(middle).addScaledVector(way, far);
  return camera;
}
