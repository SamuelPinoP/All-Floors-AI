import * as THREE from "three";
import type { Ally } from "../../engine/allies";
import type { Fight, Happening } from "../../engine/fight";
import { Foe } from "../../engine/foes";
import type { Spell, V3 } from "../../engine/spells";
import { AROUND, type Around } from "./light";
import type { Stage } from "./magic";
import { TILE } from "./motes";
import { COIL, GUST, HALO, RING, Ribbons, TETHER, type Band } from "./ribbons";

const LIFE = new THREE.Color(1.1, 3.4, 0.9), GOLD = new THREE.Color(3.6, 2.7, 0.9), AIR = new THREE.Color(1.25, 1.32, 1.38), DUST = new THREE.Color(0.52, 0.45, 0.36), DRAG = new THREE.Color(1.5, 0.75, 2.9), SLEEP = new THREE.Color(0.42, 0.46, 1.5), SIDE = new THREE.Color(0.55, 2.1, 1.0);
/** What somebody comes in, by what the spell that calls them is made of. */
const COMES: Record<Spell["element"], THREE.Color> = { ice: new THREE.Color(0.9, 2.0, 3.4), fire: new THREE.Color(4.2, 1.5, 0.35), lightning: new THREE.Color(2.0, 1.9, 4.2), stone: new THREE.Color(2.3, 1.55, 0.75), dark: new THREE.Color(1.3, 0.55, 2.6), mist: new THREE.Color(1.5, 1.7, 1.9), ghost: new THREE.Color(0.7, 3.0, 2.5), thing: new THREE.Color(2.6, 2.1, 1.3) };
const roll = (low: number, high: number) => low + Math.random() * (high - low);

const VERTEX = `
  attribute vec4 place, is;
  varying vec3 vAt, vOut;
  varying vec4 vIs;
  varying float vAway;
  void main() {
    vec3 out_ = normal / vec3(1.0, 1.14, 1.0);
    vAt = position; vIs = is; vOut = normalize(normalMatrix * out_);
    vec4 seen = viewMatrix * vec4(place.xyz + position * place.w * vec3(0.50, 0.57, 0.50), 1.0);
    vAway = -seen.z;
    gl_Position = projectionMatrix * seen;
  }`;
const FRAGMENT = `
  ${AROUND}
  varying vec3 vAt, vOut;
  varying vec4 vIs;
  varying float vAway;
  void main() {
    // How much of it is there, how brightly a blow lights it up, where that came from, and its own number.
    float there = vIs.x, struck = vIs.y, own = vIs.w, facing = abs(normalize(vOut).z), rim = pow(1.0 - facing, 3.6);
    vec3 p = vAt * 2.7 + own * 9.0, i = floor(p), f = p - i;
    // Flat panes of their own brightness, with light along the seams between them.
    vec2 near = vec2(9.0);
    float pane = 0.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 g = vec3(x, y, z), o = vec3(hash(i + g), hash(i + g + 17.0), hash(i + g + 41.0));
      float d = length(g + 0.5 + 0.42 * sin(time * 0.25 + 6.2831853 * o) - f);
      if (d < near.x) { near = vec2(d, near.x); pane = o.x; } else near.y = min(near.y, d);
    }
    float line = 1.0 - smoothstep(0.0, 0.035, near.y - near.x), fine = pane * pane;
    float sweep = smoothstep(0.16, 0.0, abs(fract(vAt.y * 0.35 - time * 0.22 + own) - 0.5));
    // It grows from the ground up, and what is left of it thins out from the top.
    float grown = smoothstep(there * 2.3 - 1.15, there * 2.3 - 1.45, vAt.y), edge = grown * smoothstep(there * 2.3 - 1.55, there * 2.3 - 1.30, vAt.y) * step(there, 0.98);
    float light = rim * 0.50 + line * (0.09 + 0.45 * rim + 0.30 * sweep) + fine * (0.02 + 0.16 * rim + 0.10 * sweep) + struck * (0.16 + line * 1.5 + 0.5 * fine + rim) + edge * 1.2;
    light *= grown * smoothstep(-1.0, -0.72, vAt.y) * smoothstep(0.25, 0.9, vAway);
    #ifdef PICTURE
      light *= clamp((farAt(gl_FragCoord.xy / screen) - vAway) / 0.12, 0.0, 1.0);
    #endif
    if (light < 0.003) discard;
    vec3 colour = mix(vec3(1.25, 0.88, 0.34), vec3(0.62, 0.90, 1.35), smoothstep(-0.9, 0.9, vAt.y + 0.5 * (noise(p * 0.5 + time * 0.2) - 0.5)));
    #ifdef PICTURE
      gl_FragColor = vec4(colour * light, 0.0);
    #else
      gl_FragColor = vec4(colour * light, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.a = 0.0;
    #endif
  }`;
