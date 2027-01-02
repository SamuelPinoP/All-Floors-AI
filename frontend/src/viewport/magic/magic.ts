import * as THREE from "three";
import type { Fight } from "../../engine/fight";
import type { Foe } from "../../engine/foes";
import type { Quality } from "../quality";
import type { SkyState } from "../skyModel";
import { PLAIN_LOOK, type Spell, type SpellLook } from "../../engine/spells";
import { Dark } from "./dark";
import { dyed, dyeOf, PLAIN, type Dye } from "./dye";
import { Earth, type Thud } from "./earth";
import { Fire } from "./fire";
import { Ghost } from "./ghost";
import { Ice } from "./ice";
import { around, takeLight, type Around } from "./light";
import { Lightning } from "./lightning";
import { Marks } from "./marks";
import { Spaces } from "./spaces";
import { Stone } from "./stone";
import type { Models } from "./models";
import { Motes } from "./motes";
import { EffectsPass } from "./pass";
import { Things } from "./things";
import { Touches } from "./touches";
import { Trails } from "./trails";

/** Where enemies' bodies are, for what sticks in them. */
export interface Bodies { boneAt(foe: Foe, at: THREE.Vector3): THREE.Object3D | null }

/** The two lights that spells may use. The pass lays them over the picture of the world, so no shader of the world has to know them. */
export class SpellLights {
  /** Eyes open wide at night, so the same light seems much brighter then. */
  bright = 1;
  /** What the spell that asks for light now is dyed in, and how much light it throws. */
  dye: Dye = PLAIN;
  share = 1;
  private power = [0, 0];

  constructor(private around: Around) {}

  /** Both go out before each frame, and the strongest that asks for one gets it. */
  clear() { for (const k of [0, 1]) { this.power[k] = 0; this.around.glowLight.value[k].setScalar(0); } }

  /** `power` 1 is about as bright as a street lamp close by. */
  set(index: number, at: THREE.Vector3, colour: THREE.Color, power: number) {
    power *= this.share;
    if (power <= this.power[index]) return;
    this.power[index] = power;
    this.around.glowAt.value[index].copy(at);
    this.around.glowLight.value[index].copy(dyed(colour, this.dye)).multiplyScalar(power * 1.5 * this.bright);
  }
}

/** What every kind of spell draws with. */
export interface Stage {
  group: THREE.Object3D;
  around: Around;
  /** Whether effects can see the picture of the world behind them. */
  pictured: boolean;
  /** How much of everything there may be, from 0 to 1. */
  share: number;
  motes: Motes;
  trails: Trails;
  marks: Marks | null;
  lights: SpellLights;
  bodies: Bodies;
  height(x: number, z: number): number;
  /** Everything that is drawn from now on belongs to this spell, and looks the way it does. Null is the way each kind looks by itself. */
  wear(spell: Pick<Spell, "element" | "look"> | null): SpellLook;
  /** What its light is dyed in. */
  readonly dye: Dye;
  /** Shakes the view, more the closer it is. */
  shake(amount: number, at: THREE.Vector3): void;
}

const SHARE = { low: 0.15, medium: 0.55, high: 1, ultra: 1 } as const;

/** Everything that spells show while a world is played. */
export class Magic {
  /** Drawn by `pass`, over the finished picture; or part of the world itself when there is no such pass. */
  readonly scene = new THREE.Scene();
  /** What is as solid as the world and belongs into it: it has shadows, and the sun lights it. */
  readonly solid = new THREE.Group();
  readonly pass: EffectsPass | null;
  readonly lights: SpellLights;
  /** How far the view is pushed now, in metres. */
  readonly jolt = new THREE.Vector3();
  private around = around();
  private stage: Stage;
  private ice: Ice;
  private fire: Fire;
  private lightning: Lightning;
  private dark: Dark;
  private spaces: Spaces;
  private ghost: Ghost;
  private earth: Earth;
  private stone: Stone;
  private things: Things;
  private touches: Touches;
  private eye = new THREE.Vector3();
  private wind = new THREE.Vector3();
  private shaken = 0;
  private calm: boolean;

