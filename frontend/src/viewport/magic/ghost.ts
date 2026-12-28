import * as THREE from "three";
import type { Cast, Happening } from "../../engine/fight";
import { SHIP_COLOR, SHIP_LONG, TIMING, type Spell } from "../../engine/spells";
import { AROUND, type Around } from "./light";
import type { Stage } from "./magic";
import { TILE } from "./motes";
import { shipShape } from "./shipShape";

/** What a ship of a colour looks like: its glow, the mist around it, its lamps, and its wood and sails by daylight. */
export interface Tones { pale: THREE.Color; mist: THREE.Color; lamp: THREE.Color; wood: THREE.Color; cloth: THREE.Color }
export function tonesOf(color: string = SHIP_COLOR): Tones {
  const own = new THREE.Color(color), white = new THREE.Color(1, 1, 1);
  // A dark colour glows less, and black leaves a dark ship in pale mist.
  own.multiplyScalar(1 / Math.max(0.3, own.r, own.g, own.b));
  const toWhite = (share: number, bright: number) => white.clone().lerp(own, share).multiplyScalar(bright);
  return { pale: own.clone().multiplyScalar(1.5), mist: toWhite(0.33, 1.25), lamp: own.clone().multiplyScalar(4.2), wood: toWhite(0.74, 0.28), cloth: toWhite(0.36, 0.74) };
}
const tones = new Map<string, Tones>();
const tonesFor = ({ color = SHIP_COLOR }: Pick<Spell, "color">) => tones.get(color) ?? tones.set(color, tonesOf(color)).get(color)!;
const roll = (low: number, high: number) => low + Math.random() * (high - low);
const smooth = (low: number, high: number, value: number) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))); return t * t * (3 - 2 * t); };

