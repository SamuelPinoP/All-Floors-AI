import type { Handover } from "../api";
import type { MaterialChannel, MaterialSettings, SceneObject } from "../types";

/** What each picture of a surface is called at the end of its file's name, as game engines and paint programs look for it. */
export const FILE_OF: Record<MaterialChannel, string> = { base_color: "BaseColor", normal: "Normal", roughness: "Roughness", metalness: "Metallic", opacity: "Opacity" };
/** What people call each. */
export const PICTURE_NAMES: Record<MaterialChannel, string> = { base_color: "Color", normal: "Bumps", roughness: "Roughness", metalness: "Metal", opacity: "Opacity" };
export const PREVIEW = "Preview", SHADE = "AO";

/** Where a picture of a surface is. Small ones lie in the world itself, large ones beside it. */
export const pictureUrl = (picture: string) => (/^p[0-9a-f]{24}\.(png|jpg)$/.test(picture) ? `/api/pictures/${picture}` : picture);

const plain = (label: string) => label.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50).replace(/_+$/, "") || "Surface";
export const surfaceFile = (label: string, kind: MaterialChannel | typeof PREVIEW | typeof SHADE) => `T_${plain(label)}_${kind === PREVIEW || kind === SHADE ? kind : FILE_OF[kind]}.png`;

// The ends that other programs give their files.
const ENDS: Array<[MaterialChannel, RegExp]> = [
  ["base_color", /(base[ _-]?colou?r|colou?r|albedo|diffuse)$/i],
  ["normal", /normal([ _-]?(gl|dx|opengl|directx))?$/i],
  ["roughness", /rough(ness)?$/i],
  ["metalness", /metal(lic|ness)?$/i],
  ["opacity", /(opacity|alpha)$/i],
];
const stem = (name: string) => name.replace(/\.[^.]+$/, "");
/** What a picture is, by the end of its name, or null for one that the studio has no use for. */
export const channelOf = (name: string): MaterialChannel | null => ENDS.find(([, end]) => end.test(stem(name)))?.[0] ?? null;

/** A surface with other pictures. A picture of roughness or metal that is new here counts in full. */
export const withPictures = (settings: MaterialSettings, maps: MaterialSettings["maps"]): MaterialSettings => ({
  ...settings, maps,
  roughness: maps.roughness && !settings.maps.roughness ? 1 : settings.roughness,
  metalness: maps.metalness && !settings.maps.metalness ? 1 : settings.metalness,
});

/** How many things one change may touch (MAX_COMMANDS_PER_BATCH in the backend), and so one undo. */
export const AT_ONCE = 50;
/** The things whose walls or roof have exactly these pictures. Each has them at its own size. */
export const wearing = (maps: MaterialSettings["maps"], part: "walls" | "roof", objects: SceneObject[]) => objects.filter((one) => {
  const worn = (part === "roof" ? one.roof_material : one.material)?.maps, channels = Object.keys(maps) as MaterialChannel[];
  return worn && channels.length > 0 && channels.length === Object.keys(worn).length && channels.every((channel) => maps[channel] === worn[channel]);
});

/** A surface that came back from another program, and how many metres one picture of it covers. */
export interface OwnSurface { material: MaterialSettings; metres: [wide: number, tall: number] }
/** The surfaces of a world that came back from other programs, each once, so that they can go on other things. */
export function cameBack(worn: Array<{ material?: MaterialSettings | null; covers: [number, number] }>): OwnSurface[] {
  const seen = new Set<string>(), all: OwnSurface[] = [];
  for (const { material, covers } of worn) {
    if (!material || !Object.values(material.maps).some((picture) => picture && pictureUrl(picture) !== picture)) continue;
    const key = JSON.stringify(Object.entries(material.maps).sort());
    if (!seen.has(key)) all.push({ material, metres: [covers[0] / material.uv_scale[0], covers[1] / material.uv_scale[1]] });
    seen.add(key);
  }
  return all;
}
/** How many metres the walls and the roof of a thing go, across and up. */
export const wallsCover = ({ size }: SceneObject): [number, number] => [Math.max(size[0], size[2]), size[1]];
export const roofCovers = ({ size }: SceneObject): [number, number] => [Math.max(size[0], size[2]), Math.max(size[0], size[2])];

