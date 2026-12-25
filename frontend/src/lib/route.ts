/** The address after "#": the home screen, or an open world. Back and reload work because of it. */
export type Route = { view: "home" } | { view: "world"; id: string };

export function readRoute(hash: string): Route {
  const id = /^#\/world\/([\w-]+)$/.exec(hash)?.[1];
  return id ? { view: "world", id } : { view: "home" };
}

export function routeHash(route: Route): string {
  return route.view === "world" ? `#/world/${route.id}` : "#/";
}