const VERTEX = `
  attribute vec4 flat4;
  uniform float time, blown;
  varying vec3 vOwn, vWorld, vNormal2;
  varying vec4 vFlat;
  void main() {
    vFlat = flat4;
    vOwn = position;
    vec3 p = position;
    // Sails move in slow waves, most of all at their lower edge.
    if (flat4.z > 0.5 && flat4.z < 1.5) p.z += (sin(time * 3.1 + flat4.x * 7.0 + flat4.w * 2.3) + 0.6 * sin(time * 5.3 - flat4.y * 9.0 + flat4.w)) * 0.0042 * (0.3 + flat4.y) * blown;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vNormal2 = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

/** Something that isn't quite there: it glows where it turns away from the eye, and comes and goes in shreds. */
const FRAGMENT = `
  ${AROUND}
  uniform float there;
  uniform vec3 pale, wood, cloth;
  varying vec3 vOwn, vWorld, vNormal2;
  varying vec4 vFlat;
  void main() {
    float sail = step(0.5, vFlat.z) * step(vFlat.z, 1.5), lamp = step(1.5, vFlat.z);
    // It comes out of the mist from its keel upwards, and leaves in shreds.
    float shreds = noise(vOwn * 13.0 + vec3(0.0, time * 0.35, 0.0)) * 0.62 + noise(vOwn * 41.0) * 0.38;
    float edge = there * 1.35 - 0.18 - shreds * 0.62 - vOwn.y * 0.34 * (1.0 - there);
    if (edge < 0.0) discard;
    if (sail > 0.5) {
      // Torn from below and from the sides, with holes.
      vec2 at = vFlat.xy;
      float torn = noise(vec3(at.x * 11.0, at.y * 5.0, vFlat.w * 3.7)) * 0.7 + noise(vec3(at.x * 31.0, at.y * 13.0, vFlat.w)) * 0.3;
      float rim = min(min(at.x, 1.0 - at.x) * 3.2, (1.0 - at.y) * 1.5);
      if (torn > 0.42 + rim * 0.95 || noise(vec3(at * 6.5, vFlat.w * 9.1)) > 0.83) discard;
    }
    vec3 look = normalize(vWorld - cameraPosition), n = normalize(vNormal2);
    if (dot(n, look) > 0.0) n = -n;
    float turned = 1.0 - clamp(-dot(n, look), 0.0, 1.0), rim2 = pow(turned, 2.2);
    // Old planks: dark gaps between them, each with its own tone.
    float planks = 1.0, grain = 1.0;
    if (sail + lamp < 0.5) {
      float row = vFlat.y * 15.0, gap = smoothstep(0.0, 0.10, fract(row)) * smoothstep(1.0, 0.90, fract(row));
      planks = mix(0.35, 1.0, gap);
      grain = 0.72 + 0.5 * noise(vec3(vOwn.z * 38.0, floor(row) * 3.1, vOwn.x * 9.0));
    } else if (sail > 0.5) {
      grain = 0.80 + 0.34 * noise(vec3(vFlat.x * 4.0, vFlat.y * 26.0, vFlat.w)) - 0.18 * smoothstep(0.93, 1.0, abs(fract(vFlat.x * 6.0) * 2.0 - 1.0));
    }
    float day = dot(skyLight, vec3(0.3333)) , sun = max(0.0, dot(n, sunWay)) * 0.8 + 0.2 * sail;
    vec3 body = mix(wood, cloth, sail) * grain * planks;
    vec3 colour = body * (skyLight * 0.9 + sunLight * sun * 0.16) + pale * (0.05 + 0.55 * rim2) * (0.35 + day * 0.9) * mix(1.0, 0.75, sail) * planks;
    // Its own light comes from below decks and climbs up the masts.
    float glow = exp(-max(0.0, vOwn.y - 0.18) * 5.0) * (0.6 + 0.4 * noise(vec3(vOwn.xz * 9.0, time * 1.6)));
    colour += pale * glow * 0.20 * (0.4 + day);
    colour += pale * 1.6 * smoothstep(0.10, 0.0, edge) * (0.5 + day);
    float solid = mix(0.80, 0.62, sail) + 0.20 * rim2;
    if (lamp > 0.5) { colour = pale * (1.5 + 0.6 * noise(vec3(time * 5.0, vOwn.xz * 20.0))) * (0.6 + day); solid = 1.0; }
    solid *= smoothstep(0.0, 0.16, edge);
    // It thins out towards the ground, where the mist is.
    gl_FragColor = vec4(colour * solid, solid);
    #ifndef PICTURE
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }`;

/** One ship: drawn once for its shape alone, so its far side doesn't shine through, and once for its light. */
class Ship extends THREE.Group {
  readonly look = { there: { value: 0 }, blown: { value: 1 } };
  private materials: THREE.ShaderMaterial[];
  gone = 0;
  speed = 0;

  constructor(shape: THREE.BufferGeometry, around: Around, pictured: boolean, { pale, wood, cloth }: Tones, bright: number) {
    super();
    const made = (light: boolean) => new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around, ...this.look, pale: { value: pale.clone().multiplyScalar(bright) }, wood: { value: wood }, cloth: { value: cloth } }, defines: pictured ? { PICTURE: "" } : {}, side: THREE.DoubleSide,
      transparent: true, colorWrite: light, depthWrite: !light, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.materials = [made(false), made(true)];
    this.materials.forEach((material, i) => { const mesh = new THREE.Mesh(shape, material); mesh.frustumCulled = false; mesh.renderOrder = -7 + i; this.add(mesh); });
  }

  dispose() { this.removeFromParent(); for (const material of this.materials) material.dispose(); }
}

/** Ghost ships: one rises out of mist beside the player, sails at an enemy, runs through it and comes apart. */
export class Ghost {
  private shape: THREE.BufferGeometry | null = null;
  private ships = new Map<Cast, Ship>();

  constructor(private stage: Stage) {}

  get busy() { return this.ships.size > 0; }

  happen(event: Happening, cast: Cast | null) {
    if (!cast || cast.spell.element !== "ghost") return;
    const { motes, share, shake, height } = this.stage, tall = cast.spell.tall ?? 6, { mist, lamp } = tonesFor(cast.spell);
    if (event.what === "lands") {
      const [x, , z] = event.bolt.at, [ax, , az] = event.bolt.way, bow = tall * SHIP_LONG * 0.42, hit = new THREE.Vector3(x + ax * bow, height(x + ax * bow, z + az * bow), z + az * bow);
      shake(0.95, hit);
      for (let i = 0; i < 90 * (0.3 + 0.7 * share); i++) motes.put({ at: hit.clone().add(new THREE.Vector3(roll(-1, 1), roll(0.1, 2.4), roll(-1, 1))), speed: new THREE.Vector3(ax * roll(1, 9) + roll(-4, 4), roll(0.5, 6), az * roll(1, 9) + roll(-4, 4)), size: roll(0.02, 0.06), life: roll(0.5, 1.5), colour: lamp.clone().multiplyScalar(roll(0.3, 1)), shines: 1, tile: TILE.glow, drag: 1.4, lift: 0.6, streak: 0.03, floor: hit.y });
      for (let i = 0; i < 26 * (0.4 + 0.6 * share); i++) { const turn = roll(0, 6.28); motes.put({ at: hit.clone().add(new THREE.Vector3(Math.cos(turn) * 0.8, roll(0.1, 1.2), Math.sin(turn) * 0.8)), speed: new THREE.Vector3(Math.cos(turn) * roll(2, 6), roll(0.2, 1.4), Math.sin(turn) * roll(2, 6)), size: roll(0.7, 1.2), grows: roll(1, 2), life: roll(0.9, 1.9), colour: mist, thick: 0.38, shines: 0.12, drag: 2.2, turns: roll(-0.8, 0.8), fadeIn: 0.1 }); }
    }
  }

  update(delta: number, casts: readonly Cast[]) {
    const { motes, height, lights, share, around } = this.stage, { first, grows } = TIMING.ghost, time = around.time.value;
    for (const cast of casts) if (cast.spell.element === "ghost" && !this.ships.has(cast) && cast.bolts[0].state !== "landed") {
      const ship = new Ship(this.shape ??= shipShape(), around, this.stage.pictured, tonesFor(cast.spell), cast.spell.look?.bright ?? 1);
      ship.scale.setScalar(cast.spell.tall ?? 6);
      this.stage.group.add(ship);
      this.ships.set(cast, ship);
    }
    for (const [cast, ship] of this.ships) {
      const bolt = cast.bolts[0], tall = cast.spell.tall ?? 6, long = tall * SHIP_LONG, { pale, mist } = tonesFor(cast.spell);
      this.stage.wear(cast.spell);
      if (!casts.includes(cast) && ship.gone === 0 && bolt.state !== "landed") { ship.dispose(); this.ships.delete(cast); continue; }
      if (bolt.state === "landed") {
        // It runs on through whoever it hit, and comes apart.
        ship.gone += delta / 1.5;
        ship.speed = (cast.spell.speed ?? TIMING.ghost.speed) * Math.exp(-ship.gone * 1.3);
        ship.position.x += bolt.way[0] * ship.speed * delta; ship.position.z += bolt.way[2] * ship.speed * delta;
        if (ship.gone >= 1) { ship.dispose(); this.ships.delete(cast); continue; }
      } else ship.position.set(bolt.at[0], ship.position.y, bolt.at[2]);
      const rises = smooth(first, first + grows, cast.time), { x, z } = ship.position, [ax, , az] = bolt.way;
      // Its keel hangs just over the ground, whatever that does under it.
      let ground = 0;
      for (const k of [-0.35, 0, 0.35]) ground += height(x + ax * long * k, z + az * long * k) / 3;
      const wanted = ground + tall * 0.035 * Math.sin(time * 1.5) - tall * (0.03 + 0.62 * (1 - rises));
      ship.position.y = ship.visible && rises === 1 ? THREE.MathUtils.lerp(ship.position.y, wanted, 1 - Math.exp(-delta * 8)) : wanted;
      ship.look.there.value = Math.min(smooth(0, 0.75, rises), 1 - smooth(0.12, 1, ship.gone));
      ship.look.blown.value = 1 + 0.8 * rises;
      ship.rotation.set(0.030 * Math.sin(time * 1.1) - 0.07 * (1 - rises), Math.atan2(ax, az), 0.045 * Math.sin(time * 0.9 + 1), "YXZ");
      const there = ship.look.there.value;
      lights.set(0, new THREE.Vector3(x, ship.position.y + tall * 0.28, z), pale, 0.75 * there);
      if (delta <= 0) continue;
      // Mist rolls along its sides and stays behind it.
      const wide = long * 0.12;
      for (let i = 0; i < (rises < 1 ? 60 : 42) * delta * (0.4 + 0.6 * share) * (1 - ship.gone); i++) {
        const along = roll(-0.45, 0.42) * long, side = Math.random() < 0.5 ? -1 : 1, across = side * wide * roll(0.6, 1.5), px = x + ax * along - az * across, pz = z + az * along + ax * across, low = height(px, pz);
        motes.put({ at: new THREE.Vector3(px, low + roll(0.1, 0.5), pz), speed: new THREE.Vector3(-az * side * roll(0.3, 1.6) + ax * roll(-0.5, 2), roll(0.05, 0.5), ax * side * roll(0.3, 1.6) + az * roll(-0.5, 2)), size: roll(0.6, 1.1) * tall / 6, grows: roll(0.8, 1.5), life: roll(1.1, 2.4), colour: mist, thick: 0.30, shines: 0.12, drag: 1.3, turns: roll(-0.5, 0.5), fadeIn: 0.25 });
      }
      for (let i = 0; i < 26 * delta * (0.3 + 0.7 * share) * there; i++) motes.put({ at: new THREE.Vector3(x + ax * roll(-0.45, 0.45) * long + roll(-1, 1) * wide, ship.position.y + tall * roll(0.15, 0.8), z + az * roll(-0.45, 0.45) * long + roll(-1, 1) * wide), speed: new THREE.Vector3(roll(-0.4, 0.4), roll(0.3, 1.2), roll(-0.4, 0.4)), size: roll(0.012, 0.03), life: roll(0.8, 1.9), colour: pale.clone().multiplyScalar(roll(1, 2.4)), shines: 1, tile: TILE.glow, drag: 0.8 });
    }
  }

  dispose() {
    for (const ship of this.ships.values()) ship.dispose();
    this.ships.clear();
    this.shape?.dispose();
  }
}
