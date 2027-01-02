import { describe, expect, it } from "vitest";
import type { MaterialSettings, SceneObject } from "../types";
import { cameBack, channelOf, greenPointsDown, pictureUrl, returnedPictures, seams, surfaceFile, turnGreen, wearing, withPictures, type Pixels } from "./surfaceFiles";
import { defaultMaterial } from "./surfaces";

const draw = (width: number, height: number, at: (x: number, y: number) => number | [number, number, number]): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = at(x, y), colour = typeof value === "number" ? [value, value, value] : value;
    data.set([...colour, 255], (y * width + x) * 4);
  }
  return { width, height, data };
};
const wave = (share: number) => Math.sin(share * Math.PI * 2) * 100 + 128;
/** Bumps whose green goes up and down the picture. `down` is the way DirectX has them. */
const bumps = (down: boolean, side = 64) => draw(side, side, (x, y) => [128, 127.5 + Math.sin(y / side * 20 + x / side * 7) * 60 * (down ? -1 : 1), 220]);

describe("the pictures of a surface on their way to another program (#450)", () => {
  it("have the names that game engines look for", () => {
    expect(surfaceFile("Red brick (old)", "base_color")).toBe("T_Red_brick_old_BaseColor.png");
    expect(surfaceFile("Ärger", "metalness")).toBe("T_A_rger_Metallic.png");
    expect(surfaceFile("壁", "Preview")).toBe("T_Surface_Preview.png");
    expect(pictureUrl(`p${"0".repeat(24)}.jpg`)).toBe(`/api/pictures/p${"0".repeat(24)}.jpg`);
    expect(pictureUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
  });

  it("are known by the end of their names, as other programs write them", () => {
    const known = { "T_Brick_BaseColor.png": "base_color", "brick_basecolor.jpg": "base_color", "Brick_Albedo.png": "base_color", "Brick_Normal.png": "normal", "Brick_NormalDX.png": "normal",
      "brick_normal_opengl.png": "normal", "Brick_Roughness.png": "roughness", "Brick_Metallic.png": "metalness", "Brick_Opacity.png": "opacity", "Brick_Height.png": null, "Brick_ORM.png": null };
    for (const [name, channel] of Object.entries(known)) expect(channelOf(name), name).toBe(channel);
  });

  it("come back where they changed, and say what nobody can place", () => {
    const found = [["T_Brick_BaseColor.png", "changed"], ["T_Brick_Normal.png", "same"], ["T_Brick_Preview.png", "changed"], ["Brick_Height.png", "new"], ["T_Brick_BaseColor.jpg", "new"]] as const;
    expect(returnedPictures({ found: found.map(([name, state]) => ({ name, state, bytes: 1 })) })).toEqual({ back: { base_color: "T_Brick_BaseColor.jpg" }, strangers: ["Brick_Height.png"] });
  });

  it("are warned about when they no longer go round", () => {
    expect(seams(draw(64, 64, (x, y) => wave(x / 64) * 0.5 + wave(y / 64) * 0.5))).toEqual({ sideways: false, upright: false });
    expect(seams(draw(64, 64, (x, y) => x * 3 + wave(y / 64) * 0.2))).toEqual({ sideways: true, upright: false });
    expect(seams(draw(64, 200, (x, y) => y + wave(x / 64) * 0.2))).toEqual({ sideways: false, upright: true });
    // Coarse grain is as rough at the edge as anywhere, and one flat colour has no edge.
    let state = 7;
    expect(seams(draw(128, 128, () => (state = (state * 1103515245 + 12345) % 2147483648) % 200))).toEqual({ sideways: false, upright: false });
    expect(seams(draw(32, 32, () => 90))).toEqual({ sideways: false, upright: false });
  });

  it("may have a joint right at the edge, and still show where somebody painted past it", () => {
    // Bricks with their joints at the edge, hard like the drawn ones.
    const brick = (x: number, y: number) => ((x + (Math.floor(y / 16) % 2 ? 16 : 0)) % 32 < 3 || y % 16 < 2 ? 190 : 110), wall = draw(128, 128, brick), fine = draw(256, 256, (x, y) => brick(x >> 1, y >> 1));
    for (const first of [null, wall, fine]) expect(seams(wall, first)).toEqual({ sideways: false, upright: false });
    const stroke = (to: number) => draw(128, 128, (x, y) => (Math.abs(y - 60) < 5 && x < to ? 30 : brick(x, y)));
    expect(seams(stroke(70), fine)).toEqual({ sideways: true, upright: false });
    expect(seams(stroke(128), fine)).toEqual({ sideways: false, upright: false });
    // Moss that somebody painted over the edge is as rough there as beside it.
    let state = 3;
    const moss = draw(128, 128, (x, y) => (Math.abs(y - 60) < 9 ? 60 + (state = (state * 1103515245 + 12345) % 2147483648) % 90 : brick(x, y)));
    expect(seams(moss, wall)).toEqual({ sideways: false, upright: false });
  });

  it("have their bumps turned when a program saved them the other way", () => {
    expect(greenPointsDown("T_Brick_Normal.png", bumps(true), bumps(false))).toBe(true);
    expect(greenPointsDown("T_Brick_Normal.png", bumps(false, 200), bumps(false))).toBe(false);
    // Its name goes before what it looks like, and where nothing tells, nothing is turned.
    expect(greenPointsDown("T_Brick_NormalGL.png", bumps(true), bumps(false))).toBe(false);
    expect(greenPointsDown("T_Brick_NormalDX.png", bumps(false), null)).toBe(true);
    expect(greenPointsDown("T_Brick_Normal.png", bumps(true), null)).toBe(false);
    expect(greenPointsDown("T_Brick_Normal.png", draw(8, 8, () => [128, 127, 255]), draw(8, 8, () => [128, 128, 255]))).toBe(false);
    const turned = bumps(true);
    turnGreen(turned);
    expect(greenPointsDown("x_Normal.png", turned, bumps(false))).toBe(false);
  });

  it("go on everything that has the same ones, and not on what looks nearly the same", () => {
    const brick = { base_color: "data:a", normal: "data:b" }, with_ = (id: string, maps?: MaterialSettings["maps"], roof?: MaterialSettings["maps"]) =>
      ({ id, ...(maps && { material: { ...defaultMaterial(), maps } }), ...(roof && { roof_material: { ...defaultMaterial(), maps: roof } }) }) as SceneObject;
    const world = [with_("a", brick), with_("b", { ...brick }), with_("c", { base_color: "data:a" }), with_("d", { ...brick, roughness: "data:c" }), with_("e"), with_("f", undefined, brick)];
    expect(wearing(brick, "walls", world).map(({ id }) => id)).toEqual(["a", "b"]);
    expect(wearing(brick, "roof", world).map(({ id }) => id)).toEqual(["f"]);
    expect(wearing({}, "walls", [with_("g", {})])).toEqual([]);
  });

  it("count in full when they are new, and leave the rest of the surface alone", () => {
    const first: MaterialSettings = { ...defaultMaterial("#aa3322"), roughness: 0.4, uv_scale: [3, 2], maps: { base_color: "data:a", roughness: "data:r" } };
    const back = withPictures(first, { ...first.maps, metalness: "p1", roughness: "p2" });
    expect(back).toMatchObject({ metalness: 1, roughness: 0.4, uv_scale: [3, 2], base_color: "#aa3322", maps: { base_color: "data:a", metalness: "p1", roughness: "p2" } });
  });

  it("can go on other things of the same world at their real size, each once", () => {
    const own = `p${"ab".repeat(12)}.png`, made = (maps: MaterialSettings["maps"], uv_scale: [number, number]) => ({ ...defaultMaterial(), uv_scale, maps });
    const found = cameBack([
      { material: made({ base_color: own, roughness: "data:r" }, [4, 2]), covers: [12, 3] }, { material: made({ roughness: "data:r", base_color: own }, [1, 1]), covers: [5, 5] },
      { material: made({ base_color: "data:a" }, [1, 1]), covers: [5, 5] }, { material: null, covers: [1, 1] },
    ]);
    expect(found).toHaveLength(1);
    expect(found[0].metres).toEqual([3, 1.5]);
  });
});
