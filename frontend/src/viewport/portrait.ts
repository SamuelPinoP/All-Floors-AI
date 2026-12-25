import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { canvasOf } from "./picture";

const WIDE = 320, TALL = 240;
/** From a little above and to the side, as in a catalogue. */
const FROM = new THREE.Vector3(0.82, 0.42, 1).normalize();

/** Buildings reach into the ground, so that they fit on a slope. Only what is above it shows. */
const ABOVE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.001);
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
    const position = part.geometry.getAttribute("position"), step = Math.max(1, Math.floor(position.count / 3000));
    for (let i = 0; i < position.count; i += step) {
      const corner = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld);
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

/** A small picture of one thing in even daylight, with nothing behind it. */
export function portrait(renderer: THREE.WebGLRenderer, thing: THREE.Object3D): HTMLCanvasElement {
  const scene = new THREE.Scene(), corners = outline(thing), box = new THREE.Box3().setFromPoints(corners), middle = box.getCenter(new THREE.Vector3());
  const sun = new THREE.DirectionalLight("#fff1dc", 3.6), rim = new THREE.DirectionalLight("#bcd4ff", 1.1);
  sun.position.set(-0.35, 1, 0.9);
  rim.position.set(0.9, 0.4, -0.6);
  const shadow = standingShadow(box);
  scene.add(thing, shadow, sun, rim, new THREE.HemisphereLight("#dfeaf8", "#8a8272", 1.6));
  scene.environment = room(renderer);
  scene.environmentIntensity = 0.7;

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

  const light = new THREE.WebGLRenderTarget(WIDE, TALL, { type: THREE.HalfFloatType, samples: 4 });
  const shown = new THREE.WebGLRenderTarget(WIDE, TALL, { depthBuffer: false });
  // Render targets hold plain light. This turns it into what a screen shows.
  const develop = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { light: { value: light.texture } },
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
  });
  const page = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), develop), darkroom = new THREE.Scene();
  page.frustumCulled = false;
  darkroom.add(page);

  const before = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), colour: renderer.getClearColor(new THREE.Color()), shadows: renderer.shadowMap.needsUpdate, clip: renderer.clippingPlanes };
  renderer.clippingPlanes = [ABOVE];
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(light);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clippingPlanes = before.clip;
  renderer.setRenderTarget(shown);
  renderer.clear();
  renderer.render(darkroom, camera);
  const canvas = canvasOf(renderer, shown);
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.colour, before.alpha);
  renderer.shadowMap.needsUpdate = before.shadows;

  scene.remove(thing);
  shadow.geometry.dispose();
  (shadow.material as THREE.Material).dispose();
  page.geometry.dispose();
  for (const used of [light, shown, develop]) used.dispose();
  return canvas;
}
