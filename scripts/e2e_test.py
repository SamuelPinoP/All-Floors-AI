"""Browser end-to-end test: the studio turns a prompt into a scene it really draws.

The smoke test proves the API path; this one proves the browser renders it.
It starts the real app with the built studio and a throwaway data folder, opens
the studio in headless Chromium, creates a project, generates a scene from a
prompt with the deterministic planner, and checks that:

- the studio says the scene is ready and shows the object count the API reports;
- the viewport drew it: the canvas has many colours, not one flat fill, and the
  performance panel counts triangles and draw calls;
- no uncaught error happened in the page.

It saves a screenshot and a Playwright trace to --out (CI uploads both) and, on
GitHub Actions, writes a table to the run summary.

Needs Playwright for Python and its Chromium (`backend/requirements-dev.txt`,
then `python -m playwright install chromium --only-shell`), and the studio build.
No model is loaded and nothing leaves this PC.

Usage:
    python scripts/e2e_test.py [--out DIR]
"""

from __future__ import annotations

import argparse
import base64
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx
from playwright.sync_api import Page, TimeoutError as PlaywrightTimeoutError, expect, sync_playwright


def save_screenshot(page: Page, path: Path) -> None:
    """Save optional evidence without hanging the test on software WebGL runners."""
    try:
        page.screenshot(path=str(path), timeout=5000)
    except PlaywrightTimeoutError:
        print(f"Screenshot unavailable: {path.name}", flush=True)

ROOT = Path(__file__).resolve().parents[1]
PROMPT = (
    "Create an 800m cyberpunk city at night with a river, 12 futuristic buildings, "
    "magenta and cyan neon signs, 8 vehicles, 24 streetlights, vending machines and trees."
)
GENERATION_TIMEOUT_MS = 120_000

# Reads the PNG the browser decodes, so no image library is needed: how many
# colours the canvas holds, how much of it is the most common colour, and the
# spread of brightness. A blank or failed WebGL canvas is one flat colour.
PIXEL_STATS = """
async (b64) => {
  const img = new Image();
  img.src = "data:image/png;base64," + b64;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const context = canvas.getContext("2d");
  context.drawImage(img, 0, 0);
  const data = context.getImageData(0, 0, img.width, img.height).data;
  const counts = new Map();
  let sum = 0, sumSquares = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const key = (data[i] >> 3) << 10 | (data[i + 1] >> 3) << 5 | (data[i + 2] >> 3);
    counts.set(key, (counts.get(key) || 0) + 1);
    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += luma;
    sumSquares += luma * luma;
  }
  const mean = sum / pixels;
  return {
    width: img.width,
    height: img.height,
    colours: counts.size,
    dominant: Math.max(...counts.values()) / pixels,
    lumaStd: Math.sqrt(Math.max(0, sumSquares / pixels - mean * mean)),
  };
}
"""


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def number(text: str) -> int:
    return int(text.replace(",", ""))


def wait_for_server(server: subprocess.Popen, base: str) -> None:
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        if server.poll() is not None:
            raise RuntimeError(f"the server exited with code {server.returncode}")
        try:
            if httpx.get(f"{base}/api/health", timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.5)
    raise TimeoutError("no answer from /api/health within 60 s")


def project_ids(base: str) -> set[str]:
    return {project["id"] for project in httpx.get(f"{base}/api/projects", timeout=10).json()["projects"]}


