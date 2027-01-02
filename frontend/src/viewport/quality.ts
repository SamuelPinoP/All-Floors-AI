import type { BounceDetail } from "./bounce/bounce";
import type { CloudDetail } from "./clouds";

/** How much work the viewport may do per frame. Software renderers and weak GPUs get less. */
export type QualityLevel = "low" | "medium" | "high" | "ultra";

export interface Quality {
  level: QualityLevel;
  pixelRatio: number;
  /** Smooth edges when drawing straight to the screen. */
  antialias: boolean;
  shadowSize: number;
  /** Shadow maps for the sun, each covering a wider area than the one before. */
  shadowLayers: number;
  /** Samples per pixel of contact shading, or 0 to draw straight to the screen. */
  contactSamples: number;
  /** Steps along each line of sight that look for light and mist in the air (air.ts), or 0 for plain haze. */
  airSteps: number;
  /** How finely clouds are drawn, or null for a flat layer of them. */
  clouds: CloudDetail | null;
  /** The box around the viewer in which light bounces (bounce/bounce.ts), or null for even shade. */
  bounce: BounceDetail | null;
  /** Pixels per side of each generated ground surface. */
  surfaceSize: number;
  /** Side-projected rock and a second, larger scale that hides tiling. */
  detailedGround: boolean;
  /** Gap between points in the hills around the terrain, in terrain sizes. */
  horizonSpacing: number;
  /** How thickly grass, flowers and stones cover the ground, and how far out, both next to 1. */
  coverDensity: number;
  coverReach: number;
  /** Metres within which trees have all their leaves, and most of them. */
  treeReach: [number, number];
  /** Trees beyond that are pictures of themselves: how many dots at most each side gets, and how many megabytes all may take. Null draws them with a few large leaves. */
  farPictures: [number, number] | null;
  /** Within how many metres leaves have a shape of their own, and on how many sprigs at most. */
  closeLeaves: [number, number];
  /** How near a trunk has to be, in metres, for its bark to stand out at its edges. */
  barkReach: number;
  /** Trees on the hills around the terrain. */
  sceneryTrees: number;
  /** Pixels per side of the leaf pictures. */
  leafSize: number;
  /** How finely people nearby are made, and how many metres away that ends. */
  figureDetail: "near" | "middle";
  figureReach: number;
  /** 0 leaves out small parts of buildings, 2 draws them all. */
  buildingDetail: 0 | 1 | 2;
  /** Spots along each side of the map of the street lamps' light. */
  lampCells: number;
  /** Size of the picture that water mirrors, next to the screen, or 0 for none. */
  mirror: number;
}

const LEVELS: Record<QualityLevel, Omit<Quality, "level">> = {
  low: { pixelRatio: 0.7, antialias: false, shadowSize: 1024, shadowLayers: 1, contactSamples: 0, airSteps: 0, clouds: null, bounce: null, surfaceSize: 256, detailedGround: false, horizonSpacing: 0.3, coverDensity: 0.14, coverReach: 0.6, treeReach: [0, 30], farPictures: null, closeLeaves: [0, 0], barkReach: 0, sceneryTrees: 150, leafSize: 256, figureDetail: "middle", figureReach: 7, buildingDetail: 0, lampCells: 256, mirror: 0 },
  medium: { pixelRatio: 1.25, antialias: true, shadowSize: 2048, shadowLayers: 2, contactSamples: 7, airSteps: 10, clouds: { picture: [1536, 384], steps: 72, noise: 64, shade: 256 }, bounce: null, surfaceSize: 512, detailedGround: true, horizonSpacing: 0.13, coverDensity: 0.5, coverReach: 0.8, treeReach: [32, 110], farPictures: [96, 60], closeLeaves: [6, 260], barkReach: 8, sceneryTrees: 10000, leafSize: 512, figureDetail: "middle", figureReach: 12, buildingDetail: 1, lampCells: 384, mirror: 0.35 },
  high: { pixelRatio: 1.75, antialias: true, shadowSize: 2048, shadowLayers: 3, contactSamples: 12, airSteps: 16, clouds: { picture: [3072, 768], steps: 96, noise: 96, shade: 512 }, bounce: { cells: [112, 48], rays: 48 }, surfaceSize: 1024, detailedGround: true, horizonSpacing: 0.08, coverDensity: 1, coverReach: 1, treeReach: [55, 190], farPictures: [128, 110], closeLeaves: [8, 600], barkReach: 10, sceneryTrees: 22000, leafSize: 1024, figureDetail: "near", figureReach: 16, buildingDetail: 2, lampCells: 512, mirror: 0.5 },
  ultra: { pixelRatio: 2, antialias: true, shadowSize: 4096, shadowLayers: 3, contactSamples: 18, airSteps: 28, clouds: { picture: [4096, 1024], steps: 128, noise: 128, shade: 512 }, bounce: { cells: [160, 64], rays: 72 }, surfaceSize: 1024, detailedGround: true, horizonSpacing: 0.06, coverDensity: 1.5, coverReach: 1.2, treeReach: [90, 320], farPictures: [160, 220], closeLeaves: [11, 1100], barkReach: 13, sceneryTrees: 36000, leafSize: 1024, figureDetail: "near", figureReach: 24, buildingDetail: 2, lampCells: 512, mirror: 0.5 },
};

