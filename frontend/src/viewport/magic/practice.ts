import * as THREE from "three";
import type { FieldShape } from "../../engine/fields";
import { Fight, type Happening, type Look } from "../../engine/fight";
import { madeOf } from "../../engine/foes";
import { GameWorld, type PlayerState } from "../../engine/gameWorld";
import { partsOf, type Spell, type SpellPart } from "../../engine/spells";
import type { SceneObject } from "../../types";
import { Foes } from "../foes/foes";
import { Finish } from "../postprocess";
import type { Quality } from "../quality";
import { skyColour, skyState } from "../skyModel";
import { bring, Doll, letGo, type Brought } from "./doll";
import type { Thud } from "./earth";
import { Magic } from "./magic";
import { Models } from "./models";
import { reachOf } from "../../engine/things";

/** Seconds of rest between two casts, and until the next one when something was changed meanwhile. */
const RESTS = 1.5, SOON = 0.2;
/** Seconds that somebody who was called stays here, long enough to see them fight, and metres that a jump goes. */
const HELPS = 7, HOPS = 5;
const TALL = 3.6;
/** An evening that is bright enough to see everything by, and dark and blue enough for any colour to shine. The sun stands behind the one who looks. */
const EVENING = skyState({
  hour: 18, azimuth: -52, elevation: 9, sun_intensity: 2.4, sky_intensity: 0.42, exposure: 1, fog: 0.1, rain: 0, snow: 0, cloud: 0.2,
  sky_top: "#22304d", horizon: "#66778f", fog_color: "#56647a", sun_color: "#ffdcbc", wind: { direction: 30, speed: 0.2, time: 0 } as never,
}, 240);

/** The golem of the practice ground. Nothing brings it down, and it never strikes back. */
const golem = (far: number): SceneObject => ({
  id: "practice-golem", label: "Stone golem", kind: "prop", prop_kind: "golem", category: "For games", position: [0, 0, -far], size: [3.42, TALL, 1.59], rotation_y: 0,
  color: "#8d9196", accent: "#ff8a3c", emissive: 0, parts: { foe: { health: 1e9, speed: 0, strength: 0, notice: 0 } },
});

/** Metres of a field that there is room for here. */
const FITS = 21;
/** Where the golem stands so that it's caught in a field. */
function fieldFar({ long, wide, outline = "line", at }: FieldShape): number {
  const stood = outline === "wall" || outline === "ring" || outline === "dome", far = stood && at === "aim" ? long * 0.5 + 4
    : outline === "wall" ? 5 + wide : outline === "ring" ? (long - wide) / 2 : outline === "dome" ? long * 0.3 : outline === "cone" ? long * 0.62 : outline === "path" ? Math.min(FITS, long) * 0.5 : 1.2 + long * 0.55;
  return Math.max(3.6, far);
}
/** How far away the golem stands: a ship needs room to come up in, and dark glass goes on behind whoever it is for. */
export const farFor = ({ element, tall = 6, field, thing }: Pick<Spell, "element" | "tall" | "field" | "thing">) => (element === "ghost" ? 8 + tall * 1.5 : field ? fieldFar(field) : thing ? 8 + reachOf(thing) * (thing.goes === "drive" ? 1.6 : 1) + thing.size[1] * 0.25 : 9);

/** A field that is no longer than the ground, and doesn't stand for long. The rest of its measures stay. */
function fitted<T extends Pick<Spell, "field">>(part: T): T {
  if (!part.field) return part;
  const { field } = part, { outline = "line" } = field, long = Math.min(outline === "line" || outline === "path" ? FITS : 2 * FITS, field.long);
  return { ...part, field: { ...field, long, stays: Math.min(outline === "path" ? 5 : 3.4, field.stays) } };
}
/** What of a spell plays here: all but dark glass, which stands in the world while it's changed. */
export function shownHere(spell: Spell): Spell {
  const [first, ...others] = partsOf(spell).filter(({ element, field }) => !field || element !== "dark");
  return first ? { ...fitted(first), more: others.length || spell.more ? others.map(fitted) : undefined } : spell;
}
/** All of a spell, with fields that are no longer than the ground. */
export const allHere = (spell: Spell): Spell => ({ ...fitted(spell), more: spell.more?.map(fitted) });
/** Whether it takes the player somewhere. Then it lands nearer, so that both ends can be seen. */
const hops = (spell: Spell) => partsOf(spell).some(({ does }) => does?.some(({ what }) => what === "jump"));
/** The room that its largest part needs. */
const room = (spell: Spell) => Math.max(...partsOf(spell).map(farFor));
const kinds = (spell: Spell) => partsOf(spell).map(({ element, thing, field }) => element + (field ? field.outline ?? "line" : "") + (thing ? JSON.stringify([thing.body, thing.shown]) : "")).join() + hops(spell);

