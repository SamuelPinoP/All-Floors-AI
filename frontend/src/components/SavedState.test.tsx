import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { SavedState } from "./SavedState";

const text = (state: "saved" | "saving" | "failed") => renderToStaticMarkup(<SavedState state={state} onRetry={() => {}} />).replace(/<[^>]*>/g, "");

it("says whether the last change is kept, and offers it again when it isn't", () => {
  expect([text("saved"), text("saving"), text("failed")]).toEqual(["Saved", "Saving…", "Not savedTry again"]);
});