const MOST = 24;

/** The shells of everybody who has a shield, in one draw call. */
class Shells extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  private place = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private is = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);

  constructor(around: Around, pictured: boolean) {
    const ball = new THREE.SphereGeometry(1, 40, 28), geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(ball.index);
    for (const name of ["position", "normal"]) geometry.setAttribute(name, ball.getAttribute(name));
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around }, defines: pictured ? { PICTURE: "" } : {}, side: THREE.DoubleSide,
      transparent: true, depthWrite: false, depthTest: !pictured, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    geometry.setAttribute("place", this.place);
    geometry.setAttribute("is", this.is);
    geometry.instanceCount = 0;
    this.visible = this.frustumCulled = false;
  }

  show(shells: ReadonlyArray<{ x: number; y: number; z: number; tall: number; there: number; struck: number; own: number }>) {
    const shown = shells.slice(0, MOST);
    shown.forEach(({ x, y, z, tall, there, struck, own }, i) => { this.place.setXYZW(i, x, y + tall * 0.5, z, tall); this.is.setXYZW(i, there, struck, 0, own); });
    this.place.needsUpdate = this.is.needsUpdate = shown.length > 0;
    this.geometry.instanceCount = shown.length;
    this.visible = shown.length > 0;
  }
}

interface Body { x: number; y: number; z: number; tall: number }
type Who = Foe | Ally | null;

/** What an effect looks like on whoever it touches: health that rises around them, a shell, a gust, a pull, and sleep. */
export class Touches {
  private shells: Shells;
  /** Everybody whose shell is there or just goes. Null is the player. */
  private shielded = new Map<Who, { there: number; struck: number; left: number; own: number }>();
  private healed: { who: Who; age: number; due: number }[] = [];
  private dreams = new Map<Foe, { due: number; there: number; seeds: number[] }>();
  private bands: Ribbons;
  /** Gusts that run over somebody, and threads that draw them to the player. */
  private blows: { band: Band; lasts: number; who: Who; /** Its ends stay where they are. */ still?: boolean }[] = [];
  /** How many at the player's side were called, each with a light around its feet. */
  private helpers = 0;
  /** Flashes that light up what is around them. */
  private flashes: { at: THREE.Vector3; colour: THREE.Color; left: number }[] = [];
  /** Whether the world is seen from the player's own eyes. */
  private inside = false;
  private player: Body = { x: 0, y: 0, z: 0, tall: 1.8 };

  constructor(private stage: Stage) {
    this.shells = new Shells(stage.around, stage.pictured);
    this.bands = new Ribbons(stage.around, stage.pictured);
    stage.group.add(this.shells, this.bands);
  }

  get busy() { return this.shielded.size + this.healed.length + this.helpers + this.flashes.length + this.blows.length + this.dreams.size > 0; }