/** Casts one spell again and again, without drawing anything. A change shows at once, also in what flies already. */
export class Round {
  readonly game: GameWorld;
  readonly fight: Fight;
  readonly far: number;
  /** The spell as it is cast here. The fight reads it from this list. */
  private mine: Spell[];
  private rest = SOON;
  private player: PlayerState = { x: 0, y: 0, z: 0, on: null };
  private look: Look;
  private walks: boolean;
  /** Metres since the cast. */
  private went = 0;

  constructor(private spell: Spell) {
    const quiet = () => {};
    this.far = room(spell);
    this.walks = partsOf(spell).some(({ field }) => field?.outline === "path");
    this.game = new GameWorld([golem(this.far)], { say: quiet, items: quiet, win: quiet, sendPlayer: quiet, trouble: quiet });
    this.mine = [this.copy()];
    this.fight = new Fight(this.game, this.mine, { height: () => 0, open: () => true, way: () => null }, quiet);
    // Eyes on its middle, so that a spell for a spot on the ground lands at its feet.
    const spot = hops(spell) ? HOPS : this.far, down = 1.6 / spot, length = Math.hypot(1, down);
    this.look = { from: [0, 1.6, 0], way: [0, -down / length, -1 / length] };
  }

  /** Always in reach and always ready, whatever it says. */
  private copy = (): Spell => {
    const mine = <T extends SpellPart>(part: T): T => ({ ...part, does: part.does?.map((effect) => (effect.what === "summon" ? { ...effect, lasts: Math.min(HELPS, effect.lasts || HELPS) } : effect)) });
    return { ...mine(this.spell), more: this.spell.more?.map(mine), id: "practice", key: "q", reach: 150, cooldown: 0 };
  };

  /** Whether a changed spell can go on here. Another kind, another model, or a much larger one needs a new place. */
  fits(spell: Spell) { return kinds(spell) === kinds(this.spell) && Math.abs(room(spell) - this.far) < 3; }

  show(spell: Spell) {
    const changed = spell !== this.spell;
    this.spell = spell;
    const parts = partsOf(spell);
    for (const { spell: thrown, part } of this.fight.casts) { thrown.look = parts[part]?.look; thrown.color = parts[part]?.color; }
    if (changed) this.rest = Math.min(this.rest, SOON);
  }

  /** Begins again now, or as soon as the last one is over. */
  again() { this.rest = 0; }

  /** Whoever leaves a path behind walks past the golem, a little to the left and to the right. */
  private walk(delta: number) {
    const { player, fight: { fields: [field] }, far } = this;
    if (!this.walks || !field) { player.x = player.z = 0; return; }
    this.went = Math.min(far * 2, this.went + delta * 4.2);
    player.z = -this.went;
    player.x = Math.sin(this.went / far * Math.PI) * 1.9;
  }

  step(delta: number) {
    const { fight, game, player } = this;
    this.walk(delta);
    game.update(delta, player);
    fight.update(delta, player, this.look);
    if (fight.casts.length || fight.fields.length || fight.allies.length) return;
    if ((this.rest -= delta) > 0) return;
    const [{ foe }] = fight.foes, [x, , z] = foe.home.position;
    // Every cast finds the golem as the first one did, so two looks can be compared.
    foe.health = foe.full;
    foe.chill = foe.frozen = foe.burning = foe.burnt = foe.charred = foe.stunned = foe.reels = foe.sleeps = foe.push.x = foe.push.z = 0;
    foe.x = x; foe.z = z;
    this.mine[0] = this.copy();
    fight.waits.clear();
    this.rest = RESTS;
    this.went = 0;
    fight.cast("q", this.look);
  }
}

