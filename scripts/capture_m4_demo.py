"""Record five local-AI edits in the studio using an isolated project database.

Requires the built studio, the local model and the Playwright Chromium used by
the browser tests. Output is a continuous browser recording and a screenshot.
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "backend" / "tests")]

from app.engines.blockout import build_preview  # noqa: E402
from app.orchestrator.planner import build_plan, execute_plan  # noqa: E402
from app.orchestrator.validation import validate_blueprint  # noqa: E402
from app.schemas import EnvironmentBlueprint  # noqa: E402
from app.store import Store  # noqa: E402
from neon_harbor import NEON_HARBOR  # noqa: E402

MESSAGES = [
    "Add a modern building 12 metres tall with white walls and a 12 by 10 metre footprint "
    "at x -18, y 0, z -16.",
    "Add a modern building 9 metres tall with brick walls and a 12 by 10 metre footprint "
    "at x 18, y 0, z -16.",
    "Add a broadleaf tree 6 metres tall at x -18, y 0, z 16.",
    "Add a bench 1 metre tall at x 0, y 0, z 16.",
    "Set the time of day to dusk.",
]


def seed_street(directory: Path) -> None:
    data = json.loads(json.dumps(NEON_HARBOR))
    data.update(name="Market Street", theme="modern")
    data["terrain"].update(preset="flat", size_m=200, relief_m=4, water_coverage=0)
    data["buildings"]["count"] = 0
    data["roads"].update(network="grid", main_roads=1, width_m=10)
    data["props"] = []
    data["vegetation"]["count"] = 0
    data["water"] = {"sea": False, "river": False, "lake": False}
    data["lighting"].update(time_of_day="day", fog=0, neon=False)
    blueprint = EnvironmentBlueprint.model_validate(data)
    preview = build_preview(blueprint)
    store = Store(directory / "prompt2world.db")
    store.init()
    project = store.create(name=blueprint.name)
    store.save_generation(
        project["id"], name=blueprint.name, prompt="Curated street baseline",
        blueprint=blueprint.model_dump(), preview=preview,
        plan=execute_plan(build_plan(blueprint), preview),
        validation=validate_blueprint(blueprint, []).model_dump(),
        engine={"kind": "heuristic", "ai": False, "name": "Curated street baseline",
                "fallback_reason": "Bundled setup for the demonstration, not AI-generated."},
    )


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_for_server(process: subprocess.Popen, base: str) -> None:
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError("The studio server exited before it was ready.")
        try:
            if httpx.get(base + "/api/health", timeout=2).is_success:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.5)
    raise TimeoutError("The studio server did not start.")


def capture(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="p2w-m4-demo-") as temporary:
        directory = Path(temporary)
        seed_street(directory)
        port = free_port()
        base = f"http://127.0.0.1:{port}"
        env = {**os.environ, "P2W_DATA_DIR": str(directory)}
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        with (directory / "server.log").open("w", encoding="utf-8") as log:
            process = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", "backend",
                 "--host", "127.0.0.1", "--port", str(port)],
                cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, creationflags=flags,
            )
            try:
                wait_for_server(process, base)
                loaded = httpx.post(base + "/api/system/model/load", timeout=240)
                loaded.raise_for_status()
                if loaded.json().get("state") != "ready":
                    raise RuntimeError("The local model did not become ready.")
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch()
                    context = browser.new_context(
                        viewport={"width": 1600, "height": 900},
                        record_video_dir=str(directory / "video"),
                        record_video_size={"width": 1600, "height": 900},
                    )
                    page = context.new_page()
                    video = page.video
                    completed = False
                    try:
                        page.goto(base)
                        page.locator(".project-row").first.click()
                        page.get_by_role("button", name="Chat", exact=True).click()
                        page.locator(".render-badge").wait_for(timeout=30000)
                        page.mouse.move(750, 390)
                        page.mouse.wheel(0, -600)
                        page.wait_for_timeout(6000)
                        for index, message in enumerate(MESSAGES):
                            field = page.get_by_label("Scene edit message")
                            field.fill(message)
                            page.wait_for_timeout(1000)
                            field.press("Enter")
                            turn = page.locator(".chat-turn").nth(index)
                            turn.locator(".chat-reply:not([role=status])").wait_for(timeout=300000)
                            if "Local AI" not in turn.inner_text():
                                raise RuntimeError(f"Message {index + 1} used a fallback.")
                            page.wait_for_timeout(6000)
                        page.screenshot(path=str(out / "32-m4-market-street.png"))
                        page.wait_for_timeout(10000)
                        completed = True
                    finally:
                        context.close()
                        if video and completed:
                            video.save_as(str(out / "m4-demo.webm"))
                        browser.close()
            finally:
                try:
                    httpx.post(base + "/api/system/model/unload", timeout=30)
                except httpx.HTTPError:
                    pass
                process.terminate()
                try:
                    process.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "portfolio" / "videos")
    capture(parser.parse_args().out)
