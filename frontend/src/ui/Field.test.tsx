import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FieldGroup } from "./Field";

describe("a folded group", () => {
  const drawn = (opened?: boolean) => renderToStaticMarkup(<FieldGroup folded opened={opened} title="Make something new">Put it in the world</FieldGroup>);

  it("is closed until someone opens it", () => {
    expect(drawn()).toMatch(/^<details class="[^"]*"><summary/);
    expect(drawn()).not.toContain("Put it in the world");
  });

  it("opens by itself while something inside needs a look", () => {
    expect(drawn(true)).toMatch(/^<details class="[^"]*" open=""><summary/);
    expect(drawn(true)).toContain("Put it in the world");
  });
});