/** An enemy that goes for somebody nobody can see, again and again: now here, now there. */
export class Duel {
  readonly game: GameWorld;
  readonly fight: Fight;
  /** It stays around the middle of the ground. */
  readonly far = 0;
  /** How far from the middle it gets to either side, and how tall it is. */
  readonly wide: number;
  readonly tall: number;
  /** How far over the ground it flies. */
  readonly high: number;
  private player: PlayerState;
  /** How far beside the middle whoever it goes for stands. */
  private away: number;
  private look: Look = { from: [0, 1.6, 0], way: [0, 0, -1] };
  private blind: boolean;
  private time = 0;
  private done = 0;
  private since = 0;

  constructor(thing: SceneObject) {
    const quiet = () => {}, foe = thing.parts?.foe ?? {}, [, tall] = thing.size, afar = (foe.attacks ?? []).some(({ how }) => how === "throw" || how === "cast");
    this.tall = tall;
    this.blind = foe.notice === 0;
    // There is less room here than in a world, so it keeps a shorter distance.
    const keeps = foe.keeps ? Math.min(foe.keeps, 3.3) : undefined;
    this.wide = keeps ?? Math.max(afar ? 2.8 : 2, tall * 0.7);
    this.high = foe.moves === "fly" ? 2 : 0;
    const here: SceneObject = { ...thing, id: "practice-foe", position: [keeps ? 0.5 : -this.wide, 0, keeps ? -keeps : -0.4], rotation_y: keeps ? 0 : Math.PI / 2, parts: { foe: { ...foe, keeps, strength: 1, notice: this.blind ? 0 : 60, hears: this.blind ? 60 : foe.hears } } };
    this.game = new GameWorld([here], { say: quiet, items: quiet, win: quiet, sendPlayer: quiet, trouble: quiet });
    this.fight = new Fight(this.game, [], { height: () => 0, open: () => true, way: () => null }, quiet);
    // One that strikes from near walks to either side for it, and stops short of whoever it can't be seen to hit.
    this.away = this.wide + (afar ? 0 : this.fight.foes[0].foe.close - 0.3);
    this.player = { x: keeps ? 0 : this.away, y: 0, z: 0, on: null };
  }

  step(delta: number) {
    const { fight, game, player } = this, [{ foe }] = fight.foes;
    this.time += delta;
    this.since += delta;
    // After two attacks, whoever it is after stands on the other side.
    if (!foe.keeps && foe.doing !== "strike" && (foe.attacked - this.done >= 2 && !fight.casts.length && !fight.stones.length || this.since > 11)) {
      player.x = -player.x;
      this.done = foe.attacked;
      this.since = 0;
    }
    // A blind one only hears steps.
    if (this.blind) player.z = Math.sin(this.time * 1.6) * 0.7;
    fight.player.health = 100;
    game.update(delta, player);
    fight.update(delta, player, this.look);
  }
}