def run(page: Page, base: str, out: Path, rows: list[tuple[str, str]]) -> None:
    started = time.perf_counter()

    page.goto(base)
    page.get_by_role("button", name="Projects and objects").click()
    page.locator(".project-row").first.wait_for(timeout=30_000)
    rows.append(("Studio opens", f"{page.locator('.project-row').count()} project(s) in the rail"))

    before = project_ids(base)
    page.get_by_title("New project").click()
    # Opening the new project clears the prompt box, so type only after it opened.
    page.get_by_text("New project created.").wait_for(timeout=15_000)
    expect(page.get_by_role("button", name="Play world")).to_be_disabled()
    page.get_by_label("Environment prompt").fill(PROMPT)
    page.locator(".composer-actions button", has_text="Generate").click()
    done = page.get_by_text(re.compile(r"Generated [\d,]+ objects in [\d,]+ ms"))
    done.wait_for(timeout=GENERATION_TIMEOUT_MS)
    message = done.first.inner_text()
    shown = number(re.search(r"Generated ([\d,]+) objects", message).group(1))
    rows.append(("Generation", message.strip()))

    created = project_ids(base) - before
    assert len(created) == 1, f"expected one new project, found {len(created)}"
    project = httpx.get(f"{base}/api/projects/{created.pop()}", timeout=10).json()
    reported = project["preview"]["stats"]["object_count"]
    assert reported > 0, "the API reports an empty scene"
    assert shown == reported, f"the studio shows {shown} objects, the API reports {reported}"
    top_bar = page.locator(".topbar").inner_text()
    assert f"{reported:,} objects" in top_bar, f"the top bar doesn't show {reported:,} objects: {top_bar!r}"
    rows.append(("Object count", f"studio and API agree: {reported:,} objects ({project['engine']['provider']})"))

    # Let the viewport build the detailed assets and draw a few frames.
    page.wait_for_function(
        "() => document.querySelector('.render-badge')?.textContent?.includes('ASSETS')", timeout=30_000
    )
    page.wait_for_timeout(2000)
    perf = page.locator(".perf-grid").inner_text()
    triangles = re.search(r"([\d.]+)k\s*TRIANGLES", perf)
    draw_calls = re.search(r"([\d,]+)\s*DRAW CALLS", perf)
    assert triangles and float(triangles.group(1)) > 0, f"no triangles drawn: {perf!r}"
    assert draw_calls and number(draw_calls.group(1)) > 0, f"no draw calls: {perf!r}"
    rows.append(("Viewport", f"{triangles.group(1)}k triangles, {draw_calls.group(1)} draw calls"))

    canvas = page.locator(".viewport canvas").first
    png = canvas.screenshot(path=str(out / "viewport.png"))
    stats = page.evaluate(PIXEL_STATS, base64.b64encode(png).decode("ascii"))
    assert stats["colours"] >= 64, f"the canvas looks blank: {stats}"
    assert stats["dominant"] < 0.85, f"one colour fills the canvas: {stats}"
    assert stats["lumaStd"] >= 8, f"the canvas has almost no contrast: {stats}"
    rows.append((
        "Canvas pixels",
        f"{stats['width']}x{stats['height']}, {stats['colours']} colours, "
        f"largest colour {stats['dominant']:.0%}, brightness spread {stats['lumaStd']:.1f}",
    ))

    save_screenshot(page, out / "studio.png")
    page.get_by_role("button", name="Play world").click()
    page.get_by_role("status").get_by_text("World exploration").wait_for(timeout=10_000)
    page.keyboard.press("e")
    page.get_by_text("Guide: Welcome! Create a quest to explore this world.").wait_for()
    page.keyboard.down("w")
    page.wait_for_timeout(500)
    page.keyboard.up("w")
    page.keyboard.press("Space")
    page.wait_for_timeout(150)
    page.get_by_role("button", name="First person").click()
    expect(page.get_by_role("button", name="Third person")).to_be_visible()
    page.get_by_role("button", name="Third person").click()
    page.get_by_role("button", name="Pause daylight").click()
    expect(page.get_by_role("button", name="Run daylight")).to_be_visible()
    page.get_by_role("button", name="Create quest").click()
    page.get_by_text("Quest added.").wait_for(timeout=GENERATION_TIMEOUT_MS)
    page.get_by_role("button", name="Save", exact=True).click()
    page.get_by_text("Play state saved.").wait_for()
    page.get_by_role("button", name="Load", exact=True).click()
    page.get_by_text("Play state loaded.").wait_for()
    save_screenshot(page, out / "play.png")
    page.keyboard.press("Escape")
    expect(page.get_by_role("button", name="Play world")).to_be_enabled()
    page.get_by_role("button", name="Play world").click()
    page.get_by_role("button", name="Exit world exploration").click()
    expect(page.get_by_role("button", name="Play world")).to_be_enabled()
    rows.append(("World exploration", "Movement, jump, camera, daylight, quest, save/load and both exits exercised"))
    page.get_by_role("button", name="Inspector and chat").click()
    page.get_by_role("button", name="Chat", exact=True).click()
    page.get_by_label("Scene edit message").fill("Add a modern building 10 feet tall with white walls.")
    page.get_by_label("Scene edit message").press("Enter")
    chip = page.locator("button.chat-chip", has_text="Modern building").first
    chip.wait_for(timeout=GENERATION_TIMEOUT_MS)
    save_screenshot(page, out / "chat.png")
    chip.click()
    page.locator(".selection-strip", has_text="Modern building").wait_for(timeout=10_000)
    page.reload()
    page.get_by_role("button", name="Inspector and chat").click()
    page.get_by_role("button", name="Chat", exact=True).click()
    page.locator("button.chat-chip", has_text="Modern building").first.wait_for(timeout=15_000)
    page.get_by_role("button", name="Undo", exact=True).click()
    page.locator("button.chat-chip", has_text="Modern building").first.wait_for(state="detached", timeout=30_000)
    # The scene updates before the restore request finishes refreshing the project
    # list. Wait until the controls can accept another edit before sending the shortcut.
    expect(page.get_by_role("button", name="Redo", exact=True)).to_be_enabled(timeout=30_000)
    page.keyboard.press("Control+y")
    page.locator("button.chat-chip", has_text="Modern building").first.wait_for(timeout=30_000)
    page.get_by_role("button", name=re.compile(r"^History")).click()
    page.get_by_text("1 edit batch", exact=True).wait_for(timeout=10_000)
    save_screenshot(page, out / "edit-history.png")
    rows.append(("Scene chat", "Edit applied, object chip selected it, conversation survived reload"))
    rows.append(("Edit history", "Undo button and Ctrl+Y restored the edit after reload"))
    page.get_by_role("button", name="Asset library", exact=True).click()
    page.get_by_role("button", name="Scene objects", exact=True).click()
    page.locator(".asset-object-list button").first.click()
    page.get_by_role("button", name="Edit surface material").click()
    save_screenshot(page, out / "material-editor.png")
    page.locator(".material-paint").click(position={"x": 30, "y": 30})
    with page.expect_response(lambda response: response.url.endswith("/edits") and response.request.method == "POST") as saved:
        page.get_by_role("button", name="Apply material", exact=True).click()
    assert saved.value.ok, "Object material could not be saved"
    assert saved.value.request.post_data_json["commands"][0]["material"]["maps"]["base_color"]
    page.get_by_role("button", name="Terrain material", exact=True).click()
    with page.expect_response(lambda response: response.url.endswith("/edits") and response.request.method == "POST") as saved:
        page.get_by_role("button", name="Apply material", exact=True).click()
    assert saved.value.ok, "Terrain material could not be saved"
    page.get_by_role("button", name="Foliage & wind").click()
    save_screenshot(page, out / "foliage-editor.png")
    with page.expect_response(lambda response: response.url.endswith("/edits") and response.request.method == "POST") as saved:
        page.get_by_role("button", name="Apply wind").click()
    assert saved.value.ok, "Wind settings could not be saved"
    rows.append(("Foliage editor", "The brush and wind controls open and wind settings are saved"))
    page.get_by_role("button", name="Water", exact=True).click()
    page.get_by_label("Water type", exact=True).select_option("waterfall")
    save_screenshot(page, out / "water-editor.png")
    with page.expect_response(lambda response: response.url.endswith("/edits") and response.request.method == "POST") as saved:
        page.get_by_role("button", name="Save water feature").click()
    assert saved.value.ok, "Water feature could not be saved"
    rows.append(("Water editor", "Waterfall controls opened and a feature was saved"))
    page.get_by_role("button", name="Atmosphere", exact=True).click()
    save_screenshot(page, out / "atmosphere-editor.png")
    with page.expect_response(lambda response: response.url.endswith("/edits") and response.request.method == "POST") as saved:
        page.get_by_role("button", name="Apply preset", exact=True).click()
    assert saved.value.ok, "Atmosphere preset could not be applied"
    expect(page.get_by_label("Time of day", exact=True)).to_have_value("10", timeout=60_000)
    expect(page.get_by_role("button", name="Save preset", exact=True)).to_be_disabled()
    page.get_by_label("New preset name").fill("Test daylight")
    with page.expect_response(lambda response: response.url.endswith("/edits") and response.request.method == "POST") as saved:
        page.get_by_role("button", name="Save preset", exact=True).click()
    assert saved.value.ok, "Atmosphere preset could not be saved"
    rows.append(("Atmosphere editor", "A lighting preset was applied and a named preset was saved"))
    page.get_by_role("button", name="Close asset library").click()
    rows.append(("Surface materials", "Object and terrain material edits were saved"))
    rows.append(("Total", f"{time.perf_counter() - started:.1f} s in the browser"))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=Path(tempfile.gettempdir()) / "all-floors-ai-e2e",
                        help="Folder for the screenshot and trace.")
    args = parser.parse_args()
    out: Path = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)

    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        print("The studio is not built. Run `npm --prefix frontend run build` first.", file=sys.stderr)
        return 1

    port = free_port()
    base = f"http://127.0.0.1:{port}"
    data_dir = Path(tempfile.mkdtemp(prefix="p2w-e2e-"))
    # The deterministic planner: no model files, and a port nothing listens on.
    env = dict(
        os.environ,
        P2W_DATA_DIR=str(data_dir),
        P2W_MODEL_PATH=str(data_dir / "no-model.gguf"),
        P2W_LLAMA_SERVER=str(data_dir / "no-llama-server.exe"),
        P2W_LLAMA_PORT=str(free_port()),
        P2W_AUTO_START_MODEL="0",
        PYTHONUNBUFFERED="1",
    )
    log_path = out / "server.log"
    rows: list[tuple[str, str]] = []
    failure: str | None = None
    page_errors: list[str] = []
    with log_path.open("w", encoding="utf-8") as log:
        server = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", "backend",
             "--host", "127.0.0.1", "--port", str(port)],
            cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
        )
        try:
            wait_for_server(server, base)
            with sync_playwright() as playwright:
                # Software WebGL, so the test runs the same on a runner without a GPU.
                browser = playwright.chromium.launch(args=["--enable-unsafe-swiftshader"])
                context = browser.new_context(viewport={"width": 1600, "height": 900})
                # Explicit screenshots are saved below. Capturing every WebGL frame
                # makes trace finalization prohibitively slow on software renderers.
                context.tracing.start(screenshots=False, snapshots=True)
                page = context.new_page()
                page.on("pageerror", lambda error: page_errors.append(str(error)))
                try:
                    run(page, base, out, rows)
                    assert not page_errors, f"uncaught errors in the page: {page_errors}"
                except Exception as exc:  # report every failure the same way, with the evidence saved
                    failure = f"{type(exc).__name__}: {exc}"
                    save_screenshot(page, out / "studio.png")
                finally:
                    context.tracing.stop(path=str(out / "trace.zip"))
                    browser.close()
        except Exception as exc:
            failure = failure or f"{type(exc).__name__}: {exc}"
        finally:
            server.terminate()
            try:
                server.wait(15)
            except subprocess.TimeoutExpired:
                server.kill()

    table = ["| Step | Result |", "|---|---|", *(f"| {label} | {detail} |" for label, detail in rows)]
    if failure:
        table.append(f"| **FAILED** | {failure} |")
    report = "\n".join(table)
    print(report)
    print(f"\nScreenshot, trace and server log: {out}")
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write("## Browser end-to-end test\n\n" + report + "\n\n")
    if failure:
        print("\nLast server output:\n" + log_path.read_text(encoding="utf-8", errors="replace")[-3000:])
        return 1
    return 0


if __name__ == "__main__":
    # A Windows console uses cp1252; printing the report or the server log must not crash it.
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