export interface Returned { back: Partial<Record<MaterialChannel, string>>; strangers: string[] }
/** Which pictures changed. One saved under another name goes before the one that was overwritten. */
export function returnedPictures({ found }: Pick<Handover, "found">): Returned {
  const back: Returned["back"] = {}, strangers: string[] = [];
  for (const wanted of ["changed", "new"]) for (const { name, state } of found) {
    if (state !== wanted || stem(name).endsWith(`_${PREVIEW}`)) continue;
    const channel = channelOf(name);
    if (channel) back[channel] = name; else strangers.push(name);
  }
  return { back, strangers };
}

export interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/** How much lighter or darker, out of 255, one dot has to be than its neighbour to show as a step. */
const STEP = 10;
const dot = ({ width, height, data }: Pixels, across: number, down: number) => {
  const i = (Math.min(height - 1, Math.floor(down * height)) * width + Math.min(width - 1, Math.floor(across * width))) * 4;
  return [data[i], data[i + 1], data[i + 2]];
};
const apart = (a: number[], b: number[]) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

/** Whether somebody painted over a picture, instead of making another one: most of it is still the same. */
function paintedOver(picture: Pixels, first: Pixels): boolean {
  let same = 0;
  for (let j = 0; j < 48; j++) for (let i = 0; i < 48; i++) if (apart(dot(picture, (i + 0.5) / 48, (j + 0.5) / 48), dot(first, (i + 0.5) / 48, (j + 0.5) / 48)) < STEP) same++;
  return same > 48 * 48 / 2;
}

/**
 * Across which sides a picture doesn't go on where it starts again: left to right, top to bottom. Bricks may well have a joint
 * right there. So a picture that was painted over is compared with the first one, and any other with the lines inside itself.
 */
export function seams(picture: Pixels, first?: Pixels | null): { sideways: boolean; upright: boolean } {
  const over = first && paintedOver(picture, first) ? first : null;
  const broken = (long: number, lanes: number, at: (from: Pixels, along: number, lane: number) => number[]) => {
    if (long < 4) return false;
    const rows = Array.from({ length: Math.min(256, lanes) }, (_, i, all = Math.min(256, lanes)) => (i + 0.5) / all);
    const step = (from: Pixels, k: number, row: number) => apart(at(from, (k + 0.5) / long, row), at(from, ((k + 1) % long + 0.5) / long, row));
    if (over) {
      // How many rows have a step that the first picture hadn't there. Rough paint has as many beside the edge.
      const added = (k: number) => rows.filter((row) => step(picture, k, row) > STEP + Math.max(...[-1, 0, 1].map((by) => step(over, k, Math.min(1, Math.max(0, row + by / lanes)))))).length / rows.length;
      return added(long - 1) > 0.02 + 1.25 * Math.max(...[0, 1, 2, long - 4, long - 3, long - 2].filter((k) => k >= 0).map(added));
    }
    const share = (k: number) => rows.filter((row) => step(picture, k, row) > STEP).length / rows.length, edge = share(long - 1);
    if (edge < 0.05) return false;
    for (let k = 0; k < long - 1; k++) if (share(k) * 1.25 + 0.03 >= edge) return false;
    return true;
  };
  return {
    sideways: broken(picture.width, picture.height, (from, along, lane) => dot(from, along, lane)),
    upright: broken(picture.height, picture.width, (from, along, lane) => dot(from, lane, along)),
  };
}

const GRID = 96;
/**
 * Whether green points down in a picture of bumps, as Unreal and DirectX want it. Its name may say so. Otherwise it is compared
 * with the one that went out: where one rises the other falls.
 */
export function greenPointsDown(name: string, back: Pixels, first: Pixels | null): boolean {
  if (/(dx|directx)$/i.test(stem(name))) return true;
  if (/gl$/i.test(stem(name)) || !first) return false;
  let both = 0, mine = 0, theirs = 0;
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const green = ({ width, height, data }: Pixels) => data[(Math.floor((j + 0.5) / GRID * height) * width + Math.floor((i + 0.5) / GRID * width)) * 4 + 1] - 127.5;
    const a = green(back), b = green(first);
    both += a * b; mine += a * a; theirs += b * b;
  }
  // A flat surface has no up and down.
  const flat = GRID * GRID * 4;
  return mine > flat && theirs > flat && both / Math.sqrt(mine * theirs) < -0.25;
}

/** Turns the green of a picture of bumps round, in place. */
export function turnGreen({ data }: Pixels) {
  for (let i = 1; i < data.length; i += 4) data[i] = 255 - data[i];
}