  /** `models` brings what spells send that they don't make themselves. */
  constructor(quality: Quality, camera: THREE.PerspectiveCamera, bodies: Bodies, height: (x: number, z: number) => number, models: Models | null = null) {
    const pictured = quality.contactSamples > 0, share = SHARE[quality.level], { around: light, scene } = this;
    this.pass = pictured ? new EffectsPass(camera, scene, light) : null;
    this.lights = new SpellLights(light);
    this.calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motes = new Motes(Math.round(300 + 1100 * share), light, pictured), trails = new Trails(48, light, pictured), marks = pictured ? new Marks(light) : null;
    scene.add(motes, trails, ...(marks ? [marks] : []));
    const wear = (spell: Pick<Spell, "element" | "look"> | null) => {
      const look = spell?.look ?? PLAIN_LOOK;
      motes.dye = trails.dye = this.lights.dye = spell ? dyeOf(spell) : PLAIN;
      if (marks) marks.dye = motes.dye;
      trails.share = look.trail;
      this.lights.share = look.light;
      return look;
    };
    this.stage = { group: scene, around: light, pictured, share, motes, trails, marks, lights: this.lights, bodies, height, wear, get dye() { return motes.dye; }, shake: (amount, at) => { this.shaken = Math.min(1, this.shaken + amount / (1 + (at.distanceTo(this.eye) / 9) ** 2)); } };
    this.ice = new Ice(this.stage);
    this.fire = new Fire(this.stage);
    this.lightning = new Lightning(this.stage);
    this.dark = new Dark(this.stage);
    this.spaces = new Spaces(this.stage);
    this.ghost = new Ghost(this.stage);
    this.earth = new Earth(this.stage);
    this.stone = new Stone(this.stage, this.earth);
    this.things = new Things(this.stage, this.earth, models);
    this.solid.add(this.stone.group, this.things.group);
    this.touches = new Touches(this.stage);
  }

  /** Whether there is anything to see. */
  get active() { return this.ice.busy || this.fire.busy || this.lightning.busy || this.dark.busy || this.spaces.busy || this.ghost.busy || this.stone.busy || this.things.busy || this.touches.busy || this.stage.motes.all.length > 0 || this.stage.trails.busy || Boolean(this.stage.marks?.visible); }

  /** Brings the models that these spells send, so that they are there when they are cast. */
  expect(spells: readonly Spell[]): Promise<void> { return this.things.expect(spells); }

  /** One frame, after the fight has moved. */
  update(delta: number, fight: Fight, thuds: readonly Thud[], camera: THREE.Camera, sky: SkyState, picture: THREE.Texture | null, wind: THREE.Vector2) {
    const { around: light, stage } = this;
    this.eye.copy(camera.position);
    light.time.value += delta;
    this.lights.bright = 1 - 0.86 * sky.night;
    takeLight(light, sky, picture);
    // While the game waits, the last step would happen again in every frame.
    if (delta > 0) {
      for (const event of fight.happened) {
        const cast = "cast" in event ? event.cast : null, kind = cast?.spell.element;
        stage.wear(cast?.spell ?? null);
        if (!kind || kind === "ice") this.ice.happen(event);
        else if (kind === "fire") this.fire.happen(event);
        else if (kind === "lightning") this.lightning.happen(event, cast);
        else if (kind === "stone") this.stone.happen(event);
        else if (kind === "thing") this.things.happen(event, cast);
        if ("field" in event) stage.wear({ element: event.field.of ?? "dark", look: event.field.look });
        this.dark.happen(event);
        if ("field" in event) this.spaces.happen(event);
        this.ghost.happen(event, cast);
        this.earth.happen(event);
        if (event.what === "touches" || event.what === "comes" || event.what === "goes" || event.what === "jumps") { stage.wear(null); this.touches.happen(event, fight.feet); }
      }
      stage.wear(null);
      for (const thud of thuds) this.earth.thud(thud);
    }
    const foes = fight.foes.map(({ foe }) => foe);
    this.lights.clear();
    light.flare.value.setScalar(0);
    this.ice.update(delta, fight.casts);
    this.fire.update(delta, fight.casts, foes, this.eye);
    this.lightning.update(delta, fight.casts, foes, this.calm);
    stage.wear(null);
    this.dark.update(delta, fight.fields.filter(({ of = "dark" }) => of === "dark"), foes, this.eye);
    this.spaces.update(delta, fight.fields, this.eye);
    this.ghost.update(delta, fight.casts);
    this.stone.update(delta, fight.casts);
    this.things.update(delta, fight.casts, this.eye);
    stage.wear(null);
    this.touches.update(delta, fight, this.eye);
    this.wind.set(wind.x * 0.5, 0.02, wind.y * 0.5);
    stage.motes.update(delta, this.eye, this.wind);
    stage.trails.update(delta, this.eye);
    stage.marks?.update(delta);
    this.shaken *= Math.exp(-delta * 5.5);
    const t = light.time.value * 31, far = this.calm ? 0 : this.shaken * 0.11;
    this.jolt.set(Math.sin(t * 1.1) + Math.sin(t * 2.3 + 1) * 0.5, Math.sin(t * 1.7 + 2) + Math.sin(t * 2.9) * 0.5, Math.sin(t * 1.3 + 4)).multiplyScalar(far);
    if (this.pass) this.pass.enabled = this.active;
  }

  dispose() {
    this.ice.dispose();
    this.fire.dispose();
    this.lightning.dispose();
    this.dark.dispose();
    this.spaces.dispose();
    this.ghost.dispose();
    this.stone.dispose();
    this.things.dispose();
    this.touches.dispose();
    this.stage.motes.dispose();
    this.stage.trails.dispose();
    this.stage.marks?.dispose();
    this.pass?.dispose();
    this.scene.removeFromParent();
    this.solid.removeFromParent();
  }
}
