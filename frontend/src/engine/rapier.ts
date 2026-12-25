/** The physics library, loaded the first time a world needs it. A finished game takes it from a file of its own (`src/game/rapier.ts`). */
export type Rapier = typeof import("@dimforge/rapier3d-deterministic-compat");

let loading: Promise<Rapier> | null = null;

export function loadRapier(): Promise<Rapier> {
  return loading ??= import("@dimforge/rapier3d-deterministic-compat").then(async (library) => { await library.init(); return library; })
    .catch((reason) => { loading = null; throw reason; });
}
