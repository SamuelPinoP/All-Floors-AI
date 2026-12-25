import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { SavedState } from "./SavedState";

const shown = (state: "saved" | "saving" | "failed") => renderToStaticMarkup(<SavedState state={state} onRetry={() => {}} />);

it("says whether the last change is kept, and offers it again when it isn't", () => {
  expect(shown("saved")).toContain("Saved");
  expect(shown("saving")).toContain("Saving…");
  expect(shown("failed")).toContain("Not saved");
  expect(shown("failed")).toContain("Try again");
  expect(shown("saved")).not.toContain("Try again");
});
