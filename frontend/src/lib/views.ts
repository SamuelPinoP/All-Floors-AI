import type { SavedView } from "../types";

/** As many as a world keeps (MAX_VIEWS in scene_edits.py). */
export const MOST_VIEWS = 24;

export const sameName = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase();

/** "View 1", or the next number that is free. */
export function freeName(views: SavedView[]): string {
  let number = views.length + 1;
  while (views.some(({ name }) => sameName(name, `View ${number}`))) number++;
  return `View ${number}`;
}

/** What the world keeps after `view` was added. One of the same name makes room for it, at its place in the list. */
export function withView(views: SavedView[], view: SavedView): SavedView[] {
  const at = views.findIndex(({ name }) => sameName(name, view.name));
  return at < 0 ? [...views, view] : views.map((old, i) => (i === at ? view : old));
}

/** The views with one renamed, or null when the name is empty, the old one, or another view's. */
export function renamed(views: SavedView[], old: string, fresh: string): SavedView[] | null {
  const name = fresh.trim();
  if (!name || name === old || views.some((view) => view.name !== old && sameName(view.name, name))) return null;
  return views.map((view) => (view.name === old ? { ...view, name } : view));
}
