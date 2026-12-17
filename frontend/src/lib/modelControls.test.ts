import { describe, expect, it } from "vitest";
import type { ModelStatus } from "../types";
import { modelControls } from "./modelControls";

function model(overrides: Partial<ModelStatus>): ModelStatus {
  return {
    state: "stopped",
    message: "",
    provider: "llama.cpp",
    model: "model.gguf",
    model_path: "model.gguf",
    model_size_gb: 5,
    context: 8192,
    load_ms: null,
    url: "http://127.0.0.1:8080",
    local: true,
    managed: true,
    configured: true,
    vision_projector: null,
    vision_enabled: false,
    license: "Apache-2.0",
    setup_script: "",
    vram_hint_gb: 6.5,
    ...overrides,
  };
}

const idle = { generating: false, modelBusy: false };
const generating = { generating: true, modelBusy: false };

// The state table from #13: a generation may be loading or using the model,
// so Load and Unload wait for it (#3 orphaned the server; #13 stopped it mid-run).
describe("modelControls", () => {
  it.each([
    ["stopped and idle", model({}), idle, true, false],
    ["stopped while generating", model({}), generating, false, false],
    ["ready and idle", model({ state: "ready" }), idle, false, true],
    ["ready while generating", model({ state: "ready" }), generating, false, false],
    ["loading", model({ state: "loading" }), idle, false, false],
    ["started outside the app", model({ state: "ready", managed: false }), idle, false, false],
    ["no model installed", model({ state: "not_configured", configured: false }), idle, false, false],
    ["after an error", model({ state: "error" }), idle, true, false],
    ["during a load or unload", model({ state: "ready" }), { generating: false, modelBusy: true }, false, false],
  ])("%s", (_name, status, activity, load, unload) => {
    const controls = modelControls(status, activity);
    expect(controls.load.enabled).toBe(load);
    expect(controls.unload.enabled).toBe(unload);
  });

  it("explains every disabled button, and nothing else", () => {
    const states = [model({}), model({ state: "ready" }), model({ state: "loading" }), model({ configured: false })];
    for (const status of states) {
      for (const activity of [idle, generating]) {
        for (const button of Object.values(modelControls(status, activity))) {
          expect(button.reason === "").toBe(button.enabled);
        }
      }
    }
  });

  it("waits for the runtime status before enabling anything", () => {
    const controls = modelControls(null, idle);
    expect(controls.load).toEqual({ enabled: false, reason: "Checking the local runtime…" });
    expect(controls.unload.enabled).toBe(false);
  });
});