export const QUALITY_KEY = "p2w-quality";
/** What Automatic settled on after a level turned out too heavy for this PC. */
const SETTLED_KEY = "p2w-quality-auto";

const ORDER: QualityLevel[] = ["low", "medium", "high", "ultra"];
const isLevel = (value: unknown): value is QualityLevel => typeof value === "string" && value in LEVELS;
/** What someone picked: a level, or Automatic. */
export type QualityChoice = QualityLevel | "auto";

export const QUALITY_NAMES: Record<QualityLevel, string> = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra" };

// Storage can be turned off; everything then works as on the first day.
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* The choice lasts until the page closes. */ }
};

export function savedChoice(): QualityChoice {
  const saved = read(QUALITY_KEY);
  return isLevel(saved) ? saved : "auto";
}

export function saveChoice(choice: QualityChoice) {
  write(QUALITY_KEY, choice === "auto" ? null : choice);
  // Picking Automatic again asks for a fresh start.
  write(SETTLED_KEY, null);
}

/** What the browser says about the graphics card that draws. */
export function rendererName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/** The card's name alone: "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A788) Direct3D11 vs_5_0 ps_5_0, D3D11)" is "Intel UHD Graphics". */
export function cardName(renderer: string): string {
  const angle = /^ANGLE \([^,]+, (.+), [^,]+\)$/.exec(renderer)?.[1] ?? renderer;
  return angle.replace(/ \(0x[0-9a-f]+\)| Direct3D.*$|\(R\)|\(TM\)/gi, "").trim();
}

/** Whether a slower card draws the world while the PC has this NVIDIA card too. Laptops often have both. */
export function wrongCard(renderer: string, nvidia: string | null | undefined): boolean {
  return Boolean(renderer) && /nvidia|geforce|rtx/i.test(nvidia ?? "") && !/nvidia|geforce|rtx/i.test(renderer);
}

/** Pick a level from the graphics card's name, as the browser reports it. */
export function levelForRenderer(renderer: string): QualityLevel {
  if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(renderer)) return "low";
  if (/rtx|radeon rx|arc\(tm\) [ab]\d|apple m\d/i.test(renderer)) return "high";
  if (/intel|uhd|iris|vega|mali|adreno/i.test(renderer)) return "medium";
  return "high";
}

export function quality(level: QualityLevel): Quality {
  return { level, ...LEVELS[level] };
}

/** The level this PC gets: the one picked, the one Automatic settled on, or the one that suits its graphics card. */
export function chooseQuality(): Quality {
  const saved = read(QUALITY_KEY);
  if (isLevel(saved)) return quality(saved);
  const settled = read(SETTLED_KEY)?.split("|") ?? [];
  // Asked on a canvas of its own, because edges are smoothed or not from the first frame on.
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return quality("low");
  const name = rendererName(gl);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  // What another card couldn't draw, such as the slower one of a laptop with two, says nothing about this one.
  if (isLevel(settled[0]) && settled[1] === name) return quality(settled[0]);
  return quality(levelForRenderer(name));
}

/** Frames per second under which moving around stops feeling smooth. */
const TOO_SLOW = 24;
/** Slow readings in a row before Automatic does something. One is taken every 0.7 seconds. */
const PATIENCE = 4;
/** The picture may lose this much of its sharpness before the whole level goes down. */
const SOFTEST = 0.6;

/** Watches how fast the world draws, for Automatic: a PC that can't keep up first gets a softer picture, then the level below. */
export class Pace {
  /** Share of the level's sharpness that is left. */
  sharpness = 1;
  private slow = 0;

  /** What to do about a reading: draw softer, go down to a level, or nothing. */
  watch(fps: number, level: QualityLevel, settled: boolean, card = ""): QualityLevel | "softer" | null {
    // A world that is still opening, or a tab in the background, says nothing about this PC.
    if (!settled || fps < 2) { this.slow = 0; return null; }
    this.slow = fps < TOO_SLOW ? this.slow + 1 : 0;
    if (this.slow < PATIENCE || level === "low") return null;
    this.slow = 0;
    if (this.sharpness > SOFTEST + 0.01) {
      this.sharpness = Math.max(SOFTEST, this.sharpness - 0.2);
      return "softer";
    }
    const below = ORDER[ORDER.indexOf(level) - 1];
    write(SETTLED_KEY, `${below}|${card}`);
    this.sharpness = 1;
    return below;
  }
}
