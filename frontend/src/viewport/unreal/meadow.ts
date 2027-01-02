/** Metres around the start in which grass stands. Unreal draws it thick there, and the land's own green carries on behind it. */
const REACH = 70;
const GAP = 0.55;
/** So many at most of all kinds together, which Unreal's editor puts down in seconds. */
const MOST = 40_000;

const dice = (x: number, z: number, salt: number) => { const value = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453; return value - Math.floor(value); };

/** Spots for grass and a few flowers around a place. `green` says how much of the land grows there, from 0 to 1. */
export function scatterMeadow(names: string[], [x0, z0]: [number, number], green: (x: number, z: number) => number, height: (x: number, z: number) => number): Record<string, number[][]> {
  const grasses = names.filter((name) => /Grass/.test(name)), flowers = names.filter((name) => !grasses.includes(name)), found: Record<string, number[][]> = {}, steps = Math.round(REACH / GAP);
  const spots: { far: number; name: string; row: number[] }[] = [];
  if (!grasses.length) return found;
  for (let i = -steps; i <= steps; i++) for (let j = -steps; j <= steps; j++) {
    const x = x0 + (i + dice(i, j, 1) - 0.5) * GAP, z = z0 + (j + dice(i, j, 2) - 0.5) * GAP, far = Math.hypot(x - x0, z - z0);
    if (far > REACH || dice(i, j, 3) > green(x, z) * (1 - (far / REACH) ** 3 * 0.7)) continue;
    const blooms = flowers.length > 0 && dice(i, j, 4) < 0.07, list = blooms ? flowers : grasses, name = list[Math.floor(dice(Math.floor(i / 9), Math.floor(j / 9), blooms ? 5 : 6) * list.length)];
    spots.push({ far, name, row: [x, height(x, z), z, dice(i, j, 7) * Math.PI * 2, 0.8 + dice(i, j, 8) * 0.45].map((value) => Math.round(value * 1000) / 1000) });
  }
  for (const { name, row } of spots.sort((a, b) => a.far - b.far).slice(0, MOST)) (found[name] ??= []).push(row);
  return found;
}
