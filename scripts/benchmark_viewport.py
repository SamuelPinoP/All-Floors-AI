"""Measure how fast the studio draws a world, and check it against the speed budget.

It opens the real studio in Chromium, builds the six worlds of the quality audit and a master of 2 km
with the deterministic planner (NOT AI), fills a 1920 x 1080 window with each one
and runs the studio's own speed test: a flight around the world, then a look
around at eye height. The budget is in docs/ARCHITECTURE.md: 60 frames per second
on High on the owner's RTX 4070 Laptop.

The window shows on the screen, because Chromium draws on the processor when it
has no window. Leave it alone while it runs, plug a laptop in, and close games
and the local AI model first: they share the graphics card.

Needs the same things as scripts/e2e_test.py, and the full Chromium:
    python -m playwright install chromium

Usage:
    python scripts/benchmark_viewport.py [--level LEVEL ...] [--only WORLD ...] [--out DIR]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import platform
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEVELS = ("low", "medium", "high", "ultra")
SIZE = {"width": 1920, "height": 1080}
BUDGET_FPS = 60
# A screen of 59.94 Hz, or one frame that came late, still counts as 60.
MARGIN = 1.0
# A laptop has two graphics cards; ask for the strong one, and never wait for the screen.
CHROMIUM = ["--force_high_performance_gpu", "--disable-gpu-vsync", "--disable-frame-rate-limit",
            "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"]
CARD = """() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "none";
}"""


# Two worlds of 800 m joined in one of 2 km, the largest there is.
MASTER = "master"


def make(base: str, world: str) -> str:
    """One world to measure. Returns its project."""
    import httpx
    from capture_look import WORLDS

    if world == MASTER:
        lying = [{"id": make(base, name), "x": x, "z": 0} for name, x in (("village", -465), ("coastal", 465))]
        answer = httpx.post(f"{base}/api/worlds/together/stream", timeout=300, json={
            "name": world, "words": "Green hills with a river and woods", "size_m": 2000, "worlds": lying})
        answer.raise_for_status()
        return json.loads(answer.text.strip().split("data: ")[-1])["project"]["id"]
    project = httpx.post(f"{base}/api/projects", json={"name": world}, timeout=10).json()
    httpx.post(f"{base}/api/projects/{project['id']}/blueprint", json={"prompt": WORLDS[world]},
               timeout=120).raise_for_status()
    return project["id"]


def measure(browser, base: str, world: str, level: str) -> dict:
    from capture_look import ONLY_THE_WORLD
    from e2e_test import speed_test

    project = make(base, world)
    context = browser.new_context(viewport=SIZE, device_scale_factor=1, reduced_motion="reduce")
    try:
        context.add_init_script(f"localStorage.setItem('p2w-quality', '{level}');"
                                "localStorage.setItem('p2w-panels', '{\"details\":true,\"detailsTab\":\"speed\"}')")
        page = context.new_page()
        page.set_default_timeout(120_000)
        page.goto(f"{base}/#/world/{project}")
        page.locator(".viewport[data-drawn=true]").wait_for()
        page.add_style_tag(content=ONLY_THE_WORLD)
        page.wait_for_timeout(4000)
        return {"world": world, "card": page.evaluate(CARD), **speed_test(page, 180_000)}
    finally:
        context.close()


def within_budget(run: dict) -> bool:
    return run["fps"] >= BUDGET_FPS - MARGIN


def report(runs: list[dict], when: str, commit: str, system: str) -> str:
    """The results as a page that says what was measured and what it means."""
    high = [run for run in runs if run["level"] == "high"]
    slow = [run["world"] for run in high if not within_budget(run)]
    verdict = ("The budget was not tested: it is about High." if not high
               else f"All {len(high)} worlds are within the budget on High." if not slow
               else f"Over the budget on High: {', '.join(slow)}.")
    lines = ["# How fast the studio draws", "",
             f"Measured on {when} at commit `{commit}` with `scripts/benchmark_viewport.py`, planned without the AI "
             "model (NOT AI). Each run is the studio's own speed test in a window of its own, with no limit from "
             "the screen's rate.", "",
             f"- **Graphics card, as the browser names it:** {', '.join(dict.fromkeys(run['card'] for run in runs))}",
             f"- **System:** {system}",
             f"- **Budget:** {BUDGET_FPS} frames per second on average at 1920 x 1080 on High. {verdict}", "",
             "| World | Level | Average fps | Slowest 1% fps | Card, ms a frame | Card, slowest 5% | Triangles | Draw calls |",
             "|---|---|---:|---:|---:|---:|---:|---:|"]
    for run in runs:
        card = ["not told" if run[key] is None else f"{run[key]:.1f}" for key in ("gpu", "gpuSlow")]
        lines.append(f"| {run['world']} | {run['level']} | {run['fps']:.1f} | {run['slowest']:.1f} | {card[0]} | {card[1]} "
                     f"| {run['triangles']:,} | {run['calls']:,} |")
    if any("swiftshader" in run["card"].lower() or "llvmpipe" in run["card"].lower() for run in runs):
        lines += ["", "A processor drew these, not a graphics card, so they say nothing about how fast the studio is."]
    return "\n".join(lines) + "\n"


def main() -> int:
    # Here, so that the report can be tested without a browser.
    from capture_look import WORLDS
    from e2e_test import running_app
    from playwright.sync_api import sync_playwright

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--level", nargs="+", choices=LEVELS, default=["high"], help="Quality levels to measure.")
    parser.add_argument("--only", nargs="+", choices=[*WORLDS, MASTER], default=[*WORLDS, MASTER], metavar="WORLD",
                        help=f"Measure only these: {', '.join(WORLDS)}, {MASTER}.")
    parser.add_argument("--out", type=Path, default=ROOT / "portfolio" / "benchmarks", help="Folder for viewport.json and viewport.md.")
    args = parser.parse_args()
    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        print("The studio is not built. Run `npm --prefix frontend run build` first.", file=sys.stderr)
        return 1

    runs: list[dict] = []
    with tempfile.TemporaryDirectory(prefix="p2w-benchmark-", ignore_cleanup_errors=True) as temporary:
        with running_app(Path(temporary) / "server.log") as base, sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=False, args=CHROMIUM)
            for level in args.level:
                for world in args.only:
                    run = measure(browser, base, world, level)
                    runs.append(run)
                    print(f"{world}, {level}: {run['fps']:.1f} fps on average, {run['slowest']:.1f} at its slowest", flush=True)
            browser.close()

    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=False).stdout.strip()
    when, system = dt.date.today().isoformat(), f"{platform.system()} {platform.release()}"
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "viewport.json").write_text(json.dumps(
        {"measured_at": when, "commit": commit, "system": system, "budget_fps": BUDGET_FPS, "runs": runs}, indent=2) + "\n", encoding="utf-8")
    (args.out / "viewport.md").write_text(report(runs, when, commit, system), encoding="utf-8")
    print(f"Written to {args.out}")
    return 0 if all(within_budget(run) for run in runs if run["level"] == "high") else 1


if __name__ == "__main__":
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
