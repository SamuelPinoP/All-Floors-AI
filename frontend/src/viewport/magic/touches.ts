import * as THREE from "three";
import type { Ally } from "../../engine/allies";
import type { Fight, Happening } from "../../engine/fight";
import { Foe } from "../../engine/foes";
import { AROUND, type Around } from "./light";
import type { Stage } from "./magic";
import { TILE } from "./motes";

const LIFE = new THREE.Color(1.1, 3.4, 0.9), GOLD = new THREE.Color(3.6, 2.7, 0.9), AIR = new THREE.Color(0.80, 0.86, 0.92), DUST = new THREE.Color(0.46, 0.40, 0.33), DRAG = new THREE.Color(0.95, 0.62, 1.6), SLEEP = new THREE.Color(0.50, 0.66, 1.35);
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
  private dreams = new Map<Foe, number>();
  /** Whether the world is seen from the player's own eyes. */
  private inside = false;
  private player: Body = { x: 0, y: 0, z: 0, tall: 1.8 };

  constructor(private stage: Stage) {
    this.shells = new Shells(stage.around, stage.pictured);
    stage.group.add(this.shells);
  }

  get busy() { return this.shielded.size + this.healed.length > 0; }

  happen(event: Happening) {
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
    else if (effect === "pull") this.drag(body, way);
  }

  /** Air and dust that run over somebody the way they are pushed. */
  private gust({ x, y, z, tall }: Body, [wx, , wz]: readonly [number, number, number]) {
    const { motes, share } = this.stage, many = Math.round(22 * (0.4 + 0.6 * share));
    for (let i = 0; i < many; i++) {
      const aside = roll(-0.6, 0.6) * tall * 0.5, up = roll(0.05, 1) * tall, fast = roll(5, 11), low = i % 3 === 0;
      motes.put({ at: new THREE.Vector3(x - wx * tall * 0.35 - wz * aside, y + (low ? 0.1 : up), z - wz * tall * 0.35 + wx * aside), speed: new THREE.Vector3(wx * fast - wz * aside * 2, roll(-0.2, 0.8), wz * fast + wx * aside * 2),
        ...(low ? { size: 0.4, grows: 1.5, life: roll(0.5, 1), colour: DUST, thick: 0.2, drag: 4 } : { size: roll(0.02, 0.045), life: roll(0.2, 0.4), colour: AIR, thick: 0.5, tile: TILE.glow, streak: 0.09, drag: 2 }), turns: roll(-1, 1), fadeIn: 0.1 });
    }
  }

  /** Threads of light that draw somebody along. */
  private drag({ x, y, z, tall }: Body, [wx, , wz]: readonly [number, number, number]) {
    const { motes, share, lights } = this.stage;
    for (let i = 0; i < 26 * (0.4 + 0.6 * share); i++) {
      const aside = roll(-0.7, 0.7) * tall * 0.5, up = roll(0.1, 1) * tall, away = roll(0.2, 1.6), fast = roll(4, 8);
      // Wide apart at first, and together ahead of them.
      motes.put({ at: new THREE.Vector3(x - wx * away - wz * aside, y + up, z - wz * away + wx * aside), speed: new THREE.Vector3(wx * fast + wz * aside * 2.2, (tall * 0.55 - up) * 2.2, wz * fast - wx * aside * 2.2),
        size: roll(0.02, 0.05), life: roll(0.35, 0.65), colour: DRAG, shines: 1, tile: TILE.glow, streak: 0.11, fadeIn: 0.2 });
    }
    lights.set(1, new THREE.Vector3(x, y + tall * 0.5, z), DRAG, 0.5);
  }

  update(delta: number, fight: Pick<Fight, "player" | "allies" | "foes" | "feet">, eye: THREE.Vector3) {
    const { motes, lights, share } = this.stage, { player } = this;
    Object.assign(player, fight.feet);
    // Seen from their own eyes, a shell or a spark right before them would hide everything.
    const inside = this.inside = Math.hypot(eye.x - player.x, eye.z - player.z) < 0.5;
    for (let i = this.healed.length - 1; i >= 0; i--) {
      const item = this.healed[i], { x, y, z, tall } = item.who ?? player, wide = tall * 0.24 + 0.12;
      if ((item.age += delta) > 1.25) { this.healed.splice(i, 1); continue; }
      item.due += delta * 110 * (0.35 + 0.65 * share) * Math.min(1, (1.25 - item.age) * 2);
      for (; item.due > 1; item.due--) {
        // Two threads of light that wind up around the body.
        const turn = item.age * 7 + (Math.random() < 0.5 ? 0 : Math.PI) + roll(-0.35, 0.35), up = Math.min(1, item.age / 0.9) * tall * 0.85 + roll(-0.1, 0.1), out = wide * roll(0.85, 1.15) * (inside && !item.who ? 2.4 : 1), around = roll(1.2, 2.2);
        motes.put({ at: new THREE.Vector3(x + Math.cos(turn) * out, y + Math.max(0.05, up), z + Math.sin(turn) * out), speed: new THREE.Vector3(-Math.sin(turn) * around, roll(0.5, 1.5), Math.cos(turn) * around),
          size: roll(0.035, 0.1), life: roll(0.5, 1.1), colour: Math.random() < 0.7 ? LIFE : GOLD, shines: 1, tile: Math.random() < 0.25 ? TILE.glint : TILE.glow, drag: 2.2, lift: 0.5, turns: roll(-2, 2), fadeIn: 0.12 });
      }
      lights.set(0, new THREE.Vector3(x, y + tall * 0.5, z), LIFE, 0.55 * Math.sin(Math.PI * Math.min(1, item.age / 1.25)));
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
    for (const { foe } of fight.foes) {
      if (!foe.sleeps || foe.beaten) { this.dreams.delete(foe); continue; }
      let due = (this.dreams.get(foe) ?? 1) + delta * 9 * (0.5 + 0.5 * share);
      for (; due > 1; due--) {
        // Slow lights that sink in a ring around its head.
        const turn = roll(0, 6.28), wide = Math.max(0.35, foe.tall * 0.24) * roll(0.8, 1.2);
        motes.put({ at: new THREE.Vector3(foe.x + Math.cos(turn) * wide, foe.y + foe.tall * roll(0.95, 1.15), foe.z + Math.sin(turn) * wide), speed: new THREE.Vector3(-Math.sin(turn) * 0.5, roll(-0.16, -0.05), Math.cos(turn) * 0.5),
          size: roll(0.03, 0.09), life: roll(1.4, 2.6), colour: SLEEP, shines: 1, tile: TILE.glow, drag: 0.15, lift: -0.06, fadeIn: 0.35 });
      }
      this.dreams.set(foe, due);
    }
  }

  dispose() {
    this.shells.geometry.dispose();
    this.shells.material.dispose();
    this.shells.removeFromParent();
  }
}