/** Old flagstones that lie in the grass of a yard, and fade into the evening further out. */
function yard(): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ color: 0x8d857c, roughness: 0.92 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vYard;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vYard = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = `varying vec3 vYard;
      float yardHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float yardNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(yardHash(i), yardHash(i + vec2(1, 0)), f.x), mix(yardHash(i + vec2(0, 1)), yardHash(i + 1.0), f.x), f.y); }
      /** How far a point is from the edge of its stone, and which stone that is. */
      vec3 yardStone(vec2 p) {
        vec2 i = floor(p), f = fract(p), at = vec2(0.0), to = vec2(0.0);
        float least = 9.0, edge = 9.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + 0.5 + 0.40 * (vec2(yardHash(i + g), yardHash(i + g + 57.0)) - 0.5) * 2.0 - f; if (dot(r, r) < least) { least = dot(r, r); at = g; to = r; } }
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 g = at + vec2(x, y), r = g + 0.5 + 0.40 * (vec2(yardHash(i + g), yardHash(i + g + 57.0)) - 0.5) * 2.0 - f; if (dot(r - to, r - to) > 1e-4) edge = min(edge, dot(0.5 * (r + to), normalize(r - to))); }
        return vec3(edge, i + at);
      }
      float yardUp(vec2 p) {
        vec3 stone = yardStone(p / 1.35 + 0.05 * yardNoise(p * 2.1));
        float ragged = stone.x + 0.05 * (yardNoise(p * 7.0) - 0.5);
        return smoothstep(0.02, 0.10, ragged) * (0.035 + 0.012 * yardHash(stone.yz)) + 0.006 * yardNoise(p * 9.0) + 0.003 * yardNoise(p * 31.0);
      }\n` + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 yardAt = yardStone(vYard.xz / 1.35 + 0.05 * yardNoise(vYard.xz * 2.1));
        float yardOn = smoothstep(0.02, 0.10, yardAt.x + 0.05 * (yardNoise(vYard.xz * 7.0) - 0.5)), yardWorn = yardNoise(vYard.xz * 0.9) * 0.5 + yardNoise(vYard.xz * 5.3) * 0.3 + yardNoise(vYard.xz * 23.0) * 0.2;
        vec3 yardMoss = vec3(0.075, 0.085, 0.045) * (0.7 + 0.6 * yardNoise(vYard.xz * 19.0));
        diffuseColor.rgb = mix(yardMoss, diffuseColor.rgb * (0.62 + 0.36 * yardHash(yardAt.yz + 9.0)) * (0.72 + 0.5 * yardWorn), yardOn * (1.0 - 0.55 * smoothstep(0.58, 0.8, yardWorn)));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          float yardAway = length(vViewPosition), yardStep = 0.012 + yardAway * 0.0015, here = yardUp(vYard.xz);
          vec3 yardWay = normalize(vec3(here - yardUp(vYard.xz + vec2(yardStep, 0.0)), yardStep, here - yardUp(vYard.xz + vec2(0.0, yardStep))));
          normal = normalize(mix(normal, (viewMatrix * vec4(yardWay, 0.0)).xyz, 0.75 * exp(-yardAway * 0.03)));
        }`);
  };
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(150, 64).rotateX(-Math.PI / 2), material);
  mesh.receiveShadow = true;
  return mesh;
}

/** The evening sky as a ball around everything. */
function sky(): THREE.Mesh {
  const ball = new THREE.SphereGeometry(180, 48, 32), at = ball.getAttribute("position"), colours = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const ray = new THREE.Vector3().fromBufferAttribute(at, i).normalize();
    colours.set(skyColour(EVENING, [ray.x, ray.y, ray.z]).map((part) => part * EVENING.skyIntensity), i * 3);
  }
  ball.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
}

const LEFT_BACK = new THREE.Vector3(), AIR = new THREE.Vector2(0.4, 0.2);

/** One spell on the ground with a golem, or one enemy, with effects of their own, and where they are seen from. */
class Booth {
  readonly round: Round | Duel;
  readonly foes: Foes;
  readonly magic: Magic;
  readonly stands = new THREE.Vector3();
  readonly aims = new THREE.Vector3();
  /** The body of an enemy that has none for fighting. */
  doll: Doll | null = null;
  /** Nothing is cast before its model is here. */
  waits = false;
  /** Settles once everything that is shown here came, or couldn't. */
  readonly ready: Promise<void>;

  constructor(what: Spell | SceneObject, quality: Quality, camera: THREE.PerspectiveCamera, models: Models | null, trouble: (text: string) => void) {
    const ground = () => 0;
    if ("position" in what) {
      const { wide, tall, high, fight } = this.round = new Duel(what), away = Math.max((tall + high) * 0.78, (wide + tall * 0.3) / 1.3) / Math.tan(THREE.MathUtils.degToRad(21));
      this.foes = new Foes(fight, quality.level === "low", ground, trouble);
      this.magic = new Magic(quality, camera, this.foes, ground);
      this.stands.set(away * 0.24, 0.5 + tall * 0.62, away);
      this.aims.set(0, (tall + high) * 0.5, 0);
      this.ready = this.foes.ready;
      return;
    }
    const spell = what, round = this.round = new Round(spell), { far } = round, parts = partsOf(spell), high = Math.max(TALL, ...parts.map(({ element, tall = 6, field, thing }) => (element === "ghost" ? tall : thing ? thing.size[1] + (thing.goes === "fall" ? 3 : 0) : field?.high ?? 0)));
    this.foes = new Foes(round.fight, quality.level === "low", ground, trouble);
    this.magic = new Magic(quality, camera, this.foes, ground, models);
    this.waits = parts.some(({ thing }) => thing);
    this.ready = Promise.all([this.foes.ready, this.magic.expect([spell]).then(() => { this.waits = false; })]).then(() => undefined);
    // From behind the one who casts, a little to the right, so that a trail is seen from its side. All of a field is seen from further up.
    const space = parts.find(({ field }) => field)?.field;
    if (space) {
      const { long, outline = "line", at } = space, runs = outline === "line" || outline === "cone" || outline === "path", size = Math.max(runs ? Math.min(FITS, long) : long, high), middle = runs ? size * 0.5 : at === "aim" ? far : outline === "wall" ? 5 : 0;
      this.stands.set(size * 0.58 + 3.5, 2.4 + high * 0.55 + size * 0.24, size * 0.58 + 4 - middle);
      this.aims.set(0, high * 0.32, -middle);
    } else {
      this.stands.set(far * 0.62, 1.2 + high * 0.42, far * 0.42);
      this.aims.set(-far * 0.03, high * 0.46, -far * 0.62);
    }
  }

  /** Gives the enemy this body. */
  dress(model: Brought) {
    const [{ live, foe }] = this.round.fight.foes;
    this.doll = new Doll(model, live, foe);
    this.doll.update(0);
    this.foes.add(this.doll);
  }

  dispose() {
    this.doll?.dispose();
    this.magic.dispose();
    this.foes.dispose();
  }
}

/** What an enemy looks like, apart from where it stands and what it does. */
const looksOf = ({ kind, prop_kind, size, color, accent, emissive, asset, material, roof_material, person, foliage }: SceneObject) =>
  JSON.stringify([kind, prop_kind, size, color, accent, emissive, asset, material, roof_material, person, foliage]);

/** A practice ground of its own, where a spell is cast at a golem again and again. It draws itself until it is thrown away. */
export class Practice {
  readonly canvas = document.createElement("canvas");
  /** Hears what happens, or null for silence. */
  hear: ((happened: readonly Happening[], thuds: readonly Thud[], ear: { x: number; z: number; yaw: number }) => void) | null = null;
  /** While it waits, everything stands still. */
  paused = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1.6, 0.1, 400);
  private finish: Finish | null;
  private sun = new THREE.DirectionalLight(new THREE.Color(...EVENING.light), EVENING.lightIntensity);
  private booth: Booth | null = null;
  /** The enemy that is shown, and the model that was brought for it. */
  private enemy = "";
  private model: { looks: string; brought: Promise<Brought> } | null = null;
  /** The one that stands on the ground right now. */
  private on: Booth | null = null;
  private frame = 0;
  private last = 0;
  private seen = true;
  private sizes: ResizeObserver | null = null;
  private views: IntersectionObserver | null = null;
  private models: Models | null;

  /** `file` gives the model of something that a spell sends. Without `runs`, somebody else says when to draw. */
  constructor(private quality: Quality, private trouble: (text: string) => void, file: ((thing: SceneObject) => Promise<Blob>) | null = null, runs = true) {
    this.models = file && new Models(file);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: quality.antialias && !quality.contactSamples });
    const { renderer, scene, sun, camera } = this;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EVENING.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio, 1.5));
    const ball = sky(), maker = new THREE.PMREMGenerator(renderer), above = new THREE.Scene();
    above.add(ball);
    scene.environment = maker.fromScene(above, 0.02, 0.1, 400).texture;
    maker.dispose();
    // The ground ends in the colour of the sky behind it, so nobody sees where it does.
    scene.fog = new THREE.FogExp2(new THREE.Color(...skyColour(EVENING, [-0.45, 0.01, -0.89])).multiplyScalar(EVENING.skyIntensity), 0.02);
    sun.position.set(...EVENING.lightDirection).multiplyScalar(40);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(1024);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 90 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    scene.add(ball, yard(), sun, sun.target);
    this.finish = quality.contactSamples ? new Finish(renderer, scene, camera, quality.contactSamples, null) : null;
    if (!runs) return;
    if (typeof ResizeObserver === "function") (this.sizes = new ResizeObserver(() => this.fit())).observe(this.canvas);
    if (typeof IntersectionObserver === "function") (this.views = new IntersectionObserver((all) => { this.seen = all[all.length - 1].isIntersecting; })).observe(this.canvas);
    this.frame = requestAnimationFrame(this.run);
  }

  /** The spell as it is now, also while a slider moves. */
  show(whole: Spell) {
    const spell = shownHere(whole), before = this.booth?.round;
    if (before instanceof Round && before.fits(spell)) return before.show(spell);
    if (this.booth) this.close(this.booth);
    this.booth = this.open(spell);
    (this.booth.round as Round).show(spell);
  }

  /** An enemy as it is now. `file` gives the model of one whose body isn't made for fighting. */
  fight(thing: SceneObject, file: (thing: SceneObject) => Promise<Blob>) {
    const now = JSON.stringify([looksOf(thing), thing.parts?.foe]);
    if (now === this.enemy) return;
    this.enemy = now;
    if (this.booth) this.close(this.booth);
    const booth = this.booth = this.open(thing);
    if (madeOf(thing)) return;
    const looks = looksOf(thing);
    if (this.model?.looks !== looks) {
      this.drop();
      this.model = { looks, brought: file(thing).then(bring) };
    }
    this.model!.brought.then((brought) => { if (this.booth === booth) booth.dress(brought); })
      .catch((reason) => { if (this.booth === booth) this.trouble(`It can't be shown here: ${reason instanceof Error ? reason.message : String(reason)} Try it in Play.`); });
  }

  private drop() {
    void this.model?.brought.then(letGo).catch(() => {});
    this.model = null;
  }

  again() { if (this.booth?.round instanceof Round) this.booth.round.again(); }

  /** A place for one more spell, or for an enemy. Whoever opens it closes it. */
  open(what: Spell | SceneObject): Booth { return new Booth(what, this.quality, this.camera, this.models, this.trouble); }

  close(booth: Booth) {
    if (this.on === booth) this.put(null);
    booth.dispose();
  }

  /** Puts another golem with its effects on the ground. */
  private put(booth: Booth | null) {
    if (this.on === booth) return;
    this.on?.foes.removeFromParent();
    this.on?.magic.scene.removeFromParent();
    this.on?.magic.solid.removeFromParent();
    this.on = booth;
    this.finish?.show(booth?.magic.pass ?? null);
    if (!booth) return;
    this.scene.add(booth.foes, booth.magic.solid);
    if (!booth.magic.pass) this.scene.add(booth.magic.scene);
    this.sun.target.position.set(0, 0, -booth.round.far * 0.6);
    this.sun.position.set(...EVENING.lightDirection).multiplyScalar(40).add(this.sun.target.position);
  }

  private fit() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width && height) this.size(width, height);
  }

  size(width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.finish?.setSize(width, height, this.renderer.getPixelRatio());
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private run = (now: number) => {
    this.frame = requestAnimationFrame(this.run);
    const delta = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.seen && !document.hidden) this.draw(this.paused ? 0 : delta);
  };

  /** One picture, `delta` seconds after the last one. */
  draw(delta: number, booth: Booth | null = this.booth) {
    const { camera, scene } = this;
    if (!booth) return;
    this.put(booth);
    const { round, foes, magic } = booth;
    if (delta > 0 && !booth.waits) round.step(delta);
    camera.position.copy(booth.stands).add(LEFT_BACK.copy(magic.jolt));
    camera.lookAt(booth.aims);
    camera.updateMatrixWorld();
    const thuds = foes.update(delta, camera.position);
    booth.doll?.update(delta);
    magic.update(delta, round.fight, thuds, camera, EVENING, scene.environment, AIR);
    if (delta > 0) this.hear?.(round.fight.happened, thuds, { x: camera.position.x, z: camera.position.z, yaw: Math.atan2(camera.position.x - booth.aims.x, camera.position.z - booth.aims.z) });
    if (this.finish) this.finish.render(EVENING.night); else this.renderer.render(scene, camera);
  }

  /** The golem and what is sent at it are here, or couldn't come. */
  get ready() { return this.booth?.ready ?? Promise.resolve(); }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.sizes?.disconnect();
    this.views?.disconnect();
    if (this.booth) this.close(this.booth);
    this.booth = null;
    this.drop();
    this.models?.dispose();
    this.finish?.dispose();
    this.scene.environment?.dispose();
    this.scene.traverse((part) => { if (part instanceof THREE.Mesh) { part.geometry.dispose(); (part.material as THREE.Material).dispose(); } });
    this.renderer.dispose();
    // A page may only have a few of these, so it's given back now instead of whenever memory runs low.
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
