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
  low: { pixelRatio: 0.7, antialias: false, shadowSize: 1024, shadowLayers: 1, contactSamples: 0, surfaceSize: 128, detailedGround: false, horizonSpacing: 0.3, coverDensity: 0.08, coverReach: 0.6, treeReach: [0, 30], sceneryTrees: 150, leafSize: 256, figureDetail: "middle", figureReach: 7, buildingDetail: 0, lampCells: 256, mirror: 0 },
  medium: { pixelRatio: 1.25, antialias: true, shadowSize: 2048, shadowLayers: 2, contactSamples: 7, surfaceSize: 512, detailedGround: true, horizonSpacing: 0.13, coverDensity: 0.5, coverReach: 0.8, treeReach: [32, 110], sceneryTrees: 1100, leafSize: 512, figureDetail: "middle", figureReach: 12, buildingDetail: 1, lampCells: 384, mirror: 0.35 },
  high: { pixelRatio: 1.75, antialias: true, shadowSize: 2048, shadowLayers: 3, contactSamples: 12, surfaceSize: 1024, detailedGround: true, horizonSpacing: 0.08, coverDensity: 1, coverReach: 1, treeReach: [55, 190], sceneryTrees: 2400, leafSize: 1024, figureDetail: "near", figureReach: 16, buildingDetail: 2, lampCells: 512, mirror: 0.5 },
  ultra: { pixelRatio: 2, antialias: true, shadowSize: 4096, shadowLayers: 3, contactSamples: 18, surfaceSize: 1024, detailedGround: true, horizonSpacing: 0.06, coverDensity: 1.5, coverReach: 1.2, treeReach: [90, 320], sceneryTrees: 4000, leafSize: 1024, figureDetail: "near", figureReach: 24, buildingDetail: 2, lampCells: 512, mirror: 0.5 },
};

export const QUALITY_KEY = "p2w-quality";

const isLevel = (value: unknown): value is QualityLevel => typeof value === "string" && value in LEVELS;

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

/** The level this PC gets: the one saved on it, or the one that suits its graphics card. */
export function chooseQuality(): Quality {
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    if (isLevel(saved)) return quality(saved);
  } catch {
    // Storage can be turned off; the graphics card decides then.
  }
  // Asked on a canvas of its own, because edges are smoothed or not from the first frame on.
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return quality("low");
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return quality(levelForRenderer(name));
}
