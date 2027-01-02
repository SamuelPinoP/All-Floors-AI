import type { Spell } from "../../engine/spells";
import type { SceneObject } from "../../types";
import { chooseQuality } from "../quality";
import { allHere, Practice } from "./practice";

type Booth = ReturnType<Practice["open"]>;
/** Whether this moment says most about a spell, for whoever asked for pictures that don't move: half of it has landed, or its glass stands. An enemy is about to attack. */
function tells({ round: { fight: { casts, fields, foes }, far } }: Booth): boolean {
  if (!far) return foes[0].foe.doing === "strike" && foes[0].foe.since > 0.45;
  const [first] = casts;
  return first?.bolts.length ? first.bolts.filter(({ state }) => state === "landed").length * 2 >= first.bolts.length : (fields[0]?.age ?? 0) > 1.6;
}
interface Shown { page: HTMLCanvasElement; booth: Booth; last: number; here: boolean; told: boolean }

/** Several spells or enemies side by side, each cast or fighting again and again. One renderer draws them in turn, because a browser only has room for a few. */
export class Reel {
  private ground: Practice;
  private shown: Shown[] = [];
  private frame = 0;
  private next = 0;
  private wide = 0;
  private tall = 0;
  /** How many of them are drawn in one picture of the screen. */
  private each: number;

  /** `file` gives the model of something that a spell sends. */
  constructor(private still: boolean, trouble: (text: string) => void, file: ((thing: SceneObject) => Promise<Blob>) | null = null) {
    const quality = chooseQuality();
    // They are small, so even a slow card can draw them with all their dots.
    this.ground = new Practice({ ...quality, pixelRatio: Math.max(1, quality.pixelRatio) }, trouble, file, false);
    this.each = quality.level === "low" ? 1 : 2;
  }

  /** Begins to show a spell or an enemy on a page, until what comes back is called. */
  show(what: Spell | SceneObject, page: HTMLCanvasElement): () => void {
    const whole = "position" in what ? what : allHere(what), one: Shown = { page, booth: this.ground.open(whole), last: 0, here: false, told: false };
    void one.booth.ready.then(() => { one.here = true; });
    this.shown.push(one);
    this.frame ||= requestAnimationFrame(this.run);
    return () => {
      this.shown = this.shown.filter((each) => each !== one);
      this.ground.close(one.booth);
    };
  }

  private run = (now: number) => {
    this.frame = this.shown.length ? requestAnimationFrame(this.run) : 0;
    if (document.hidden) return;
    for (let i = 0; i < Math.min(this.each, this.shown.length); i++) this.picture(this.shown[this.next++ % this.shown.length], now);
  };

  private picture(one: Shown, now: number) {
    const { page, booth } = one, width = page.clientWidth, height = page.clientHeight;
    if (!width || !height || (this.still && (one.told || !one.here))) return;
    if (width !== this.wide || height !== this.tall) this.ground.size(this.wide = width, this.tall = height);
    if (this.still) for (let t = 0; t < 5 && !(t > 0.5 && tells(booth)); t += 0.04) this.ground.draw(0.04, booth);
    else this.ground.draw(one.last ? Math.min(0.05, (now - one.last) / 1000) : 0, booth);
    one.told = true;
    one.last = now;
    if (page.width !== this.ground.canvas.width || page.height !== this.ground.canvas.height) { page.width = this.ground.canvas.width; page.height = this.ground.canvas.height; }
    page.getContext("2d")?.drawImage(this.ground.canvas, 0, 0);
    page.dataset.ready = "";
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    for (const { booth } of this.shown) this.ground.close(booth);
    this.shown = [];
    this.ground.dispose();
  }
}
