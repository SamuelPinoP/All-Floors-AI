import type { ProjectSummary } from "../types";

export type Order = "changed" | "name" | "size";
export const ORDERS: Array<{ value: Order; label: string }> = [
  { value: "changed", label: "Last change" }, { value: "name", label: "Name" }, { value: "size", label: "Most objects" },
];

/** Small letters without accents, so "jardin" finds "Jardín". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const BY: Record<Order, (a: ProjectSummary, b: ProjectSummary) => number> = {
  changed: (a, b) => b.updated_at.localeCompare(a.updated_at),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  size: (a, b) => b.object_count - a.object_count,
};

/** The worlds with every typed word in their name or the text they were made from, in the order asked for. */
export function arranged(worlds: ProjectSummary[], typed: string, order: Order): ProjectSummary[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  return worlds.filter((world) => {
    const text = plain(`${world.name} ${world.prompt}`);
    return words.every((word) => text.includes(word));
  }).sort((a, b) => BY[order](a, b) || BY.changed(a, b));
}
