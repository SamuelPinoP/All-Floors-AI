# Milestone 4 video

[`m4-demo.webm`](m4-demo.webm) is a 70.36-second, 1600×900 recording of the
studio building Market Street through five local-AI chat edits. The initial
road and terrain are curated. The recording uses the running app and has no
composited UI. The [shot list](../release_notes/M4.md) describes the sequence.

## Milestone 3 video

[`m3-demo.webm`](m3-demo.webm) is a 77.52-second, 1600×900 browser recording captured on 2026-12-18 from the real All Floors AI app. It is also attached to the [v0.3.0 release](https://github.com/SamuelPinoP/All-Floors-AI/releases/tag/v0.3.0).

The clip shows three saved local-AI samples, a typed prompt, a live Qwen3-VL 8B run through the local llama.cpp server, a selected building, per-object OBJ + MTL and terrain ZIP exports, and the model unloading. It has no cuts or voiceover. The local run produced 151 objects, passed validation on its first attempt, took 8,141 ms for model inference and 1,799 ms to build the preview; the display showed 335 completion tokens and 41.1 tokens/s. These are measurements from this single run on the owner's PC, not a benchmark claim.

The recording was made with Playwright's browser video capture at the app's 1600×900 viewport. Playwright captured the actual app page; no UI, model output or metrics were composited.