  /** `feet` is where the player stands. */
  happen(event: Happening, feet: Pick<Body, "x" | "y" | "z">) {
    Object.assign(this.player, feet);
    if (event.what === "comes") return this.comes(event.ally);
    if (event.what === "goes") return this.goes(event.ally);
    if (event.what === "jumps") return this.jumps(event.from, event.to, event.spell);
    if (event.what !== "touches") return;
    const { effect, who, way } = event, body = who ?? this.player;
    if (effect === "heal") {
      const going = this.healed.find((each) => each.who === who);
      if (going) going.age = Math.min(going.age, 0.35);
      else {
        this.healed.push({ who, age: 0, due: 0 });
        // A breath of light from the middle of the body.
        const { x, y, z, tall } = body;
        if (who || !this.inside) this.stage.motes.put({ at: new THREE.Vector3(x, y + tall * 0.5, z), size: tall * 0.5, grows: tall * 0.7, life: 0.9, colour: LIFE.clone().multiplyScalar(0.16), shines: 1, tile: TILE.glow, fadeIn: 0.35 });
      }
    } else if (effect === "push") this.gust(body, way);
    else if (effect === "pull") this.drag(who, body, way);
  }

  /** Light winds up around the place where somebody comes, and a ring of mist and dust runs out from it. */
  private comes(ally: Ally) {
    const { x, y, z, tall, home: { size: [wide, , long] }, called } = ally, colour = COMES[called?.spell.element ?? "ghost"], out = Math.max(wide, long) * 0.5 + 0.25, low = y - ally.lift;
    this.wound(new THREE.Vector3(x, low, z), out, tall + ally.lift, colour);
    this.spread(new THREE.Vector3(x, low, z), out, colour, 46);
  }

  /** What was there falls apart into grains of light that rise and go out. */
  private goes({ x, y, z, turn, tall, home: { size: [wide, , long] }, called }: Ally) {
    const { motes, share } = this.stage, colour = COMES[called?.spell.element ?? "ghost"], sin = Math.sin(turn), cos = Math.cos(turn);
    for (let i = 0; i < 90 * (0.35 + 0.65 * share); i++) {
      const aside = roll(-0.4, 0.4) * wide, ahead = roll(-0.45, 0.45) * long, up = roll(0.1, 0.95) * tall;
      motes.put({ at: new THREE.Vector3(x + cos * aside + sin * ahead, y + up, z - sin * aside + cos * ahead), speed: new THREE.Vector3(roll(-0.5, 0.5), roll(0.2, 1.4), roll(-0.5, 0.5)), size: roll(0.03, 0.09) * (0.7 + tall * 0.3), life: roll(0.5, 1.6), colour, shines: 1, tile: i % 4 ? TILE.glow : TILE.glint, drag: 1.6, lift: 0.7, turns: roll(-2, 2), fadeIn: 0.1 });
      if (i % 5 === 0) motes.put({ at: new THREE.Vector3(x + cos * aside + sin * ahead, y + up, z - sin * aside + cos * ahead), size: roll(0.2, 0.4) * tall, grows: 0.5 * tall, life: roll(0.6, 1.2), colour: colour.clone().multiplyScalar(0.10), shines: 1, tile: TILE.smoke, lift: 0.3, fadeIn: 0.25 });
    }
    this.flashes.push({ at: new THREE.Vector3(x, y + tall * 0.5, z), colour, left: 0.6 });
  }

