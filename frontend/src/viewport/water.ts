export function hasSeaSurface(water: { visible: boolean; kind: string }): boolean {
  return water.visible && (water.kind === "sea" || water.kind === "sea_and_lake");
}
