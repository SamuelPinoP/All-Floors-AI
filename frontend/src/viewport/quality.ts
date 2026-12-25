/** How much work the viewport may do per frame. Software renderers and weak GPUs get less. */
export type QualityLevel = "low" | "medium" | "high" | "ultra";

export interface Quality {
  level: QualityLevel;
  pixelRatio: number;
  shadowSize: number;
  /** Shadow maps for the sun, each covering a wider area than the one before. */
  shadowLayers: number;
  /** Samples per pixel of contact shading, or 0 to draw straight to the screen. */
  contactSamples: number;
  /** Pixels per side of each generated ground surface. */
  surfaceSize: number;
  /** Side-projected rock and a second, larger scale that hides tiling. */
  detailedGround: boolean;
}

const LEVELS: Record<QualityLevel, Omit<Quality, "level">> = {
  low: { pixelRatio: 1, shadowSize: 1024, shadowLayers: 1, contactSamples: 0, surfaceSize: 128, detailedGround: false },
  medium: { pixelRatio: 1.25, shadowSize: 2048, shadowLayers: 2, contactSamples: 7, surfaceSize: 512, detailedGround: true },
  high: { pixelRatio: 1.75, shadowSize: 2048, shadowLayers: 3, contactSamples: 12, surfaceSize: 1024, detailedGround: true },
  ultra: { pixelRatio: 2, shadowSize: 4096, shadowLayers: 3, contactSamples: 18, surfaceSize: 1024, detailedGround: true },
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

export function chooseQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(QUALITY_KEY);
  } catch {
    // Storage can be turned off; the graphics card decides then.
  }
  if (isLevel(saved)) return quality(saved);
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return quality(levelForRenderer(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))));
}