  /** The player is gone here and there at once: threads of light between both places, and a ring where they come down. */
  private jumps(from: V3, to: V3, spell: Spell) {
    const colour = COMES[spell.element], a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), way = b.clone().sub(a).setY(0).normalize(), { motes, share } = this.stage;
    for (let i = 0; i < 7; i++) this.blows.push({ who: null, still: true, lasts: roll(0.4, 0.65), band: { kind: TETHER, from: a.clone().setY(a.y + roll(0.5, 1.5)), to: b.clone().setY(b.y + roll(0.5, 1.5)), age: -0.03 * i, seed: (i + Math.random() * 0.5) / 7, wide: roll(0.2, 0.55), power: 0, colour } });
    this.wound(a, 0.5, 1.8, colour);
    this.wound(b, 0.6, 1.8, colour);
    for (const spot of [a, b]) {
      this.blows.push({ who: null, lasts: 0.6, band: { kind: RING, from: spot.clone().setY(spot.y + 0.95), to: way.clone(), age: 0, seed: Math.random(), wide: 1.5, power: 0, colour: AIR } });
      // What was left behind hangs in the air for a moment, in the shape of somebody.
      for (let i = 0; i < 70 * (0.35 + 0.65 * share); i++) {
        const up = Math.random(), wide = up > 0.86 ? 0.11 : up > 0.48 ? 0.24 : 0.17, run = spot === a ? roll(0.2, 3.5) : roll(-0.6, 0.6);
        motes.put({ at: spot.clone().add(new THREE.Vector3(roll(-wide, wide), 0.05 + up * 1.75, roll(-wide, wide))), speed: new THREE.Vector3(way.x * run + roll(-0.2, 0.2), roll(0, 0.7), way.z * run + roll(-0.2, 0.2)), size: roll(0.025, 0.07), life: roll(0.35, 1.1), colour, shines: 1, tile: i % 5 ? TILE.glow : TILE.glint, drag: 2.4, lift: 0.3, fadeIn: 0.06 });
      }
    }
    this.spread(b, 0.6, colour, 30);
    this.stage.shake(0.25, b);
  }

  /** Threads of light that wind up around a place. */
  private wound(at: THREE.Vector3, out: number, tall: number, colour: THREE.Color) {
    for (const [seed, late, strong] of [[0.02, 0, 1], [0.35, 0.08, 0.8], [0.69, 0.04, 1], [0.2, 0.2, 0.5]]) this.blows.push({ who: null, lasts: 0.85, band: { kind: COIL, from: at.clone(), to: new THREE.Vector3(out * 1.15, tall * 1.1, 0), age: -late, seed, wide: out * 0.55, power: strong, colour } });
    this.flashes.push({ at: at.clone().setY(at.y + tall * 0.5), colour, left: 0.7 });
  }

  /** Mist and dust that run out over the ground, and sparks between them. */
  private spread(at: THREE.Vector3, out: number, colour: THREE.Color, many: number) {
    const { motes, share, height } = this.stage;
    for (let i = 0; i < many * (0.35 + 0.65 * share); i++) {
      const turn = i * 2.4, fast = roll(1.2, 3.2) * (0.6 + out * 0.5), x = at.x + Math.cos(turn) * out * 0.5, z = at.z + Math.sin(turn) * out * 0.5, low = height(x, z), speed = (up: number, by = 1) => new THREE.Vector3(Math.cos(turn) * fast * by, up, Math.sin(turn) * fast * by);
      motes.put({ at: new THREE.Vector3(x, low + roll(0.05, 0.25), z), speed: speed(roll(0.1, 0.5)), size: roll(0.3, 0.6) * (0.5 + out * 0.5), grows: roll(0.5, 1), life: roll(0.6, 1.3), colour: DUST, thick: 0.16, tile: TILE.smoke, drag: 2.6, fadeIn: 0.1 });
      if (i % 2) motes.put({ at: new THREE.Vector3(x, low + 0.1, z), speed: speed(roll(0.8, 3), 1.2), size: roll(0.02, 0.06), life: roll(0.5, 1.2), colour, shines: 1, tile: TILE.glow, drag: 1.4, lift: -1.2, streak: 0.04, fadeIn: 0.04, floor: low });
    }
  }

  /** Air that runs over somebody the way they are pushed, and the dust it takes along. */
  private gust({ x, y, z, tall }: Body, [wx, , wz]: readonly [number, number, number]) {
    const { motes, share, height, shake } = this.stage, many = Math.round(30 * (0.4 + 0.6 * share)), at = new THREE.Vector3(x, y, z);
    for (let i = 0; i < 9; i++) {
      // One after the other, from the feet to the head.
      const up = (0.16 + 0.76 * ((i * 0.618) % 1)) * tall, aside = roll(-0.16, 0.16) * tall;
      this.blows.push({ who: null, lasts: roll(0.45, 0.7), band: { kind: GUST, from: new THREE.Vector3(x - wx * tall * 0.45 - wz * aside, y + up, z - wz * tall * 0.45 + wx * aside), to: new THREE.Vector3(wx, 0, wz), age: -0.07 * i, seed: Math.random(), wide: tall * roll(0.36, 0.62), power: 0.95, colour: AIR } });
    }
    // And rings of pressed air, so it shows to whoever stands behind it too.
    for (let i = 0; i < 2; i++) this.blows.push({ who: null, lasts: 0.55 + 0.12 * i, band: { kind: RING, from: new THREE.Vector3(x - wx * tall * 0.3, y + tall * 0.52, z - wz * tall * 0.3), to: new THREE.Vector3(wx, 0, wz), age: -0.16 * i, seed: Math.random(), wide: tall * (0.85 - 0.25 * i), power: 1, colour: AIR } });
    for (let i = 0; i < many; i++) {
      const aside = roll(-0.5, 0.5) * tall * 0.7, fast = roll(3, 9), px = x - wx * tall * 0.3 - wz * aside, pz = z - wz * tall * 0.3 + wx * aside, low = height(px, pz);
      motes.put({ at: new THREE.Vector3(px, low + roll(0.05, 0.35), pz), speed: new THREE.Vector3(wx * fast - wz * aside, roll(0.2, 1.3), wz * fast + wx * aside), size: roll(0.16, 0.30) * tall / 2, grows: roll(0.5, 1.0) * tall / 2, life: roll(0.5, 1.1), colour: DUST, thick: 0.42, drag: 3.2, lift: -0.4, turns: roll(-2, 2), fadeIn: 0.08 });
      if (i % 3 === 0) motes.put({ at: new THREE.Vector3(px, low + 0.05, pz), speed: new THREE.Vector3(wx * fast * 1.3 + roll(-1, 1), roll(1.5, 4), wz * fast * 1.3 + roll(-1, 1)), size: roll(0.015, 0.04), life: roll(0.5, 1), colour: DUST, thick: 0.9, tile: TILE.flake, lift: -9, turns: roll(-9, 9), floor: low });
    }
    shake(0.22, at);
  }

  /** Threads of light that draw somebody to the player. */
  private drag(who: Who, { x, y, z, tall }: Body, [wx, , wz]: readonly [number, number, number]) {
    const { motes, share, height } = this.stage;
    for (let i = 0; i < 6; i++) this.blows.push({ who, lasts: roll(0.55, 0.8), band: { kind: TETHER, from: new THREE.Vector3(x, y + tall * 0.55, z), to: new THREE.Vector3(), age: -0.05 * i, seed: (i + Math.random() * 0.5) / 6, wide: tall * roll(0.12, 0.24), power: 1, colour: DRAG } });
    // Its feet plough through the ground.
    for (let i = 0; i < 20 * (0.4 + 0.6 * share); i++) {
      const aside = roll(-0.25, 0.25) * tall, px = x - wz * aside, pz = z + wx * aside, low = height(px, pz);
      motes.put({ at: new THREE.Vector3(px, low + 0.1, pz), speed: new THREE.Vector3(wx * roll(0.5, 4) + roll(-0.8, 0.8), roll(0.3, 1.6), wz * roll(0.5, 4) + roll(-0.8, 0.8)), size: roll(0.12, 0.26) * tall / 2, grows: roll(0.4, 0.9) * tall / 2, life: roll(0.5, 1.1), colour: DUST, thick: 0.38, drag: 2.6, lift: -0.4, turns: roll(-2, 2), fadeIn: 0.08 });
    }
  }

  update(delta: number, fight: Pick<Fight, "player" | "allies" | "foes" | "feet">, eye: THREE.Vector3) {
    const { motes, lights, share } = this.stage, { player } = this;
    Object.assign(player, fight.feet);
    // Seen from their own eyes, a shell or a spark right before them would hide everything.
    const inside = this.inside = Math.hypot(eye.x - player.x, eye.z - player.z) < 0.5;
    const shown: Band[] = [];
    for (let i = this.healed.length - 1; i >= 0; i--) {
      const item = this.healed[i], { x, y, z, tall } = item.who ?? player, wide = tall * 0.24 + 0.12;
      if ((item.age += delta) > 1.25) { this.healed.splice(i, 1); continue; }
      // Two threads of light that wind up around the body, and a thin one between them.
      for (const [seed, late, strong] of [[0, 0, 1], [0.5, 0, 1], [0.25, 0.12, 0.45]]) {
        const age = (item.age - late) / 1.1;
        if (age > 0 && age < 1) shown.push({ kind: COIL, from: new THREE.Vector3(x, y, z), to: new THREE.Vector3(wide * 1.2 * (inside && !item.who ? 2.2 : 1), tall * 1.02, 0), age, seed: seed + 0.02, wide, power: strong * Math.min(1, age * 8) * Math.min(1, (1 - age) * 3.5), colour: late ? GOLD : LIFE });
      }
      item.due += delta * 110 * (0.35 + 0.65 * share) * Math.min(1, (1.25 - item.age) * 2);
      for (; item.due > 1; item.due--) {
        // Sparks that the threads shed.
        const turn = item.age * 7 + (Math.random() < 0.5 ? 0 : Math.PI) + roll(-0.9, 0.9), up = Math.min(1, item.age / 0.7) * tall * roll(0.55, 1), out = wide * roll(0.85, 1.15) * (inside && !item.who ? 2.4 : 1), around = roll(1.2, 2.2);
        motes.put({ at: new THREE.Vector3(x + Math.cos(turn) * out, y + Math.max(0.05, up), z + Math.sin(turn) * out), speed: new THREE.Vector3(-Math.sin(turn) * around, roll(0.5, 1.5), Math.cos(turn) * around),
          size: roll(0.035, 0.1), life: roll(0.5, 1.1), colour: Math.random() < 0.7 ? LIFE : GOLD, shines: 1, tile: Math.random() < 0.25 ? TILE.glint : TILE.glow, drag: 2.2, lift: 0.5, turns: roll(-2, 2), fadeIn: 0.12 });
      }
      lights.set(0, new THREE.Vector3(x, y + tall * 0.5, z), LIFE, 0.32 * Math.sin(Math.PI * Math.min(1, item.age / 1.25)));
    }
    for (const [who, has] of [[null, fight.player] as const, ...fight.allies.map((ally) => [ally, ally] as const)]) {
      const shell = this.shielded.get(who);
      if (has.shield > 0 && !shell) this.shielded.set(who, { there: 0, struck: 0, left: has.shield, own: Math.random() });
      if (!shell) continue;
      if (has.shield < shell.left - 0.01) shell.struck = 1;
      shell.left = has.shield;
      shell.struck *= Math.exp(-delta * 5);
      shell.there = has.shield > 0 ? Math.min(1, shell.there + delta * 2.2) : shell.there - delta * 2.6;
      if (shell.there <= 0) this.shielded.delete(who);
    }
    this.shells.show([...this.shielded].filter(([who]) => who || !inside).map(([who, shell]) => ({ ...shell, x: (who ?? player).x, y: (who ?? player).y, z: (who ?? player).z, tall: (who ?? player).tall })));
    for (let i = this.blows.length - 1; i >= 0; i--) {
      const { band, lasts, who } = this.blows[i];
      if ((band.age += delta / lasts) >= 1) { this.blows.splice(i, 1); continue; }
      if (band.age < 0) continue;
      if (this.blows[i].still) band.power = Math.sin(Math.PI * band.age) ** 0.5;
      else if (band.kind === COIL) { shown.push({ ...band, power: band.power * Math.min(1, band.age * 8) * Math.min(1, (1 - band.age) * 3) }); continue; }
      else if (band.kind === TETHER) {
        const body = who ?? player;
        band.from.set(body.x, body.y + body.tall * 0.55, body.z);
        // It ends in the player's hands, and below the eye that looks along it.
        band.to.set(player.x, player.y + player.tall * (inside ? 0.45 : 0.62), player.z);
        band.power = Math.sin(Math.PI * Math.min(1, band.age * 1.15)) ** 0.6;
        lights.set(1, band.from, DRAG, 0.5 * band.power);
      } else band.power = 0.95 * Math.sin(Math.PI * Math.min(1, band.age)) ** 0.7;
      shown.push(band);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      if ((flash.left -= delta) <= 0) this.flashes.splice(i, 1); else lights.set(1, flash.at, flash.colour, 0.9 * Math.min(1, flash.left * 2.2));
    }
    // A golem that helps looks like one that doesn't, so whoever was called stands in a ring of light.
    this.helpers = 0;
    for (const ally of fight.allies) if (ally.called) {
      this.helpers++;
      const { x, z, home: { size: [wide, , long] } } = ally, out = Math.max(wide, long * 0.8) * 0.5 + 0.3, low = new THREE.Vector3(x, this.stage.height(x, z) + 0.1, z);
      for (const seed of [0.07, 0.4, 0.73]) shown.push({ kind: HALO, from: low, to: new THREE.Vector3(out, 0.02, 0), age: 0, seed, wide: 1, power: 0.55 * ally.there * (ally.beaten ? 0.3 : 1), colour: SIDE });
    }
    for (const { foe } of fight.foes) {
      const sleeps = foe.sleeps > 0 && !foe.beaten, known = this.dreams.get(foe);
      if (!sleeps && !known) continue;
      const dream = known ?? { due: 1, there: 0, seeds: Array.from({ length: 5 }, (_, i) => (i + Math.random() * 0.4) / 5) };
      dream.there = Math.min(1, Math.max(0, dream.there + delta * (sleeps ? 1.3 : -3)));
      if (!sleeps && dream.there <= 0) { this.dreams.delete(foe); continue; }
      this.dreams.set(foe, dream);
      // Mist of light that circles slowly over its head, and sinks around it grain by grain.
      // People sit down on the ground to sleep, so their head is lower. Whoever is large has a wide head.
      const person = foe.home.kind === "person", over = 0.22 + Math.max(0, foe.tall - 1.8) * 0.42, ahead = foe.tall * (person ? 0.02 : 0.07);
      const head = new THREE.Vector3(foe.x + Math.sin(foe.turn) * ahead, foe.y + foe.tall * (person ? 0.52 : 1.01), foe.z + Math.cos(foe.turn) * ahead);
      for (const seed of dream.seeds) shown.push({ kind: HALO, from: head, to: new THREE.Vector3(over * (0.75 + 0.5 * seed), foe.tall * 0.12, 0), age: 0, seed, wide: 1, power: dream.there * 0.9, colour: SLEEP });
      if (sleeps) for (dream.due += delta * 12 * (0.5 + 0.5 * share); dream.due > 1; dream.due--) {
        const turn = roll(0, 6.28), wide = over * roll(0.8, 1.4);
        motes.put({ at: new THREE.Vector3(head.x + Math.cos(turn) * wide, head.y + foe.tall * roll(-0.05, 0.08), head.z + Math.sin(turn) * wide), speed: new THREE.Vector3(-Math.sin(turn) * 0.5, roll(-0.30, -0.10), Math.cos(turn) * 0.5),
          size: roll(0.04, 0.10), life: roll(1.4, 2.6), colour: SLEEP, shines: 0.9, thick: 0.5, tile: TILE.glow, drag: 0.15, lift: -0.06, fadeIn: 0.35 });
      }
    }
    this.bands.show(shown);
  }

  dispose() {
    this.bands.dispose();
    this.shells.geometry.dispose();
    this.shells.material.dispose();
    this.shells.removeFromParent();
  }
}
