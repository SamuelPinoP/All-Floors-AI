import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { SpellPart } from "../../engine/spells";
import { SpellEffects } from "./SpellEffects";

const never = () => {};
const panel = (part: Partial<SpellPart>) => renderToStaticMarkup(<SpellEffects part={{ element: "ice", way: "throw", count: 5, damage: 6, ...part }} busy={false} onChange={never} onCommit={never} onChoose={never} />);

it("is folded until somebody takes the effects over from the kind", () => {
  expect(panel({})).not.toContain("Add an effect");
  expect(panel({})).not.toMatch(/<details[^>]* open/);
  expect(panel({ does: [{ what: "damage", whom: "enemies", much: 5, lasts: 0 }] })).toMatch(/<details[^>]* open/);
});

it("has a control for every value of an effect", () => {
  const own = panel({ does: [{ what: "slow", whom: "enemies", much: 0.5, lasts: 0 }, { what: "shield", whom: "you", much: 40, lasts: 6 }] });
  for (const label of ["Does", "To", "How much slower", "Health it holds back", "Lasts", "Add an effect"]) expect(own).toContain(label);
  expect(own).toContain('value="50"');
  // Nobody can freeze the player, and nobody shields an enemy.
  expect(own.match(/<option value="you"/g)).toHaveLength(1);
  // In a field the same number goes on every second.
  expect(panel({ field: { long: 30, wide: 8, high: 5, darkness: 0.7, stays: 12, blinds: true }, does: [{ what: "heal", whom: "you", much: 5, lasts: 0 }] })).toContain("Health each second");
});
