"""Browser end-to-end test: the studio turns a prompt into a scene it really draws.

The smoke test proves the API path; this one proves the browser renders it and
the studio's tools work. It starts the real app with the built studio and a
throwaway data folder, then runs one small test per thing a person does in
headless Chromium (see TESTS at the end of the scenarios). Each test gets its
own project and its own page, so one failure doesn't hide the others and its
name says what broke.

The first test types a prompt and checks that:

- the studio says the scene is ready and shows the object count the API reports;
- the viewport drew it: the canvas has many colours, not one flat fill, and the
  status bar counts triangles and draw calls.

The others open a small world made through the API, so the time goes to the tool
they test. Every test also fails on an uncaught error in the page.

It saves screenshots to --out and, for a test that fails, a Playwright trace. CI
uploads them and writes a table to the run summary.

Needs Playwright for Python and its Chromium (`backend/requirements-e2e.txt`,
then `python -m playwright install chromium --only-shell`), and the studio build.
No model is loaded and nothing leaves this PC.

Usage:
    python scripts/e2e_test.py [--out DIR] [--only NAME ...] [--shard I/N] [--list]
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import re
import socket
import struct
import subprocess
import sys
import tempfile
import time
import wave
import zlib
import zipfile
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path

import httpx
from playwright.sync_api import (
    Browser,
    Error as PlaywrightError,
    Page,
    TimeoutError as PlaywrightTimeoutError,
    expect,
    sync_playwright,
)

# A machine without a graphics card can stand still for half a minute while the world
# is drawn, so what a test expects to see gets longer than Playwright's own 5 seconds.
expect.set_options(timeout=60_000)
# A click or a wait with no time of its own gets a minute and a half, not Playwright's 30 seconds:
# on Dec 25 a slow machine needed longer than that to finish the click that downloads a GLB.
# Whoever waits for something to appear uses it too: a shorter time of its own failed "Prompt to scene"
# with nothing broken, because the first world was still being drawn.
WAIT_MS = 90_000


def save_screenshot(page: Page, path: Path) -> None:
    """Save optional evidence without hanging or failing the test on software WebGL runners."""
    for _ in range(3):
        try:
            page.screenshot(path=str(path), timeout=5000)
            return
        except PlaywrightTimeoutError:
            break
        except PlaywrightError:
            # Chromium refuses while it has no finished frame, such as just after another page's 3D view closed.
            page.wait_for_timeout(500)
    print(f"Screenshot unavailable: {path.name}", flush=True)


ROOT = Path(__file__).resolve().parents[1]
PROMPT = (
    "Create an 800m cyberpunk city at night with a river, 12 futuristic buildings, "
    "magenta and cyan neon signs, 8 vehicles, 24 streetlights, vending machines and trees."
)
# A light world for the tests that aren't about generation: 11 objects, no roads.
TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
SMALL_WORLD = "A 200 m meadow at noon with 3 cottages, 2 benches and 6 trees."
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


@contextmanager
def running_app(log_path: Path) -> Iterator[str]:
    """Start the real app with a throwaway data folder and no model; yields its address."""
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory(prefix="p2w-e2e-", ignore_cleanup_errors=True) as temporary:
        data_dir = Path(temporary)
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
        with log_path.open("w", encoding="utf-8") as log:
            server = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", "backend",
                 "--host", "127.0.0.1", "--port", str(port)],
                cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
            )
            try:
                wait_for_server(server, base)
                yield base
            finally:
                server.terminate()
                try:
                    server.wait(15)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait()


def project_ids(base: str) -> set[str]:
    return {project["id"] for project in httpx.get(f"{base}/api/projects", timeout=10).json()["projects"]}


class Studio:
    """What a test gets: a page, the API's address and a folder for pictures."""

    def __init__(self, page: Page, base: str, out: Path) -> None:
        self.page = page
        self.base = base
        self.out = out

    def shot(self, name: str) -> None:
        save_screenshot(self.page, self.out / f"{name}.png")

    def hold_view(self, hold: bool) -> None:
        self.page.evaluate("hold => window.holdFrames(hold)", hold)

    def button(self, name: str):
        return self.page.get_by_role("button", name=name, exact=True)

    def open_world(self, prompt: str = SMALL_WORLD) -> dict:
        """Make a world through the API and open the studio on it."""
        projects = f"{self.base}/api/projects"
        project = httpx.post(projects, json={"name": "Browser test"}, timeout=10).json()
        response = httpx.post(f"{projects}/{project['id']}/blueprint", json={"prompt": prompt}, timeout=60)
        response.raise_for_status()
        self.page.goto(f"{self.base}/#/world/{project['id']}")
        self.wait_until_drawn()
        return response.json()

    def pick_first(self, said: str) -> None:
        """Take the first of the designs that an answer shows, and put it in the middle of the view."""
        designs = self.page.get_by_role("dialog", name="Pick a design")
        designs.wait_for(timeout=GENERATION_TIMEOUT_MS)
        expect(self.page.locator(".prompt__answer").last).to_contain_text(said)
        pick = designs.get_by_role("button", name=re.compile("^Pick ")).first
        expect(pick).to_be_enabled(timeout=60_000)
        pick.click()
        self.button("In the middle of the view").click(timeout=WAIT_MS)
        expect(self.page.get_by_role("group", name=re.compile("^Place "))).to_have_count(0, timeout=60_000)

    def wait_until_drawn(self) -> None:
        # The view sets this once the world's objects are built and a frame is drawn.
        # A slow machine took longer than 30 seconds to draw the first frame on Dec 25.
        self.page.locator(".viewport[data-drawn=true]").wait_for(timeout=WAIT_MS)
        expect(self.page.get_by_role("button", name="Play world")).to_be_enabled(timeout=WAIT_MS)

    def keep_captions(self) -> None:
        """Remember every line that Play shows from now on. A line is gone after seven seconds, and a slow machine can
        need that long for a single picture, so looking for it on the page comes too late (run 53296052533)."""
        self.page.evaluate("""() => {
          const kept = window.captionsSeen = [];
          const read = () => {
            const line = document.querySelector(".play__caption")?.textContent;
            if (line && line !== kept.at(-1)) kept.push(line);
          };
          new MutationObserver(read).observe(document.body, { childList: true, subtree: true, characterData: true });
          read();
        }""")

    def wait_for_caption(self, text: str) -> None:
        self.page.wait_for_function("text => window.captionsSeen.includes(text)", arg=text, timeout=WAIT_MS)

    def tab(self, name: str):
        return self.page.get_by_role("tab", name=name, exact=True)

    def saves_edit(self, button: str, what: str) -> dict:
        """Press a button that saves an edit; return the command it sent."""
        with self.page.expect_response(
            lambda response: response.url.endswith("/edits") and response.request.method == "POST"
        ) as saved:
            self.button(button).click()
        return self.command(saved.value, what)

    def saves_slider(self, label: str, key: str, what: str) -> dict:
        """Hold an arrow key on a slider for a moment; return the one command it sent when let go."""
        slider = self.page.get_by_role("slider", name=label, exact=True)
        sent: list[str] = []
        self.page.on("request", lambda request: request.url.endswith("/edits") and sent.append(request.url))
        with self.page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
            slider.focus()
            for _ in range(5):
                self.page.keyboard.down(key)
            assert not sent, f"{what} was saved while the key was still down"
            self.page.keyboard.up(key)
        assert len(sent) == 1, f"{what} was saved {len(sent)} times"
        return self.command(saved.value, what)

    @staticmethod
    def command(response, what: str) -> dict:
        assert response.ok, f"{what} could not be saved (HTTP {response.status}): {response.text()}"
        return response.request.post_data_json["commands"][0]


def speed_test(page: Page, timeout_ms: int = 90_000) -> dict:
    """Press the open Speed tab's test button, let the world fly by, and return what it measured."""
    # From the page, so it also works while a picture of the world alone hides the studio.
    page.evaluate("""() => {
      const button = [...document.querySelectorAll("button")].find((b) => /^Test (this world|again)$/.test(b.textContent.trim()));
      if (!button) throw new Error("the studio has no speed test");
      button.click();
    }""")
    page.wait_for_function("[...document.querySelectorAll('button')].some((b) => b.textContent.startsWith('Flying through'))")
    result = page.locator("[data-speed]")
    result.wait_for(state="attached", timeout=timeout_ms)
    return json.loads(result.get_attribute("data-speed") or "null")


def what_is_slow(page: Page, timeout_ms: int = 90_000) -> dict:
    """Let the open Speed tab find what the picture is made of, and check that every line says what to do."""
    page.get_by_role("button", name="Find what's slow").click()
    found = page.locator("[data-costs]")
    found.wait_for(timeout=timeout_ms)
    costs = json.loads(found.get_attribute("data-costs") or "null")
    # A processor draws here, so the times themselves mean nothing. The triangles don't depend on it.
    triangles = {part["name"]: part["triangles"] for part in costs["parts"]}
    assert costs["frame"] > 0 and triangles.get("ground", 0) > 0, f"the ground costs nothing: {costs}"
    assert 0 < len(costs["things"]) <= 10, f"the list of heavy things is off: {costs['things']}"
    assert all(line["tip"] for line in [*costs["parts"], *costs["things"]]), f"a line without a suggestion: {costs}"
    first = page.get_by_role("list", name="The heaviest things").get_by_role("button").first
    first.click()
    page.get_by_role("button", name="Look again").wait_for()
    return costs


def prompt_to_scene(studio: Studio) -> str:
    page, base = studio.page, studio.base
    page.goto(base)
    before = project_ids(base)
    page.get_by_role("heading", name="What do you want to build?").wait_for(timeout=WAIT_MS)
    studio.shot("home")
    page.get_by_label("Describe a world").fill(PROMPT)
    studio.button("Generate").click()
    page.wait_for_url(re.compile(r"#/world/"), timeout=GENERATION_TIMEOUT_MS)

    created = project_ids(base) - before
    assert len(created) == 1, f"expected one new project, found {len(created)}"
    project = httpx.get(f"{base}/api/projects/{created.pop()}", timeout=10).json()
    reported = project["preview"]["stats"]["object_count"]
    assert reported > 0, "the API reports an empty scene"
    # No model runs in this test, and the studio says so beside the world's name.
    studio.button("Built without AI").wait_for(timeout=WAIT_MS)

    # Let the viewport build the detailed assets and draw a few frames.
    studio.wait_until_drawn()
    page.wait_for_timeout(2000)
    studio.button("Details").click()
    studio.tab("World").click()
    overview = page.get_by_role("tabpanel", name="World").inner_text()
    shown = re.search(r"([\d,]+)\s*objects in the world", overview)
    assert shown and number(shown.group(1)) == reported, f"the API reports {reported} objects: {overview!r}"
    studio.tab("Speed").click()
    perf = page.get_by_role("tabpanel", name="Speed").inner_text()
    triangles = re.search(r"([\d,]+)\s*triangles", perf)
    draw_calls = re.search(r"([\d,]+)\s*draw calls", perf)
    assert triangles and number(triangles.group(1)) > 0, f"no triangles drawn: {perf!r}"
    assert draw_calls and number(draw_calls.group(1)) > 0, f"no draw calls: {perf!r}"
    # A processor draws here, so the numbers only prove that the test runs to its end.
    speed = speed_test(page)
    assert speed["frames"] > 0 and speed["fps"] > 0 and speed["level"] == "low", f"the speed test measured nothing: {speed}"

    canvas = page.locator(".viewport canvas").first
    place, world = page.locator(".viewport").first.bounding_box(), canvas.bounding_box()
    assert all(abs(place[key] - world[key]) < 2 for key in place), f"the world doesn't fill its place: {world} in {place}"
    png = canvas.screenshot(path=str(studio.out / "viewport.png"))
    stats = page.evaluate(PIXEL_STATS, base64.b64encode(png).decode("ascii"))
    assert stats["colours"] >= 64, f"the canvas looks blank: {stats}"
    assert stats["dominant"] < 0.85, f"one colour fills the canvas: {stats}"
    assert stats["lumaStd"] >= 8, f"the canvas has almost no contrast: {stats}"
    studio.shot("studio")
    what_is_slow(page)
    studio.shot("what-is-slow")
    return (
        f"{reported:,} objects in the studio and the API, {triangles.group(1)} triangles, "
        f"{draw_calls.group(1)} draw calls, {stats['colours']} colours on the canvas"
    )


def picture_file(colour: Callable[[float, float], tuple[int, int, int]], width: int = 320, height: int = 200) -> bytes:
    """A PNG, painted by a function of the place in the picture, from 0 to 1 across and down."""
    rows = b"".join(b"\0" + bytes(part for x in range(width) for part in colour(x / width, y / height)) for y in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def from_a_picture(studio: Studio) -> str:
    """A photo of snowy mountains becomes words, and the words a world. No model runs here, so only its colours count."""
    page, base = studio.page, studio.base
    page.goto(base)
    before = project_ids(base)

    def mountains(x: float, y: float) -> tuple[int, int, int]:
        top = 0.2 + abs((x * 3) % 1 - 0.5) * 0.7
        return (120, 170, 225) if y < top else (245, 246, 250) if y < 0.62 else (120, 118, 116)

    prompt = page.get_by_label("Describe a world")
    prompt.fill("Give it a bridge")
    files = page.get_by_label("Picture for a new world")
    files.set_input_files({"name": "notes.png", "mimeType": "image/png", "buffer": b"not a picture"})
    page.get_by_text("can't read this file as a picture").wait_for(timeout=WAIT_MS)
    files.set_input_files({"name": "alps.png", "mimeType": "image/png", "buffer": picture_file(mountains)})
    page.get_by_text("Read from its colours, without AI").wait_for(timeout=WAIT_MS)
    words = prompt.input_value()
    assert words.startswith("Give it a bridge. Snow-capped mountains"), f"the picture became {words!r}"
    studio.shot("picture")
    studio.button("Generate").click()
    page.wait_for_url(re.compile(r"#/world/"), timeout=GENERATION_TIMEOUT_MS)
    created = project_ids(base) - before
    assert len(created) == 1, f"expected one new project, found {len(created)}"
    terrain = httpx.get(f"{base}/api/projects/{created.pop()}", timeout=10).json()["blueprint"]["terrain"]
    assert (terrain["preset"], terrain["snow"]) == ("mountains", "peaks"), f"the world isn't like the picture: {terrain}"
    return "a file that is no picture is refused, and a photo of snowy mountains becomes a world with them"


def home_screen(studio: Studio) -> str:
    page = studio.page
    with page.expect_response(lambda response: response.url.endswith("/picture"), timeout=60_000) as pictured:
        world = studio.open_world()
    assert pictured.value.ok, f"the world's picture was not saved (HTTP {pictured.value.status})"
    studio.button("Home").click()
    worlds = page.get_by_role("region", name="Your worlds")
    cards = worlds.locator(".world-card")
    first = cards.first
    expect(first.locator("img")).to_have_js_property("complete", True, timeout=WAIT_MS)
    assert first.locator("img").evaluate("img => img.naturalWidth") == 640, "the picture didn't load"
    before = cards.count()

    options = page.get_by_role("button", name=f"{world['name']} options", exact=True).first
    options.click()
    page.get_by_role("menuitem", name="Duplicate").click()
    expect(cards).to_have_count(before + 1, timeout=WAIT_MS)
    studio.button(f"{world['name']} copy options").click()
    page.get_by_role("menuitem", name="Rename").click()
    name = page.get_by_label("Name", exact=True)
    expect(name).to_be_focused()  # ready to type over
    name.fill("Second meadow")
    studio.button("Rename").click()
    worlds.get_by_text("Second meadow", exact=True).wait_for(timeout=WAIT_MS)
    studio.button("Second meadow options").click()
    page.get_by_role("menuitem", name="Delete").click()
    expect(cards).to_have_count(before, timeout=WAIT_MS)
    studio.button("Undo").click()
    expect(cards).to_have_count(before + 1, timeout=WAIT_MS)
    studio.shot("home-worlds")

    # With many worlds, a box finds one by its name.
    options.click()
    for _ in range(max(0, 9 - cards.count())):
        with page.expect_response(lambda response: response.url.endswith("/duplicate")):
            page.get_by_role("menuitem", name="Duplicate").click()
        options.click()
    page.keyboard.press("Escape")
    find = page.get_by_role("searchbox", name="Search your worlds")
    find.fill("second MEADOW")
    expect(cards).to_have_count(1)
    find.fill("")
    page.get_by_label("Sort by").select_option("Name")
    studio.shot("home-many-worlds")
    page.get_by_label("Sort by").select_option("Last change")
    first.get_by_role("button").first.click()
    studio.wait_until_drawn()
    page.go_back()
    page.get_by_role("heading", name="What do you want to build?").wait_for(timeout=WAIT_MS)

    # The place that ships with the studio opens as a world of one's own.
    page.locator(".world-card", has_text="The clearing").first.get_by_role("button").first.click()
    page.wait_for_url(re.compile(r"#/world/"), timeout=WAIT_MS)
    studio.wait_until_drawn()
    place = httpx.get(f"{studio.base}/api/projects/{page.url.rsplit('/', 1)[1]}", timeout=10).json()
    assert {"Old tree", "Cottage", "Bench"} <= {item["label"] for item in place["preview"]["objects"]}, "another world opened"
    studio.shot("the-clearing")

    # It comes with places to look from, and keeps the ones that people add.
    page.get_by_role("button", name="Views you keep").click()
    views = page.get_by_role("dialog", name="Views")
    views.get_by_role("button", name="The old tree", exact=True).click()
    views.get_by_role("textbox", name="Name", exact=True).fill("From the bench")
    with page.expect_response(lambda response: response.url.endswith("/edits")):
        views.get_by_role("button", name="Keep this view").click()
    expect(views.get_by_role("button", name="From the bench", exact=True)).to_be_visible(timeout=WAIT_MS)
    page.keyboard.press("Escape")
    page.go_back()
    page.get_by_role("heading", name="What do you want to build?").wait_for(timeout=WAIT_MS)

    page.keyboard.press("?")
    settings = page.get_by_role("dialog", name="Settings")
    settings.get_by_text("Paste at the pointer").wait_for(timeout=WAIT_MS)
    expect(settings).to_be_focused()  # not its close button, which would show a ring and a hint
    studio.shot("settings-shortcuts")
    studio.tab("View").click()
    page.get_by_label("Field of view value").fill("70")
    studio.shot("settings")
    page.reload()
    studio.button("Settings").click()
    expect(page.get_by_label("Field of view value")).to_have_value("70")
    return "a picture of the world, a copy, a new name, a delete undone, Back, the clearing, and settings that stay"


def play_the_world(studio: Studio) -> str:
    page = studio.page
    studio.open_world()
    page.get_by_role("button", name="Play world").click()
    page.get_by_role("list", name="Controls").wait_for(timeout=WAIT_MS)
    expect(page.get_by_role("button", name="Play world")).to_have_count(0)
    # A narrow window keeps every hint inside it, each on one line.
    page.set_viewport_size({"width": 390, "height": 844})
    hints = page.evaluate("""() => [...document.querySelectorAll('.play__hints li')].map((hint) => {
        const { left, right } = hint.getBoundingClientRect(), key = hint.querySelector('kbd');
        return { text: hint.textContent, inside: left >= 0 && right <= innerWidth, tall: key.offsetHeight };
    })""")
    assert hints and all(hint["inside"] and hint["tall"] < 28 for hint in hints), hints
    studio.shot("play-narrow")
    page.set_viewport_size({"width": 1600, "height": 900})
    page.keyboard.press("e")
    page.get_by_text("Guide: Welcome!").wait_for()
    page.keyboard.down("w")
    page.wait_for_timeout(500)
    page.keyboard.up("w")
    page.keyboard.press("Space")
    page.wait_for_timeout(150)
    studio.shot("play")
    menu = page.get_by_role("dialog", name="Paused")
    page.keyboard.press("Escape")
    menu.get_by_role("button", name="First person").click()
    menu.get_by_role("button", name="Third person").click()
    menu.get_by_role("button", name="Pause daylight").click()
    expect(menu.get_by_role("button", name="Run daylight")).to_be_visible()
    expect(menu.get_by_role("button", name="Create quest")).to_have_count(0)
    menu.get_by_role("button", name="Save my place").click()
    menu.get_by_text("Your place is saved.").wait_for()
    menu.get_by_role("button", name="Go to my saved place").click()
    menu.get_by_text("You're back at your saved place.").wait_for()
    studio.shot("play-menu")
    menu.get_by_role("button", name="Keep playing").click()
    expect(menu).to_have_count(0)
    page.keyboard.press("Escape")
    menu.get_by_role("button", name="Take a photo").click()
    photo = page.get_by_role("complementary", name="Photo")
    photo.get_by_role("slider", name="Lens").fill("85")
    photo.get_by_role("slider", name="Blur").fill("60")
    photo.get_by_text("Double-click something to focus on it.").wait_for()
    studio.shot("photo")
    page.keyboard.press("Escape")
    expect(photo).to_have_count(0)
    page.keyboard.press("Escape")
    menu.get_by_role("button", name="Leave the world").click()
    expect(page.get_by_role("button", name="Play world")).to_be_enabled()
    return "movement, jump, the menu, camera, daylight, save and load, photo mode, and leaving"


def houses_from_chat(studio: Studio) -> str:
    """A house to explore, asked for in the chat and swapped for another design (#523)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    project = studio.open_world("A flat 200 m meadow with no people")

    def houses() -> list[dict]:
        now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]["objects"]
        return [item for item in now if item["kind"] == "building"]

    assert not houses(), "the meadow has buildings already"
    prompt = page.get_by_label("Change this world")
    prompt.fill("Create a creepy and scary big house or mansion so I explore")
    prompt.press("Enter")
    # Several designs come first, and nothing is built until one is picked and has its place.
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(500)
    studio.shot("house-designs")
    assert not houses(), "a house was built before a design was picked"
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    bar = page.get_by_role("group", name=re.compile("^Place "))
    world = page.locator(".viewport canvas").first.bounding_box()
    page.mouse.move(world["x"] + world["width"] * 0.45, world["y"] + world["height"] * 0.55)
    page.wait_for_timeout(800)
    studio.shot("house-carried")
    page.mouse.click(world["x"] + world["width"] * 0.5, world["y"] + world["height"] * 0.55)
    expect(bar).to_have_count(0, timeout=60_000)
    [first] = houses()
    assert first["asset"]["params"]["mood"] == "spooky", first
    page.get_by_role("complementary", name=first["label"]).wait_for(timeout=WAIT_MS)
    page.wait_for_timeout(1500)
    studio.shot("scary-house")
    page.get_by_role("button", name=re.compile("^See the designs")).click()
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    designs.get_by_role("button", name=re.compile("^Pick ")).nth(1).click()
    expect(designs).to_have_count(0, timeout=60_000)
    [second] = houses()
    assert (second["id"], second["label"]) != (first["id"], first["label"]), "the design wasn't swapped"
    assert second["position"][0] == first["position"][0] and second["position"][2] == first["position"][2], (first, second)
    # What waits in its front room is chosen by hand.
    panel = page.get_by_role("complementary", name=second["label"])
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        panel.get_by_label("In the front room").select_option("chest")
    assert Studio.command(saved.value, "What waits in the house")["surprise"] == "chest"
    assert houses()[0]["asset"]["params"]["surprise"] == "chest"
    # One that isn't placed waits in Created.
    prompt.fill("Create a small brick house")
    prompt.press("Enter")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    bar.wait_for(timeout=WAIT_MS)
    page.keyboard.press("Escape")
    expect(bar).to_have_count(0)
    expect(page.get_by_text("waits in Created, under Add.")).to_be_visible(timeout=WAIT_MS)
    assert len(houses()) == 1, "a house that was kept for later stands in the world"
    return "designs first, a scary house carried to its place, another in its stead, a chest inside, and one kept for later"


def ocean_and_bridge(studio: Studio) -> str:
    """One sentence with three wishes: the sea, a bridge, and a mansion where the bridge ends (#550)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    project = studio.open_world("A flat 300 m meadow with no people")

    def now() -> dict:
        return httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]

    def bridges() -> list[dict]:
        return [item for item in now()["objects"] if (item.get("asset") or {}).get("archetype") == "bridge"]

    prompt = page.get_by_label("Change this world")
    prompt.fill("create an ocean with a bridge that goes to a horror mansion")
    prompt.press("Enter")
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(500)
    studio.shot("ocean-mansions")
    world = now()
    assert world["water"]["kind"].startswith("sea") and world["ocean"]["island"], world["water"]
    assert len(bridges()) == 1, "the bridge isn't there"
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    [mansion] = [item for item in now()["objects"] if item["kind"] == "building"]
    assert [mansion["position"][0], mansion["position"][2]] == world["ocean"]["island"]["at"], mansion["position"]
    page.get_by_role("complementary", name=mansion["label"]).wait_for(timeout=WAIT_MS)
    page.wait_for_timeout(2500)
    studio.shot("ocean-mansion-on-its-island")
    # The same sea by hand: another side, and the mansion and its bridge go along.
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Water", exact=True).click()
    side = page.get_by_label("Side", exact=True)
    other = next(name for name in ("north", "south", "east", "west") if name != world["ocean"]["side"])
    with page.expect_response(lambda response: response.url.endswith("/edits"), timeout=120_000) as saved:
        side.select_option(other)
    assert Studio.command(saved.value, "The side of the ocean")["side"] == other
    world = now()
    [mansion] = [item for item in world["objects"] if item["kind"] == "building"]
    assert world["ocean"]["side"] == other
    assert abs(mansion["position"][0] - world["ocean"]["island"]["at"][0]) < 1, "the mansion stayed behind"
    page.wait_for_timeout(2500)
    studio.shot("ocean-on-another-side")
    return "one sentence made the sea, a bridge and four mansions to pick from, and the sea moved by hand"


def walls_of_any_size(studio: Studio) -> str:
    """A wall from a sentence, given a door and another height by hand, and drawn further around a corner (#536)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    project = studio.open_world("A flat 200 m meadow with no people")

    def walls() -> list[dict]:
        now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]["objects"]
        return [item for item in now if item.get("prop_kind") == "wall"]

    prompt = page.get_by_label("Change this world")
    prompt.fill("Add a stone wall 6 m long and 3 m high")
    prompt.press("Enter")
    studio.pick_first("6 m long, 3 m high")
    [wall] = walls()
    assert wall["size"][:2] == [6, 3], wall
    panel = page.get_by_role("complementary", name=wall["label"])
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        panel.get_by_label("Opening", exact=True).select_option("door")
    assert Studio.command(saved.value, "The door")["wall"]["opening"] == "door"
    command = studio.saves_slider("Height (m)", "ArrowRight", "The height")
    assert command["size"][1] > 3 and command["size"][0] == 6 and command["wall"]["opening"] == "door", command
    page.wait_for_timeout(800)
    studio.shot("wall-with-a-door")
    panel.get_by_role("button", name="Draw it further").click()
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    for across, down in ((0.35, 0.55), (0.5, 0.62), (0.62, 0.58)):
        page.mouse.click(box["x"] + box["width"] * across, box["y"] + box["height"] * down)
        page.wait_for_timeout(300)
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        panel.get_by_role("button", name="Finish").click()
    assert saved.value.ok, f"the walls were not saved (HTTP {saved.value.status}): {saved.value.text()}"
    made = walls()
    assert len(made) >= 3, f"no walls were drawn: {[item['size'] for item in made]}"
    # Two that cross at a corner differ by a hair, or their tops would flicker.
    others = [item["size"] for item in made if abs(item["size"][1] - made[0]["size"][1]) > 0.05
              or abs(item["size"][2] - made[0]["size"][2]) > 0.05]
    assert not others, f"the new walls are of another height or thickness: {others} beside {made[0]['size']}"
    page.wait_for_timeout(800)
    studio.shot("walls-drawn")
    return "a wall of the size that was said, with a door and more height by hand, and two more drawn from its end"


def made_for_every_world(studio: Studio) -> str:
    """Something asked for in Add is made by the chat, and waits under Created in another world too (#534)."""
    page = studio.page
    studio.open_world("A flat 200 m meadow with no people")
    studio.button("Add").click()
    ask = page.get_by_label("What do you want to add?")
    ask.fill("stone wall 5 m long and 1 m high")
    ask.press("Enter")
    studio.pick_first("5 m long, 1 m high")
    world = studio.open_world("Another flat 200 m meadow with no people")
    page.reload()  # Only the end of the address changed, so the first world's panel would still be open.
    studio.wait_until_drawn()
    if studio.button("Add").get_attribute("aria-pressed") != "true":
        studio.button("Add").click()
    studio.tab("Created").click()
    card = page.get_by_role("button", name="Add Stone wall", exact=True).first
    with page.expect_response(lambda response: response.url.endswith("/edits")) as added:
        card.click()
    [wall] = [item for item in added.value.json()["project"]["preview"]["objects"] if item.get("prop_kind") == "wall"]
    assert wall["size"][:2] == [5, 1], f"another wall came to {world['name']}: {wall['size']}"
    studio.shot("add-created")
    return "a wall asked for in Add stood in one world, and came from Created into another one"


def chat_and_undo(studio: Studio) -> str:
    page = studio.page
    page.emulate_media(reduced_motion="reduce")  # The camera jumps, so the next click finds what it looks at.
    studio.open_world()
    prompt = page.get_by_label("Change this world")
    prompt.fill("Add a modern building 10 feet tall with white walls.")
    prompt.press("Enter")
    link = page.locator(".prompt__link", has_text="Modern building")
    link.wait_for(timeout=GENERATION_TIMEOUT_MS)
    expect(page.locator(".prompt__answer")).to_have_text("Added a modern building.")
    # The new building is looked at right away, so it is what a click in the middle selects.
    world = page.locator(".viewport canvas").first.bounding_box()
    page.mouse.click(world["x"] + world["width"] / 2, world["y"] + world["height"] * 0.47)
    page.get_by_role("complementary", name="Modern building").wait_for(timeout=WAIT_MS)
    studio.button("Clear selected object").click()
    studio.shot("chat")
    link.click()
    page.get_by_role("complementary", name="Modern building").wait_for(timeout=WAIT_MS)
    page.reload()
    studio.button("Conversation").click()
    link.wait_for(timeout=WAIT_MS)
    studio.button("Undo").click()
    link.wait_for(state="detached", timeout=WAIT_MS)
    # The scene updates before the restore request finishes refreshing the project
    # list. Wait until the controls can accept another edit before sending the shortcut.
    expect(studio.button("Redo")).to_be_enabled(timeout=WAIT_MS)
    page.keyboard.press("Control+y")
    link.wait_for(timeout=WAIT_MS)
    answers = page.locator(".prompt__answer")
    more = {"Add three streetlights.": "Added 3 streetlights.", "Make it dusk": "It's dusk now.",
            "Add two benches": "Added 2 benches.", "Make it foggy": "It's foggy now."}
    for number, (message, answer) in enumerate(more.items(), start=2):
        expect(prompt).to_be_enabled(timeout=WAIT_MS)
        prompt.fill(message)
        prompt.press("Enter")
        expect(answers).to_have_count(number, timeout=GENERATION_TIMEOUT_MS)
        expect(answers.last).to_have_text(answer)
    for message in ("Make it foggy", "Add two benches"):
        page.get_by_role("button", name=f"Undo: {message}").click(timeout=WAIT_MS)
        page.get_by_role("button", name=f"Redo: {message}").wait_for(timeout=WAIT_MS)
    expect(page.locator(".prompt__answer--undone")).to_have_count(2)
    studio.shot("chat-undone")
    studio.button("Details").click()
    studio.tab("History").click()
    page.get_by_text("5 changes", exact=True).wait_for(timeout=WAIT_MS)
    studio.shot("edit-history")
    return "five changes by chat, one selected by its link and kept after a reload, two undone from their answers"


def things_that_do_something(studio: Studio) -> str:
    """Make a crate something to pick up, from its panel, and pick it up in Play."""
    page = studio.page
    world = studio.open_world()
    project = world["id"]
    edits = f"{studio.base}/api/projects/{project}/edits"
    house = next(item for item in world["preview"]["objects"] if item["kind"] == "building")
    (x, y, z), turn, away = house["position"], house["rotation_y"], house["size"][2] / 2 + 6
    x, z = x + math.sin(turn) * away, z + math.cos(turn) * away
    crate = {"type": "add_object", "kind": "crate", "label": "Lost crate", "position": [x, y, z], "size": [1, 1, 1]}
    httpx.post(edits, json={"commands": [crate]}, timeout=30).raise_for_status()
    page.reload()
    studio.wait_until_drawn()
    studio.button("Objects").click()
    page.locator(".objects__row", has_text="Lost crate").click()
    page.get_by_text("In Play", exact=True).click()
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_label("What it does").select_option("pick_up")
    studio.command(saved.value, "What it does")
    expect(page.get_by_label("Worth")).to_have_value("1", timeout=WAIT_MS)
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        studio.button("Add a rule").click()
    rule = studio.command(saved.value, "The rule")["parts"]["rules"][0]
    assert rule["when"] == "near" and rule["do"][0]["act"] == "say", rule
    studio.shot("behaviour")

    page.get_by_role("button", name="Play world").click()
    page.get_by_text("0 / 1").wait_for(timeout=WAIT_MS)
    page.evaluate("""([slot, seed, x, z]) => localStorage.setItem(slot, JSON.stringify({
      version: 1, seed, position: { x, z, yaw: 0, pitch: 0.1, time: 0.5, firstPerson: false, cycle: false },
    }))""", [f"p2w-play-{project}", world["preview"]["terrain"]["seed"], x, z])
    page.keyboard.press("Escape")
    menu = page.get_by_role("dialog", name="Paused")
    menu.get_by_role("button", name="Go to my saved place").click()
    studio.keep_captions()
    menu.get_by_role("button", name="Keep playing").click()
    page.get_by_text("1 / 1").wait_for(timeout=WAIT_MS)
    studio.wait_for_caption("Lost crate: Hello!")
    studio.shot("picked-up")
    return "a crate was made something to pick up, with a rule that speaks, and picked up in Play"


def surface_materials(studio: Studio) -> str:
    page = studio.page
    # People have no surface to pick, so this needs something that was built.
    building = next(item for item in studio.open_world()["preview"]["objects"] if item["kind"] == "building")
    studio.button("Objects").click()
    page.locator(".objects__row", has_text=building["label"]).first.click()
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_label("Walls").select_option("Brick")
    changed = next(item for item in saved.value.json()["project"]["preview"]["objects"] if item["id"] == building["id"])
    assert changed["asset"]["params"]["wall_material"] == "brick", "the walls aren't brick"
    assert changed["asset"]["params"]["floors"] == building["asset"]["params"]["floors"], "it lost its floors"
    studio.shot("building")
    page.get_by_text("Surface", exact=True).click()
    command = studio.saves_edit("Brick", "Object material")
    assert set(command["material"]["maps"]) == {"base_color", "roughness", "normal"}, "the brick pictures weren't sent"
    studio.shot("material-editor")
    before = command["material"]["roughness"]
    command = studio.saves_slider("Roughness", "ArrowLeft", "Roughness")
    assert command["material"]["roughness"] < before, command["material"]["roughness"]
    studio.button("Close objects").click()
    page.keyboard.press("Escape")
    studio.button("Ground").click()
    command = studio.saves_edit("Gravel", "Terrain material")
    assert command["type"] == "set_terrain_material" and command["material"]["maps"]["base_color"]
    studio.shot("ground")
    studio.saves_edit("Natural ground", "The natural ground")
    return ("a house got brick walls by hand, bricks were picked from their picture and tuned with a slider, "
            "and the ground turned to gravel and back")


def surface_goes_out(studio: Studio) -> str:
    """Take brick walls to a paint program and back: they look changed, keep their size, and one undo takes them off."""
    page = studio.page
    building = next(item for item in studio.open_world()["preview"]["objects"] if item["kind"] == "building")
    studio.button("Objects").click()
    page.locator(".objects__row", has_text=building["label"]).first.click()
    page.get_by_text("Surface", exact=True).click()
    first = studio.saves_edit("Brick", "Object material")["material"]
    further = page.locator(".editor").get_by_role("button", name="Take it further")
    further.scroll_into_view_if_needed()
    further.click()
    choose = page.get_by_role("dialog", name="Take Brick further")
    expect(choose.get_by_role("radio", name="Krita")).to_be_checked()
    studio.shot("take-a-surface-further")
    choose.get_by_role("button", name="Get the pictures ready").click()
    window = page.get_by_role("dialog", name="Brick in Krita")
    folder = Path(window.locator(".further__place").inner_text(timeout=WAIT_MS))
    names = {path.name for path in folder.iterdir()}
    sent = {f"T_Brick_{kind}.png" for kind in ("BaseColor", "Normal", "Roughness", "Preview")}
    assert sent <= names, sorted(names)
    wide = struct.unpack(">I", (folder / "T_Brick_BaseColor.png").read_bytes()[16:20])[0]
    assert wide == 1024, f"the picture went out {wide} pixels wide"
    expect(window.get_by_text("Nothing in the folder has changed yet.")).to_be_visible()

    def paint(name: str, how: str) -> None:
        """What a paint program would do: open a picture, change it and save it under the same name."""
        data = base64.b64encode((folder / name).read_bytes()).decode()
        painted = page.evaluate("""async ([data, how]) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const canvas = document.createElement("canvas");
            [canvas.width, canvas.height] = [image.width, image.height];
            const pen = canvas.getContext("2d");
            pen.drawImage(image, 0, 0);
            if (how === "spot") {
                pen.fillStyle = "#2f6b3a";
                pen.beginPath();
                pen.arc(canvas.width / 2, canvas.height / 2, canvas.width / 5, 0, 7);
                pen.fill();
            } else {
                const dots = pen.getImageData(0, 0, canvas.width, canvas.height);
                for (let i = 1; i < dots.data.length; i += 4) dots.data[i] = 255 - dots.data[i];
                pen.putImageData(dots, 0, 0);
            }
            return canvas.toDataURL("image/png").split(",")[1];
        }""", [data, how])
        (folder / name).write_bytes(base64.b64decode(painted))

    paint("T_Brick_BaseColor.png", "spot")
    # Unreal and DirectX want the green of the bumps the other way round, and many programs save it so.
    paint("T_Brick_Normal.png", "green")
    use = window.get_by_role("button", name="Use it")
    expect(use).to_be_visible(timeout=WAIT_MS)
    expect(window.get_by_text("Color, Bumps changed.")).to_be_visible(timeout=WAIT_MS)
    expect(window.get_by_text("so it was turned round")).to_be_visible()
    for label in ("Now", "Changed"):
        expect(window.get_by_role("img", name=f"{label}, on a ball and a wall")).to_be_visible(timeout=WAIT_MS)
    studio.shot("surface-came-back")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        use.click()
    worn = next(item for item in saved.value.json()["project"]["preview"]["objects"] if item["id"] == building["id"])["material"]
    window.wait_for(state="detached")
    assert worn["uv_scale"] == first["uv_scale"], "the bricks changed their size"
    assert worn["maps"]["roughness"] == first["maps"]["roughness"], "the roughness changed, and nobody touched it"
    for channel in ("base_color", "normal"):
        picture = httpx.get(f"{studio.base}/api/pictures/{worn['maps'][channel]}", timeout=30)
        assert picture.status_code == 200 and picture.content[:4] == b"\x89PNG", (channel, picture.status_code)
    studio.button("Close objects").click()
    page.wait_for_timeout(1500)
    studio.shot("painted-walls")
    with page.expect_response(lambda response: response.url.endswith("/undo")) as undone:
        studio.button("Undo").first.click()
    back = next(item for item in undone.value.json()["preview"]["objects"] if item["id"] == building["id"])["material"]
    assert back["maps"] == first["maps"], "the first bricks didn't come back"
    return "brick went out as pictures, came back with a green spot and its bumps turned the right way, and one undo took it off"


def plants(studio: Studio) -> str:
    """Plant and clear with a brush, straight on the ground."""
    page = studio.page
    world = studio.open_world()
    studio.button("Plants").click()
    studio.button("Shrub").click()
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    x, y = box["x"] + box["width"] * 0.4, box["y"] + box["height"] * 0.6

    def stroke() -> dict:
        with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + 120, y + 20, steps=5)
            studio.shot("plants")
            page.mouse.up()
        assert saved.value.ok, f"the stroke was not saved (HTTP {saved.value.status}): {saved.value.text()}"
        return saved.value.json()

    planted = stroke()
    ids = planted["changes"][0]["object_ids"]
    assert len(ids) >= 8, f"only {len(ids)} plants grew"
    studio.button("Clear").click()
    left = {item["id"] for item in stroke()["project"]["preview"]["objects"]}
    assert not left & set(ids) or len(left & set(ids)) < len(ids), "nothing was cleared"
    studio.button("Close plants").click()
    return f"{len(ids)} shrubs planted in one stroke beside {len(world['preview']['objects'])} objects, then cleared"


def water_features(studio: Studio) -> str:
    page = studio.page
    studio.open_world()
    studio.button("Water").click()
    studio.button("River").click()
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    for across, down in ((0.35, 0.55), (0.5, 0.62), (0.62, 0.58)):
        page.mouse.click(box["x"] + box["width"] * across, box["y"] + box["height"] * down)
    studio.shot("water-editor")
    command = studio.saves_edit("Finish", "River")
    assert command["feature"]["kind"] == "river" and len(command["feature"]["points"]) == 3, command
    wide = studio.saves_slider("Width (m)", "ArrowRight", "River width")
    assert wide["feature"]["width"] > command["feature"]["width"]
    deep = studio.saves_slider("Depth (m)", "ArrowRight", "River depth")
    assert deep["feature"]["depth"] > wide["feature"]["depth"]
    return "a river was drawn in the world with three clicks, widened and deepened with sliders"


def atmosphere(studio: Studio) -> str:
    page = studio.page
    studio.open_world()
    studio.button("Sky").click()
    command = studio.saves_edit("Golden hour", "Sky")
    assert command["track"]["settings"]["hour"] == 17.2, command
    studio.shot("atmosphere-editor")
    fog = command["track"]["settings"]["fog"]
    command = studio.saves_slider("Fog", "ArrowRight", "Fog")
    assert command["track"]["settings"]["fog"] > fog
    studio.button("Undo").click()
    expect(page.get_by_label("Fog", exact=True)).to_have_value(str(fog), timeout=WAIT_MS)
    page.get_by_text("Your own looks", exact=True).click()
    expect(studio.button("Save this look")).to_be_disabled()
    page.get_by_label("Name", exact=True).fill("Test evening")
    studio.saves_edit("Save this look", "Named look")
    studio.button("Test evening").wait_for()
    studio.button("Close sky").click()
    return "a sky was picked from its picture, the fog slider saved one step that undo took back, and a look was named"


def swimming(studio: Studio) -> str:
    """Into the sea, under it and up again, how fast that goes, and what it sounds like (#556, #533)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    project = studio.open_world("A flat 300 m meadow with no people")["id"]

    def now() -> dict:
        return httpx.get(f"{studio.base}/api/projects/{project}", timeout=10).json()["preview"]

    prompt = page.get_by_label("Change this world")
    with page.expect_response(lambda response: "/chat" in response.url, timeout=120_000):
        prompt.fill("create an ocean")
        prompt.press("Enter")
    page.wait_for_function("async (url) => (await (await fetch(url)).json()).preview.water.visible",
                           arg=f"{studio.base}/api/projects/{project}", timeout=120_000)
    prompt.fill("Let people dive 20 m deep")
    prompt.press("Enter")
    page.get_by_text("dive down to 20 m", exact=False).first.wait_for(timeout=WAIT_MS)
    assert now()["swimming"] == {"speed": 1, "depth": 20, "breath": 45}, now()["swimming"]

    studio.button("Sound").click()
    page.get_by_role("combobox", name="Sound", exact=True).select_option(label="Wading, swimming and splashes")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_role("combobox", name="Which water", exact=True).select_option(label="Deep")
    command = studio.command(saved.value, "The water sounds")
    assert command == {"type": "set_sound", "of": "swim", "set": "deep"}, command
    studio.shot("water-sounds")

    # A place in the sea, well away from the edge of the world.
    world = now()
    land, level = world["terrain"], world["water"]["level_m"]
    side, size, best = land["resolution"], land["size_m"], None
    for i, height in enumerate(land["heights"]):
        x, z = (i % side / (side - 1) - 0.5) * size, (i // side / (side - 1) - 0.5) * size
        if max(abs(x), abs(z)) < size * 0.42 and level - height > 2.5 and (best is None or height < best[0]):
            best = height, x, z
    assert best, "the sea isn't deep enough to swim in"
    page.get_by_role("button", name="Play world").click()
    page.get_by_role("list", name="Controls").wait_for(timeout=WAIT_MS)
    slot = f"p2w-play-{project}"
    page.evaluate("""([slot, seed, x, z]) => localStorage.setItem(slot, JSON.stringify({
      version: 1, seed, position: { x, z, yaw: 0, pitch: 0.1, time: 0.5, firstPerson: false, cycle: false },
    }))""", [slot, land["seed"], best[1], best[2]])
    menu = page.get_by_role("dialog", name="Paused")
    page.keyboard.press("Escape")
    menu.get_by_role("button", name="Go to my saved place").click()
    menu.get_by_text("You're back at your saved place.").wait_for()
    menu.get_by_role("button", name="Keep playing").click()
    page.get_by_text("Swim up", exact=False).wait_for(timeout=WAIT_MS)
    page.keyboard.down("w")
    page.wait_for_timeout(4000)
    studio.shot("swimming")
    page.keyboard.up("w")
    air = page.get_by_role("meter", name="Air")
    expect(air).to_have_count(0)
    page.keyboard.down("c")
    air.wait_for(timeout=WAIT_MS)
    page.wait_for_timeout(3000)
    studio.shot("under-water")
    page.keyboard.up("c")
    page.keyboard.down("Space")
    expect(air).to_have_count(0, timeout=WAIT_MS)
    page.keyboard.up("Space")
    page.keyboard.press("Escape")
    menu.get_by_role("button", name="Save my place").click()
    menu.get_by_text("Your place is saved.").wait_for()
    there = page.evaluate("(slot) => JSON.parse(localStorage.getItem(slot)).position", slot)
    assert there["z"] < best[2] - 0.5, f"nobody swam anywhere: {best}, {there}"
    menu.get_by_role("button", name="Leave the world").click()
    expect(page.get_by_role("button", name="Play world")).to_be_enabled()
    return "swam in the sea, dived with a bar of air and came up again, and chose how deep people dive and which water sounds are heard"


def sound_levels(studio: Studio) -> str:
    page = studio.page
    studio.open_world()
    studio.button("Sound").click()
    command = studio.saves_slider("Steps (%)", "ArrowLeft", "The volume of the steps")
    assert command == {"type": "set_sound", "of": "steps", "volume": 0.75}, command
    page.get_by_role("combobox", name="Sound", exact=True).select_option(label="Doors")
    command = studio.saves_slider("Pitch (%)", "ArrowLeft", "The pitch of the doors")
    assert command == {"type": "set_sound", "of": "door", "pitch": 0.75}, command
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_role("combobox", name="Piece", exact=True).select_option("snow")
    assert studio.command(saved.value, "The music") == {"type": "set_music", "piece": "snow"}
    command = studio.saves_slider("Music (%)", "ArrowLeft", "The volume of the music")
    assert command["volume"] == 0.75, command
    studio.shot("sound-panel")
    page.get_by_role("textbox", name="Change this world").fill("Make the steps louder")
    page.keyboard.press("Enter")
    page.get_by_text("Set the steps to 100%", exact=False).first.wait_for(timeout=WAIT_MS)
    expect(page.get_by_role("slider", name="Steps (%)", exact=True)).to_have_value("100")
    studio.button("Undo").click()
    expect(page.get_by_role("slider", name="Steps (%)", exact=True)).to_have_value("75", timeout=WAIT_MS)
    return "the steps were turned down alone and by a sentence, the doors made deeper, and a piece of music put on and turned down"


def own_recordings(studio: Studio) -> str:
    page = studio.page
    studio.open_world()
    recording = studio.out / "boots.wav"
    with wave.open(str(recording), "wb") as file:
        file.setparams((1, 2, 8000, 0, "NONE", ""))
        # Two knocks in a second, each one fading.
        file.writeframes(b"".join(struct.pack("<h", int(20000 * math.exp(-(i % 4000) / 400) * math.sin(i * 0.9))) for i in range(8000)))
    studio.button("Sound").click()
    page.get_by_label("Use a recording", exact=True).set_input_files(recording)
    editor = page.get_by_role("dialog", name="A recording for steps on grass")
    editor.wait_for(timeout=WAIT_MS)
    end = editor.get_by_role("slider", name="End (s)", exact=True)
    end.focus()
    for _ in range(50):
        page.keyboard.press("ArrowLeft")
    editor.get_by_role("textbox", name="License").fill("CC0")
    studio.shot("sound-editor")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        editor.get_by_role("button", name="Use it").click()
    assert saved.value.ok, saved.value.text()
    kept, used = saved.value.request.post_data_json["commands"]
    assert kept["about"]["name"] == "boots" and kept["about"]["license"] == "CC0", kept
    assert used["of"] == "step-grass" and 0.4 < used["takes"][0]["end"] < 0.6, used
    editor.wait_for(state="detached")
    with page.expect_download() as download:
        page.get_by_role("button", name="Save as a file").last.click()
    with wave.open(str(download.value.path())) as file:
        seconds = file.getnframes() / file.getframerate()
    assert abs(seconds - used["takes"][0]["end"]) < 0.02, f"the saved file is {seconds:.2f} s long"
    studio.button("Take boots away").click()
    page.get_by_label("Use a recording", exact=True).wait_for(state="attached", timeout=WAIT_MS)
    return f"a WAV file became the steps on grass, cut to {seconds:.2f} s, and was saved as a file and taken away again"


def another_program(studio: Studio) -> str:
    """A sound goes to a folder on this PC, is changed there as another program would, and comes back as a version."""
    page = studio.page
    studio.open_world()
    # The chat opens the way there, with the program that was named.
    prompt = page.get_by_label("Change this world")
    prompt.fill("Open the bell sound in Audacity")
    prompt.press("Enter")
    page.get_by_role("button", name="Take it further: Open the bell sound in Audacity").click()
    choose = page.get_by_role("dialog", name="Take bells further")
    expect(choose.get_by_role("radio", name="Audacity")).to_be_checked()
    page.keyboard.press("Escape")
    choose.wait_for(state="detached")
    # So does its own button under Sound.
    page.get_by_role("combobox", name="Sound", exact=True).select_option("bell")
    studio.button("Take it further").click()
    expect(choose.get_by_text("Recommended for cleaning up")).to_be_visible()
    choose.get_by_role("radio", name="Audacity").check()
    expect(choose.get_by_role("link", name="Where this comes from")).to_have_attribute("href", re.compile("^https://"))
    studio.shot("take-it-further")
    choose.get_by_role("button", name="Get the files ready").click()
    window = page.get_by_role("dialog", name="Bells in Audacity")
    folder = Path(window.locator(".further__place").inner_text(timeout=WAIT_MS))
    went = sorted(path.name for path in folder.glob("*.wav"))
    assert went == ["bell-1.wav", "bell-2.wav"], went
    expect(window.get_by_text("Nothing in the folder has changed yet.")).to_be_visible()
    # What another program would do: save a softer, shorter one over the first.
    with wave.open(str(folder / "bell-1.wav"), "wb") as file:
        file.setparams((1, 3, 48000, 0, "NONE", ""))
        file.writeframes(b"".join(int(2_000_000 * math.exp(-i / 9000) * math.sin(i * 0.05)).to_bytes(3, "little", signed=True)
                                  for i in range(24000)))
    expect(window.get_by_role("button", name="After")).to_be_visible(timeout=WAIT_MS)
    window.get_by_role("button", name="Before").click()
    window.get_by_role("button", name="After").click()
    studio.shot("came-back")
    window.get_by_role("textbox", name="Name of the new version").fill("Small bell")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        window.get_by_role("button", name="Keep as a new version").click()
    assert saved.value.ok, saved.value.text()
    command = saved.value.request.post_data_json["commands"][-1]
    assert command["type"] == "add_sound_version" and len(command["version"]["takes"]) == 2, command
    window.wait_for(state="detached")
    versions = page.get_by_role("list", name="Versions")
    expect(versions.get_by_role("listitem").filter(has_text="Small bell")).to_contain_text("In use")
    studio.shot("versions")
    versions.get_by_role("button", name="Use The studio's own").click()
    expect(versions.get_by_role("listitem").first).to_contain_text("In use", timeout=WAIT_MS)
    assert (folder / "bell-1.wav").is_file() and not (folder / "bell-2.wav").exists(), "what was made there has to stay"
    return "a bell went to a folder in two files, one came back changed as a new version, and the first was chosen again"


def whole_world(studio: Studio) -> str:
    """The whole world from outside, its names and heights, a click that goes there, and the map in Play (#553)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    studio.open_world()
    studio.button("Whole world (M)").click()
    bar = page.get_by_role("group", name="Whole world")
    expect(bar).to_be_visible()
    names = page.get_by_role("list", name="Names of places")
    page.wait_for_function("""() => [...document.querySelectorAll('.whole-world__name')].filter((tag) => tag.style.visibility === 'visible').length > 2""",
                           timeout=WAIT_MS)
    page.wait_for_timeout(1500)
    studio.shot("whole-world")
    bar.get_by_role("button", name="Heights").click()
    page.wait_for_timeout(1500)
    studio.shot("whole-world-heights")
    bar.get_by_role("button", name="Names").click()
    expect(names).to_have_count(0)
    # A click goes to that place, and M comes back out and in again.
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    expect(bar).to_have_count(0)
    page.wait_for_timeout(1500)
    studio.shot("whole-world-place")
    page.keyboard.press("m")
    expect(bar).to_be_visible()
    page.keyboard.press("Escape")
    expect(bar).to_have_count(0)
    page.get_by_role("button", name="Play world").click()
    page.locator(".play__hints").wait_for(timeout=WAIT_MS * 2)
    page.keyboard.press("m")
    expect(page.get_by_role("complementary", name="Map")).to_be_visible()
    page.wait_for_timeout(800)
    studio.shot("play-map")
    page.keyboard.press("m")
    expect(page.get_by_role("complementary", name="Map")).to_have_count(0)
    return "the whole world showed with its names and heights, a click went to a place, and Play had its map"


def grass(studio: Studio) -> str:
    """A click on the grass, a ready look, a color of one's own, the brush, the eraser and the chat (#554)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    project = studio.open_world("A flat 300 m meadow with no people")

    def now() -> dict | None:
        return httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"].get("grass")

    def saves():
        return page.expect_response(lambda response: response.url.endswith("/edits"), timeout=60_000)

    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    panel = page.get_by_role("complementary", name="Grass")
    # A meadow has trees too, and a click on one is for the tree.
    for across, down in ((0.42, 0.8), (0.5, 0.62), (0.55, 0.7), (0.35, 0.82)):
        middle, low = box["x"] + box["width"] * across, box["y"] + box["height"] * down
        page.mouse.click(middle, low)
        page.locator(".dock--right").wait_for(timeout=WAIT_MS)
        if panel.count():
            break
        page.keyboard.press("Escape")
    panel.wait_for(timeout=WAIT_MS)
    page.wait_for_timeout(1000)
    studio.shot("grass-own")
    with saves():
        panel.get_by_role("button", name="Red").click()
    look = (now() or {}).get("look")
    assert look and look["color"] == "#a8322c", look
    page.wait_for_timeout(1500)
    studio.shot("grass-red")
    # A part of it, with the brush.
    panel.get_by_role("button", name="Brush").click()
    panel.get_by_role("button", name="Blue").click()
    page.mouse.move(middle - 160, low)
    page.mouse.down()
    page.mouse.move(middle, low + 20, steps=8)
    with saves():
        page.mouse.up()
    grass_now = now() or {}
    assert [stroke["look"]["color"] for stroke in grass_now["strokes"]] == ["#3f78b0"], grass_now
    page.wait_for_timeout(1500)
    studio.shot("grass-painted")
    panel.get_by_role("button", name="Eraser").click()
    with saves():
        page.mouse.click(middle - 160, low)
    assert (now() or {})["strokes"][-1]["look"] is None
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    prompt = page.get_by_label("Change this world")
    prompt.fill("make the grass taller with more flowers")
    prompt.press("Enter")
    expect(page.locator(".prompt__answer")).to_contain_text("The grass is taller", timeout=60_000)
    look = (now() or {})["look"]
    assert look["height"] == 1.5 and look["flowers"] > 0.6 and look["color"] == "#a8322c", look
    page.wait_for_timeout(1500)
    studio.shot("grass-taller")
    prompt.fill("put the grass back")
    prompt.press("Enter")
    expect(page.locator(".prompt__answer")).to_contain_text("the way the land has it", timeout=60_000)
    assert now() is None
    return "a click picked the grass, which turned red, was painted blue in one place, rubbed out, and changed by words"


def handles(studio: Studio) -> str:
    """Drag a cottage with the mouse, fly, add another by dragging its card, then undo it all."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")  # The camera jumps, so the next click finds what it looks at.
    world = studio.open_world()
    cottage = next(item for item in world["preview"]["objects"] if item["kind"] == "building")
    studio.button("Objects").click()
    page.locator(".objects__row", has_text=cottage["label"]).first.click()
    expect(page.locator(".transform [aria-pressed=true]").first).to_have_accessible_name("Move")
    # The axis ball turns with the view: seen from above, the green end is in its middle.
    page.get_by_role("button", name="Look from above").click()
    page.wait_for_function("""() => {
        const end = document.querySelector('.axes [data-end=above]').getBoundingClientRect(), ball = document.querySelector('.axes').getBoundingClientRect();
        return Math.hypot(end.x + end.width / 2 - ball.x - ball.width / 2, end.y + end.height / 2 - ball.y - ball.height / 2) < 3;
    }""", timeout=WAIT_MS)
    studio.button("Look at it").click()
    # Clay and edges cover the whole world, and the finished look comes back.
    for look in ("Clay", "Wireframe", "Finished"):
        studio.button("How the world is drawn").click()
        page.get_by_role("menuitemradio", name=look).click()
        page.wait_for_timeout(400)
        studio.shot(f"look-{look.lower()}")
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    # Looking at a thing puts it in the middle of the view, so this holds the cottage itself.
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.47
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 40, y + 10, steps=4)
        expect(page.locator(".transform__note")).to_contain_text(" m")
        studio.shot("handles")
        page.mouse.up()
    assert saved.value.ok, f"the move was not saved (HTTP {saved.value.status})"
    command = saved.value.request.post_data_json["commands"][0]
    assert command["type"] == "move_object" and command["object_id"] == cottage["id"], command
    assert command["position"] != cottage["position"], "the cottage did not move"

    page.keyboard.press("e")
    expect(studio.button("Turn")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("w")

    # With the right button held, the same keys fly instead of choosing a handle.
    note = page.locator(".transform__note")
    page.mouse.down(button="right")
    page.mouse.move(x + 90, y, steps=3)
    page.keyboard.down("e")
    expect(note).to_contain_text("Flying at 20 m/s")
    page.mouse.wheel(0, -100)
    expect(note).to_contain_text("Flying at 24 m/s")
    page.keyboard.up("e")
    page.mouse.up(button="right")
    expect(note).to_have_count(0)
    expect(studio.button("Move")).to_have_attribute("aria-pressed", "true")

    studio.button("Add").click()
    card = page.get_by_role("button", name="Add Cottage", exact=True)
    expect(card.locator("img")).to_have_js_property("complete", True, timeout=60_000)
    assert card.locator("img").evaluate("img => img.naturalWidth") == 320, "the cottage has no picture"
    # The same cottage by itself: it shows, turns by keyboard, and comes as a pack for game engines.
    card.hover()
    page.get_by_role("button", name="Look closer at Cottage").click()
    alone = page.get_by_role("dialog", name="Cottage")
    expect(alone.get_by_role("radio")).to_have_count(3, timeout=60_000)
    stand = alone.get_by_role("img", name="Cottage. Turn it")
    painted = "c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 200; return n / (d.length / 4); }"
    page.wait_for_function(f"c => ({painted})(c) > 0.08", arg=stand.element_handle(), timeout=60_000)
    stand.press("ArrowLeft")
    page.wait_for_timeout(300)
    studio.shot("asset-alone")
    still = stand.evaluate("c => c.toDataURL()")
    stand.press("ArrowRight")
    page.wait_for_timeout(600)
    assert stand.evaluate("c => c.toDataURL()") != still, "the cottage did not turn"
    with page.expect_download(timeout=60_000) as saved:
        alone.get_by_role("button", name="Save for a game").click()
    with zipfile.ZipFile(saved.value.path()) as pack:
        assert "Models/SM_Cottage.glb" in pack.namelist(), f"no cottage in the pack: {pack.namelist()}"
    alone.get_by_role("button", name="Close cottage").click()
    with page.expect_response(lambda response: response.url.endswith("/edits")) as dropped:
        card.drag_to(page.locator(".viewport"), target_position={"x": box["width"] / 2, "y": box["height"] * 0.6})
    assert dropped.value.ok, f"the dropped thing was not added (HTTP {dropped.value.status})"
    assert dropped.value.request.post_data_json["commands"][0]["asset_id"] == "starter_cottage"

    before = world["preview"]["objects"]
    for _ in range(2):
        with page.expect_response(lambda response: "/edits/history/" in response.url) as undone:
            studio.button("Undo").click()
        assert undone.value.ok
        expect(page.get_by_text("Undone.", exact=True)).to_be_visible()
    after = undone.value.json()["preview"]["objects"]
    assert after == before, "undo did not bring the world back"
    return f"{cottage['label']} moved to {command['position']}, one thing dragged in, both undone"


def first_steps(studio: Studio) -> str:
    """Greet a new person, tick off turning, flying and clicking, and leave."""
    page = studio.page
    page.add_init_script("try { localStorage.removeItem('p2w-first-steps'); } catch { /* no storage here */ }")
    world = studio.open_world()
    card = page.get_by_role("complementary", name="First steps")
    expect(card.get_by_role("listitem")).to_have_count(3)
    studio.shot("first-steps")
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 60, y, steps=3)
    page.mouse.up()
    expect(card.get_by_role("img", name="Done")).to_have_count(1)
    page.mouse.down(button="right")
    page.mouse.move(x + 70, y, steps=2)
    page.keyboard.press("w")
    page.mouse.up(button="right")
    expect(card.get_by_role("img", name="Done")).to_have_count(2)
    studio.button("Objects").click()
    house = next(item["label"] for item in world["preview"]["objects"] if item["kind"] == "building")
    page.get_by_role("tree", name="Objects in this world").get_by_role("treeitem", name=house, exact=True).click()
    expect(card).to_contain_text("That's all you need")
    expect(card).to_have_count(0, timeout=WAIT_MS)
    studio.button("Settings").click()
    page.get_by_role("tab", name="Shortcuts").click()
    page.get_by_role("button", name="Show the first steps").click()
    expect(card).to_be_visible()
    return "turned, flew and picked a house, and the card went away; Settings brought it back"


def object_list(studio: Studio) -> str:
    """Give a house a name, hide the trees while working, find a bench by typing, copy the house and line both up."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")  # The camera jumps, so nothing moves under the pointer.
    world = studio.open_world()
    trees = [item for item in world["preview"]["objects"] if item["category"] == "Vegetation"]
    studio.button("Objects").click()
    tree = page.get_by_role("tree", name="Objects in this world")
    # The panel's edge follows the mouse, and a double click brings the usual width back.
    edge, panel = page.get_by_role("separator", name="Width of the panel"), page.locator(".dock--left")
    usual, at = panel.bounding_box()["width"], edge.bounding_box()
    page.mouse.move(at["x"] + at["width"] / 2, at["y"] + 300)
    page.mouse.down()
    page.mouse.move(at["x"] + at["width"] / 2 + 100, at["y"] + 300, steps=4)
    page.mouse.up()
    assert abs(panel.bounding_box()["width"] - usual - 100) < 6, f"the panel is {panel.bounding_box()['width']} wide, it was {usual}"
    edge.dblclick()
    assert panel.bounding_box()["width"] == usual, "a double click did not bring the usual width back"
    house = next(item["label"] for item in world["preview"]["objects"] if item["kind"] == "building")
    tree.get_by_role("treeitem", name=house, exact=True).dblclick()
    name = page.get_by_label(f"New name for {house}")
    name.fill("Grandma's house")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as renamed:
        name.press("Enter")
    assert renamed.value.ok, f"the name was not saved (HTTP {renamed.value.status})"
    panel = page.get_by_role("complementary", name="Grandma's house")
    panel.wait_for(timeout=WAIT_MS)

    # Pulling the X beside its number moves it, as one change.
    letter, across = panel.locator(".field__axis").first, panel.get_by_label("Position (m) X")
    letter.scroll_into_view_if_needed()
    start, grip = float(across.input_value()), letter.bounding_box()
    assert grip is not None
    page.mouse.move(grip["x"] + 8, grip["y"] + 8)
    page.mouse.down()
    page.mouse.move(grip["x"] + 48, grip["y"] + 8, steps=4)
    with page.expect_response(lambda response: response.url.endswith("/edits")) as pulled:
        page.mouse.up()
    assert pulled.value.ok, f"the pull was not saved (HTTP {pulled.value.status}): {pulled.value.text()}"
    expect(across).to_have_value(f"{start + 2:g}", timeout=WAIT_MS)

    tree.get_by_role("treeitem", name=f"Vegetation, {len(trees)}", exact=True).hover()
    page.get_by_role("button", name="Hide Vegetation").click()
    expect(page.get_by_text(f"{len(trees)} hidden.")).to_be_visible()
    studio.shot("objects-hidden")
    studio.button("Show all").click()
    expect(page.get_by_text(f"{len(trees)} hidden.")).to_have_count(0)
    page.get_by_role("searchbox").fill("grandma")
    expect(tree.get_by_role("treeitem")).to_have_count(2)

    # Ctrl K finds a look and a thing by name.
    find = page.get_by_role("combobox", name="Find anything")
    page.keyboard.press("Control+k")
    find.fill("sunset")
    expect(page.get_by_role("listbox", name="Found").get_by_role("option").first).to_contain_text("Sunset")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as sky:
        find.press("Enter")
    assert sky.value.ok, f"the sky was not saved (HTTP {sky.value.status}): {sky.value.text()}"
    expect(page.get_by_text("Saved", exact=True)).to_be_visible()
    page.keyboard.press("Control+k")
    find.fill("bench 02")
    find.press("Enter")
    page.get_by_role("complementary", name="Bench 02").wait_for(timeout=WAIT_MS)

    # A right-click says what can be done with a thing, and with the ground.
    menu = page.get_by_role("menu", name="What you can do here")
    tree.get_by_role("treeitem", name="Grandma's house").click(button="right")
    studio.shot("objects-menu")
    menu.get_by_role("menuitem", name="Copy").click()
    expect(menu).to_have_count(0)
    with page.expect_response(lambda response: response.url.endswith("/edits")) as pasted:
        page.keyboard.press("Control+v")
    assert pasted.value.ok, f"the copy was not saved (HTTP {pasted.value.status}): {pasted.value.text()}"
    expect(tree.get_by_role("treeitem")).to_have_count(3)
    box = page.locator(".viewport canvas").first.bounding_box()
    assert box is not None
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.6, button="right")
    menu.wait_for(timeout=WAIT_MS)
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0)

    # A frame drawn with Shift selects what is in it, and two houses line up.
    page.keyboard.down("Shift")
    page.mouse.move(box["x"] + 80, box["y"] + 80)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] - 80, box["y"] + box["height"] - 140, steps=4)
    page.mouse.up()
    page.keyboard.up("Shift")
    page.get_by_role("complementary", name=re.compile(r"^\d+ selected$")).wait_for(timeout=WAIT_MS)
    tree.get_by_role("treeitem", name="Grandma's house", exact=True).click()
    tree.get_by_role("treeitem", name="Grandma's house copy").click(modifiers=["Control"])
    with page.expect_response(lambda response: response.url.endswith("/edits")) as lined:
        page.get_by_role("button", name="Line up in the middle of X").click()
    assert lined.value.ok, f"lining up was not saved (HTTP {lined.value.status}): {lined.value.text()}"
    houses = [item for item in lined.value.json()["project"]["preview"]["objects"] if item["label"].startswith("Grandma")]
    assert len({round(item["position"][0], 2) for item in houses}) == 1, [item["position"] for item in houses]
    studio.shot("objects-lined-up")
    return f"{house} is Grandma's house now, copied once, and {len(trees)} plants were hidden and shown again"


def exports(studio: Studio) -> str:
    """Download the world and one object, plain and for games, a Godot project and a world file, and open that again."""
    page = studio.page
    world = studio.open_world()

    def download(click: Callable[[], None]) -> tuple[str, bytes]:
        with page.expect_download(timeout=180_000) as saved:
            click()
        return saved.value.suggested_filename, Path(saved.value.path()).read_bytes()

    def contents(model: bytes) -> dict:
        assert model[:4] == b"glTF", "the 3D model is not a binary glTF file"
        length = int.from_bytes(model[12:16], "little")
        return json.loads(model[20:20 + length])

    def nodes(model: bytes) -> list[str]:
        return [node.get("name", "") for node in contents(model)["nodes"]]

    studio.button("Export").click()
    expect(page.get_by_role("dialog")).to_contain_text("Leaves out")
    studio.shot("export")
    page.get_by_label("Pictures on walls and objects").select_option("512")
    name, model = download(studio.button("Download 3D model").click)
    assert name.endswith(".glb"), name
    names = nodes(model)
    pictured = [material["name"] for material in contents(model)["materials"] if {"normalTexture", "occlusionTexture"} <= set(material)]
    assert pictured, "no wall has bumps, shade, roughness and metal"
    assert {"Terrain", "Land around", "Sun"} <= set(names), names[:20]
    for item in world["preview"]["objects"]:
        assert item["label"] in names, f"{item['label']} is missing from the 3D model"

    def pack(click: Callable[[], None]) -> dict[str, list[str]]:
        """The names inside each model of a pack for game engines."""
        name, content = download(click)
        assert name.endswith("-models.zip"), name
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            models = {Path(file).stem: nodes(archive.read(file)) for file in archive.namelist() if file.endswith(".glb")}
            placed = json.loads(archive.read("placements.json"))["placements"]
            for model in models:
                assert archive.read(f"Previews/{model}.png")[:4] == b"\x89PNG", f"{model} has no picture"
        assert {place["model"] for place in placed} == set(models), "a model has no place, or a place has no model"
        for model, inside in models.items():
            # People walk through a bush, so it's the only thing with no shape to collide with.
            solid = not model.startswith("SM_Bush")
            assert f"{model}_LOD0" in inside and (f"UCX_{model}_01" in inside) == solid, f"{model} holds {inside}"
        return models

    models = pack(studio.button("Download Game-ready models").click)
    assert any(f"{model}_LOD2" in inside for model, inside in models.items()), "no model has lighter copies"
    assert "SM_Bush" in models and "Bush 1" in names, "what grows between the buildings stayed behind"

    name, project = download(studio.button("Download Godot project").click)
    with zipfile.ZipFile(io.BytesIO(project)) as archive:
        assert set(nodes(archive.read("world.glb"))) == set(names), "the Godot project holds another world"
    name, kept = download(page.get_by_role("link", name="Download World file").click)
    assert name.endswith(".allfloors"), name
    studio.button("Close export this world").click()

    building = next(item for item in world["preview"]["objects"] if item["kind"] == "building")
    studio.button("Objects").click()
    page.locator(".objects__row", has_text=building["label"]).first.click()
    _, single = download(studio.button("GLB").click)
    assert building["label"] in nodes(single)
    assert len(pack(studio.button("For games").click)) == 1

    first = page.url
    studio.button("Home").click()
    page.get_by_label("Open a world file").set_input_files(
        {"name": "kept.allfloors", "mimeType": "application/octet-stream", "buffer": kept})
    page.wait_for_url(re.compile(r"#/world/"), timeout=WAIT_MS)
    studio.wait_until_drawn()
    assert page.url != first, "the world file replaced the world it came from"
    again = httpx.get(f"{studio.base}/api/projects/{page.url.rsplit('/', 1)[1]}", timeout=10).json()
    assert again["preview"] == world["preview"], "the world changed on its way through the file"
    return (f"{len(names)} named parts in a {len(model) / 1e6:.1f} MB model, {len(models)} models for game engines, "
            "the same world in Godot's, one building, and a world file")


def a_game(studio: Studio) -> str:
    """Make a game, open it from the disk with no network, play it, leave, go on and finish it."""
    world = studio.open_world()
    studio.button("Export").click()
    studio.button("Make a game").click()
    maker = studio.page.get_by_role("dialog", name="Make a game")
    maker.get_by_label("Title").fill("The Lost Cottage")
    maker.get_by_label("Made by").fill("Browser test")
    maker.get_by_label("Opening words").fill("Someone left a light on.")
    goal = next(item for item in world["preview"]["objects"] if item["kind"] == "building")
    maker.get_by_label("What to find").select_option(goal["id"])
    studio.page.wait_for_timeout(500)
    expect(maker.get_by_label("What to find")).to_have_value(goal["id"])
    studio.shot("game-maker")
    with studio.page.expect_download(timeout=60_000) as saved:
        maker.get_by_role("button", name="Download game").click()
    assert saved.value.suggested_filename == "the-lost-cottage-game.zip", saved.value.suggested_filename
    folder = Path(tempfile.mkdtemp(prefix="p2w-game-"))
    with zipfile.ZipFile(saved.value.path()) as archive:
        archive.extractall(folder)
    studio.page.goto("about:blank")

    context = studio.page.context.browser.new_context(
        viewport={"width": 1280, "height": 720}, device_scale_factor=0.5, offline=True)
    context.set_default_timeout(WAIT_MS)
    try:
        page = context.new_page()
        errors: list[str] = []
        asked: list[str] = []
        warnings: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda line: warnings.append(line.text) if "People could not" in line.text else None)
        page.on("request", lambda request: asked.append(request.url))
        # Keeps hold of the game's way to the speakers, and of what is read for it and sent to it.
        page.add_init_script("""const Sound = window.AudioContext;
          window.AudioContext = class extends Sound {
            constructor(...how) { super(...how); window.testSound = this; this.read = []; this.played = 0; }
            async decodeAudioData(file) { const sound = await super.decodeAudioData(file); this.read.push(sound.duration); return sound; }
            createBufferSource() {
              const source = super.createBufferSource(), start = source.start;
              source.start = (...how) => { this.played += 1; start.apply(source, how); };
              return source;
            }
          };""")
        address = (folder / "index.html").as_uri()

        def stage(name: str) -> None:
            page.locator(f".game[data-stage={name}]").wait_for(timeout=60_000)

        page.goto(address)
        stage("title")
        expect(page.get_by_role("heading", name="The Lost Cottage")).to_be_visible()
        save_screenshot(page, studio.out / "game-title.png")
        # A page from the disk can't fetch the files that people are made from, so they come in a script.
        page.wait_for_function("document.querySelector('script[src=\"people.js\"]') && window.ALL_FLOORS_PEOPLE"
                               " && !window.ALL_FLOORS_PEOPLE['body.bin']", timeout=60_000)
        # The finished models come the same way, and each leaves the script once it is opened.
        packed = (folder / "models.js").read_text(encoding="ascii").count(".glb")
        if packed:
            page.wait_for_function("(all) => window.ALL_FLOORS_MODELS && Object.keys(window.ALL_FLOORS_MODELS).length < all",
                                   arg=packed, timeout=60_000)
        page.get_by_role("button", name="Play", exact=True).click()
        stage("playing")
        expect(page.get_by_text("Someone left a light on.")).to_be_visible(timeout=WAIT_MS)
        page.keyboard.down("w")
        page.wait_for_function("Object.keys(localStorage).some((key) => key.endsWith('-save'))", timeout=60_000)
        page.keyboard.up("w")
        page.wait_for_function("window.testSound?.state === 'running' && window.testSound.currentTime > 0.5", timeout=WAIT_MS)
        # The browser could read every sound that is heard once, and the walk was heard. Lasting ones come when they're near,
        # and none of nature in a new world. Of the sounds that come in sets, only the one the world uses is read.
        listed = json.loads((ROOT / "frontend/src/sound/files.json").read_text(encoding="utf-8"))
        once = {f"{entry.get('file', name)}.mp3" for name, entry in listed.items() if "at" in entry}
        sounds = len(once & set(re.findall(r'"([\w-]+\.mp3)"', (folder / "sounds.js").read_text(encoding="ascii"))))
        assert sounds > 10, f"the game took only {sounds} sounds along"
        page.wait_for_function("(all) => window.testSound.read.length >= all && window.testSound.read.every((seconds) => seconds > 0.2)",
                               arg=sounds, timeout=WAIT_MS)
        # Nothing but the walk is heard in a quiet world. It goes in a circle, so that no wall ends it.
        page.keyboard.down("w")
        page.keyboard.down("ArrowLeft")
        page.wait_for_function("window.testSound.played > 1", timeout=WAIT_MS)
        page.keyboard.up("ArrowLeft")
        page.keyboard.up("w")
        save_screenshot(page, studio.out / "game-play.png")
        colours = page.evaluate(PIXEL_STATS, base64.b64encode(page.locator("canvas").screenshot()).decode())["colours"]
        assert colours > 100, f"the game drew only {colours} colours"
        page.keyboard.press("Escape")
        page.get_by_role("button", name="Save and go to the title").click()
        stage("title")
        page.get_by_role("button", name="Continue").wait_for()
        page.wait_for_function("window.testSound.state === 'suspended'", timeout=WAIT_MS)

        # Put the saved place next to the cottage and go on from there: the game ends.
        x, _, z = goal["position"]
        away, turn = goal["size"][2] / 2 + 1.5, goal["rotation_y"]
        page.evaluate("""([x, z]) => {
          const key = Object.keys(localStorage).find((name) => name.endsWith("-save"));
          const save = JSON.parse(localStorage.getItem(key));
          Object.assign(save.position, { x, z });
          localStorage.setItem(key, JSON.stringify(save));
        }""", [x + math.sin(turn) * away, z + math.cos(turn) * away])
        page.reload()
        stage("title")
        page.get_by_role("button", name="Continue").click()
        page.get_by_role("dialog", name="You found").wait_for(timeout=60_000)
        save_screenshot(page, studio.out / "game-ending.png")
        page.get_by_role("button", name="Keep exploring").click()
        assert not errors, f"uncaught errors in the game: {errors}"
        assert not warnings, f"warnings in the game: {warnings}"
        outside = [url for url in asked if not url.startswith(("file:", "blob:", "data:"))]
        assert not outside, f"the game asked for {outside}"
    finally:
        context.close()
    return f"a {Path(saved.value.path()).stat().st_size / 1e6:.1f} MB game played from the disk, offline, to its ending"


def things_that_fall(studio: Studio) -> str:
    """A crate in the air falls in a game that was opened from the disk, with no network."""
    page, world = studio.page, studio.open_world()
    project = world["id"]
    edits = f"{studio.base}/api/projects/{project}/edits"
    guide = next(item for item in world["preview"]["objects"] if item["kind"] == "building")
    x, y, z = guide["position"]
    made = page.request.post(edits, data={"commands": [{"type": "add_asset_instance", "asset_id": "piece_crate",
                                                        "position": [x, y + guide["size"][1] + 6, z]}]})
    assert made.ok, made.text()
    crate = made.json()["project"]["preview"]["objects"][-1]
    assert crate["parts"]["body"]["weight"] == 16, crate["parts"]
    exported = page.request.post(f"{studio.base}/api/projects/{project}/export/game", data={"title": "Falling"})
    assert exported.ok, exported.text()
    folder = Path(tempfile.mkdtemp(prefix="p2w-falling-"))
    with zipfile.ZipFile(io.BytesIO(exported.body())) as archive:
        archive.extractall(folder)
    page.goto("about:blank")
    context = page.context.browser.new_context(viewport={"width": 960, "height": 540}, device_scale_factor=0.5, offline=True)
    context.set_default_timeout(WAIT_MS)
    try:
        game = context.new_page()
        errors: list[str] = []
        game.on("pageerror", lambda error: errors.append(str(error)))
        game.goto((folder / "index.html").as_uri())
        game.get_by_role("button", name="Play", exact=True).click(timeout=60_000)
        # The game saves every few seconds, with the place of everything that moved. On a slow machine a fall takes longer.
        height = game.wait_for_function("""([id, below]) => {
          const key = Object.keys(localStorage).find((name) => name.endsWith("-save"));
          const body = key && JSON.parse(localStorage.getItem(key)).world?.objects?.[id]?.parts?.body;
          return body && body[1] < below && body[1];
        }""", arg=[crate["id"], crate["position"][1] - 1], timeout=90_000).json_value()
        assert not errors, f"uncaught errors in the game: {errors}"
        save_screenshot(game, studio.out / "game-falling.png")
    finally:
        context.close()
    return f"a crate fell {crate['position'][1] + 0.5 - height:.1f} m in a game played from the disk, offline"


def local_ai(studio: Studio) -> str:
    """The offer after the first world. The download itself is answered by the test."""
    page = studio.page
    state = {"state": "idle", "message": "", "done": 0, "total": None, "step": 0, "steps": 4, "space_gb": 10}

    def answer(route) -> None:
        if route.request.url.endswith("/start"):
            state.update(state="downloading", message="Downloading local AI", step=3, done=2**30, total=2**32)
        elif route.request.url.endswith("/pause"):
            state.update(state="paused", message="")
        route.fulfill(json=state)

    def with_graphics_card(route) -> None:
        system = route.fetch().json()
        system["hardware"]["vram_total_mb"] = 8188
        route.fulfill(json=system)

    page.route("**/api/local-ai**", answer)
    page.route("**/api/system", with_graphics_card)
    studio.open_world()
    card = page.get_by_role("complementary", name="Local AI")
    expect(card.get_by_role("heading")).to_contain_text("the local AI")
    place = card.bounding_box()
    assert place["x"] < 100 and place["width"] < 400, f"the offer covers the world: {place}"
    studio.shot("local-ai-offer")
    studio.button("Download").click()
    expect(card.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "25")
    expect(card).to_contain_text("part 3 of 4 · 1.0 GB of 4.0 GB")
    studio.shot("local-ai-download")
    studio.button("Pause").click()
    expect(studio.button("Resume download")).to_be_visible()
    studio.button("Not now").click()
    expect(card).to_have_count(0)
    page.reload()
    studio.wait_until_drawn()
    expect(card).to_have_count(0)
    # Settings > About opens it again in the Windows app.
    page.evaluate("window.dispatchEvent(new Event('open-local-ai'))")
    expect(studio.button("Resume download")).to_be_visible()
    studio.button("Home").click()
    expect(page.get_by_role("heading", name="What do you want to build?")).to_be_visible()
    page.evaluate("window.dispatchEvent(new Event('open-local-ai'))")
    expect(studio.button("Resume download")).to_be_visible()
    studio.shot("local-ai-home")
    return "the offer came after a world, showed progress, paused, and stayed away after Not now"


def own_models(studio: Studio) -> str:
    """Bring in a GLB file, put it in the world, and make an object from a picture. The test plays the AI model."""
    page = studio.page
    download = {"state": "idle", "message": "", "done": 0, "total": None, "step": 0, "steps": 7, "space_gb": 20}
    maker = {"problem": None, "parts": {"objects": dict(download), "words": download}, "job": None}
    objects = maker["parts"]["objects"]

    def answer(route) -> None:
        if route.request.url.endswith("/objects/start"):
            objects.update(state="downloading", message="Downloading the object maker", step=2, done=2**30, total=2**32)
        route.fulfill(json=maker)

    def begin(route) -> None:
        assert route.request.post_data_buffer.startswith(b"\x89PNG"), "the picture was not sent"
        maker["job"] = {"id": "made_1", "project": page.url.rsplit("/", 1)[-1], "label": "Old stone", "words": "",
                        "state": "working", "message": "Adding detail", "stage": 3, "stages": 6, "seconds": 75,
                        "picture": False, "asset": None}
        route.fulfill(json=maker["job"], status=202)

    page.route("**/api/maker**", answer)
    page.route("**/api/maker/**", answer)
    page.route("**/api/projects/*/make?**", begin)
    world = studio.open_world()
    studio.button("Add").click()

    page.get_by_text("Bring in your own model", exact=True).click()
    page.get_by_label("GLB file with its pictures, or an OBJ shape").set_input_files(
        ROOT / "frontend" / "public" / "models" / "rocks" / "granite_boulder_a.glb")
    expect(page.get_by_label("Name", exact=True)).to_have_value("granite boulder a")
    page.get_by_label("Where it is from, or its license").fill("CC0")
    with page.expect_response(lambda response: "/assets/model?" in response.url) as kept:
        studio.button("Add model").click()
    assert kept.value.ok, f"the model was refused: {kept.value.text()}"
    card = studio.button("Add granite boulder a")
    expect(card.locator("img")).to_have_js_property("complete", True, timeout=60_000)
    with page.expect_response(lambda response: response.url.endswith("/edits")) as added:
        card.click()
    objects_now = added.value.json()["project"]["preview"]["objects"]
    boulder = next(item for item in objects_now if item["label"] == "granite boulder a")
    assert boulder["asset"]["archetype"] == "own_model" and len(objects_now) == len(world["preview"]["objects"]) + 1
    studio.shot("own-model")

    page.get_by_text("Make something new with AI", exact=True).click()
    studio.button("Download").click()
    expect(page.get_by_role("progressbar", name="Download")).to_have_attribute("aria-valuenow", "25")
    objects["state"] = "installed"
    studio.shot("maker-download")
    make = studio.button("Make it")
    expect(make).to_be_disabled(timeout=60_000)
    page.get_by_label("Picture of one thing").set_input_files(
        {"name": "old_stone.png", "mimeType": "image/png", "buffer": TINY_PNG})
    make.click()
    expect(page.get_by_role("progressbar", name="Making Old stone")).to_have_attribute("aria-valuenow", "50")
    expect(page.get_by_text("Adding detail · 1 min 15 s")).to_be_visible()
    studio.shot("maker-working")
    maker["job"].update(state="done", message="Old stone is ready.", asset=boulder["library_asset_id"])
    with page.expect_response(lambda response: response.url.endswith("/edits"), timeout=90_000) as placed:
        # Without a graphics card the pictures of the things in the panel can hold the page for a while.
        studio.button("Put it in the world").click(timeout=60_000)
    assert placed.value.request.post_data_json["commands"][0]["asset_id"] == boulder["library_asset_id"]
    return "a GLB file stood in the world with its pictures, and an object from a picture went the same way"


def model_goes_out(studio: Studio) -> str:
    """A model goes to a folder on this PC, is changed there as Blender would, and comes back as a version of the thing."""
    page = studio.page
    studio.open_world()
    rocks = ROOT / "frontend" / "public" / "models" / "rocks"
    url = f"{studio.base}/api/projects/{page.url.rsplit('/', 1)[-1]}"
    entry = httpx.post(f"{url}/assets/model", params={"name": "Boulder", "license": "CC0"},
                       content=(rocks / "granite_boulder_a.glb").read_bytes(), timeout=60)
    placed = httpx.post(f"{url}/edits", timeout=60, json={"commands": [
        {"type": "add_asset_instance", "asset_id": entry.json()["id"], "position": [0, 0, 0]}]}).json()
    thing = next(item for item in placed["project"]["preview"]["objects"] if item["label"] == "Boulder")

    def now() -> dict:
        objects = httpx.get(url, timeout=10).json()["preview"]["objects"]
        return next(item for item in objects if item["id"] == thing["id"])

    page.reload()
    studio.wait_until_drawn()
    studio.button("Objects").click()
    page.get_by_role("treeitem", name="Boulder", exact=True).click()
    further = studio.button("Take it further")
    further.scroll_into_view_if_needed()
    further.click()
    choose = page.get_by_role("dialog", name="Take Boulder further")
    expect(choose.get_by_role("radio", name="Blender")).to_be_checked()
    studio.shot("take-a-model-further")
    choose.get_by_role("button", name="Get the file ready").click()
    window = page.get_by_role("dialog", name="Boulder in Blender")
    folder = Path(window.locator(".further__place").inner_text(timeout=WAIT_MS))
    out = folder / "boulder.glb"
    assert out.read_bytes()[:4] == b"glTF", sorted(path.name for path in folder.iterdir())
    expect(window.get_by_text("Nothing in the folder has changed yet.")).to_be_visible()

    # What another program would do: export another shape under the same name.
    out.write_bytes((rocks / "granite_spire_a.glb").read_bytes())
    keep = window.get_by_role("button", name="Keep as a new version")
    expect(keep).to_be_enabled(timeout=WAIT_MS)
    # Both stand side by side, and turn together.
    for which in ("now", "changed"):
        expect(window.get_by_role("img", name=f"Boulder, {which}")).to_have_attribute("data-ready", "", timeout=WAIT_MS)
    studio.shot("model-came-back")
    window.get_by_role("textbox", name="Name of the new version").fill("Tall one")
    keep.click()
    window.wait_for(state="detached")
    versions = page.get_by_role("list", name="Versions")
    expect(versions.get_by_role("listitem")).to_have_count(2)
    expect(versions.get_by_role("listitem").filter(has_text="Tall one")).to_contain_text("In use")
    versions.scroll_into_view_if_needed()
    studio.shot("model-versions")
    changed = now()
    assert changed["label"] == "Boulder" and changed["asset"] != thing["asset"], "the world still shows the first model"
    # The new file's zero stands where the old one's did, so the middle of another shape may lie a few centimetres beside it.
    moved = math.dist(changed["position"][::2], thing["position"][::2])
    assert moved < 0.15, f"it moved {moved:.2f} m"

    versions.get_by_role("button", name=re.compile("^Use ")).click()
    expect(versions.get_by_role("listitem").first).to_contain_text("In use")
    assert now()["asset"] == thing["asset"], "the first model didn't come back"
    studio.button("Undo").first.click()
    expect(versions.get_by_role("listitem").filter(has_text="Tall one")).to_contain_text("In use")
    return "a boulder went out as a GLB, another shape came back as its second version, and the first one is a press away"


def model_editor(studio: Studio) -> str:
    """Change a model part by part in the studio, put it back in the world, and keep it as a model of one's own."""
    page = studio.page
    world = studio.open_world()
    project, before = page.url.rsplit("/", 1)[-1], len(world["preview"]["objects"])
    boulder = (ROOT / "frontend" / "public" / "models" / "rocks" / "granite_boulder_a.glb").read_bytes()
    url = f"{studio.base}/api/projects/{project}"
    entry = httpx.post(f"{url}/assets/model", params={"name": "Boulder", "license": "CC0"}, content=boulder, timeout=60)
    placed = httpx.post(f"{url}/edits", timeout=60, json={"commands": [
        {"type": "add_asset_instance", "asset_id": entry.json()["id"], "position": [0, 0, 0]}]}).json()
    thing = next(item for item in placed["project"]["preview"]["objects"] if item["label"] == "Boulder")
    page.reload()
    studio.wait_until_drawn()
    studio.button("Objects").click()
    page.get_by_role("treeitem", name="Boulder", exact=True).click()
    studio.button("Edit").click()

    window = page.get_by_role("dialog", name="Edit Boulder")
    parts = window.get_by_role("list", name="Parts").get_by_role("listitem")
    expect(parts).to_have_count(1, timeout=60_000)
    stage = window.get_by_role("img", name="Boulder. Turn it")
    painted = "c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 200; return n / (d.length / 4); }"
    page.wait_for_function(f"c => ({painted})(c) > 0.05", arg=stage.element_handle(), timeout=60_000)

    # A click in the picture picks what is there.
    box = stage.bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    colour = window.get_by_label("Color", exact=True)
    expect(colour).to_be_visible(timeout=WAIT_MS)
    colour.fill("#b3261e")
    colour.blur()
    undo, save = window.get_by_role("button", name="Undo"), window.get_by_role("button", name="Save", exact=True)
    expect(undo).to_be_enabled()

    # A brush stroke across it is one step more.
    window.get_by_role("button", name="Sculpt").click()
    window.get_by_role("tab", name="Pull").click()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] / 2 + 30, box["y"] + box["height"] / 2, steps=4)
    page.mouse.up()
    window.get_by_role("button", name="Ball", exact=True).click()
    expect(parts).to_have_count(2)
    window.get_by_role("button", name="Undo").click()
    expect(parts).to_have_count(1)
    window.get_by_role("button", name="Redo").click()
    expect(parts).to_have_count(2)
    studio.shot("model-editor")

    window.get_by_role("button", name="Save as a new model").click()
    page.get_by_role("dialog", name="Save as a new model").get_by_label("Name").fill("Red boulder")
    with page.expect_response(lambda response: "/assets/model?" in response.url) as kept:
        page.get_by_role("dialog", name="Save as a new model").get_by_role("button", name="Save", exact=True).click()
    assert kept.value.ok, f"the new model was refused: {kept.value.text()}"
    with page.expect_response(lambda response: "/model?" in response.url and "/objects/" in response.url) as back:
        save.click()
    assert back.value.ok, f"the changed model was refused: {back.value.text()}"
    now = back.value.json()["project"]["preview"]["objects"]
    changed = next(item for item in now if item["id"] == thing["id"])
    assert len(now) == before + 1 and changed["label"] == "Boulder", "the boulder lost its place or its name"
    assert changed["size"][1] > thing["size"][1] * 1.05, f"the ball on top is missing: {thing['size']} to {changed['size']}"
    names = [json.dumps(item.get("asset")) for item in (thing, changed)]
    assert names[0] != names[1], "the world still shows the old model"
    expect(window).to_be_hidden()

    # The same in words, for the part that is called Ball.
    prompt = page.get_by_label("Change this world")
    prompt.fill("Make the ball on this boulder dark green")
    with page.expect_response(lambda response: "/model?" in response.url and "message=" in response.url) as asked:
        prompt.press("Enter")
    assert asked.value.ok, f"the part was not changed: {asked.value.text()}"
    expect(page.locator(".prompt__answer")).to_have_text("I made the ball of Boulder dark green.", timeout=WAIT_MS)
    studio.button("Add").click()
    page.get_by_role("tab", name="Created", exact=True).click()
    expect(studio.button("Add Red boulder")).to_be_visible(timeout=WAIT_MS)
    return "a boulder got another colour, a dent and a ball on top, took its place again and is in the library too"


# Lets a test hold the 3D view still: it draws a new frame whenever it can, each
# takes a processor up to seconds, and every key press and picture waits for one.
HOLD_FRAMES = """
(() => {
  const next = window.requestAnimationFrame.bind(window);
  let held = null;
  window.requestAnimationFrame = (callback) => held ? held.push(callback) : next(callback);
  window.holdFrames = (hold) => {
    if (hold) held = held ?? [];
    else { const waiting = held ?? []; held = null; waiting.forEach((callback) => next(callback)); }
  };
})();
"""

# What has the keyboard focus, by the name a screen reader says, and whether a ring shows it.
FOCUS = """
() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { name: "", ring: true };
  const labelled = el.labels?.length ? el.labels[0].innerText : "";
  const drawn = (part) => { const s = getComputedStyle(part); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0; };
  const shows = [el, el.nextElementSibling].filter(Boolean).some(drawn) || el.closest(".prompt__box, .menu__list, main:focus") !== null;
  return { name: (el.getAttribute("aria-label") || labelled || el.innerText || "").trim().split("\\n")[0], ring: shows };
}
"""

# The controls a person can see but not reach: outside the window even after scrolling, or covered.
OUT_OF_REACH = """
(root) => [...document.querySelectorAll(root)].flatMap((part) =>
  [...part.querySelectorAll("a[href], button, input:not([type=file]), select, textarea, summary")]).filter((el) => {
    if (!el.checkVisibility({ visibilityProperty: true })) return false;
    el.scrollIntoView({ block: "center", inline: "center" });
    const box = el.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return true;
    const top = document.elementFromPoint(x, y);
    return !(top && (el.contains(top) || top.contains(el) || top.closest("label")?.contains(el)));
  }).map((el) => el.getAttribute("aria-label") || el.innerText || el.name || el.className)
"""

CONTROLS = {"button", "link", "textbox", "searchbox", "slider", "spinbutton", "combobox", "checkbox", "switch",
            "menuitem", "tab", "application", "ColorWell", "DisclosureTriangle"}
PLACES = {"complementary", "navigation", "region", "dialog", "tablist", "menu", "toolbar", "group", "log"}


def screen_reader_problems(page: Page) -> list[str]:
    """Read the accessibility tree, as a screen reader would, and say what it can't make sense of."""
    session = page.context.new_cdp_session(page)
    nodes = session.send("Accessibility.getFullAXTree")["nodes"]
    session.detach()
    problems: list[str] = []
    seen: dict[str, int] = {}
    for node in nodes:
        if node.get("ignored"):
            continue
        role, name = node.get("role", {}).get("value", ""), node.get("name", {}).get("value", "").strip()
        states = {item["name"]: item["value"].get("value") for item in node.get("properties", [])}
        seen[role] = seen.get(role, 0) + 1
        if role in CONTROLS and not name:
            problems.append(f"a {role} without a name")
        if role in CONTROLS and not states.get("focusable") and not states.get("disabled"):
            problems.append(f"the {role} {name!r} can't have the keyboard focus")
        if role in PLACES - {"group"} and not name:
            problems.append(f"a {role} without a name")
    # An open dialog takes the rest of the page out of the tree, as it should.
    for role in () if seen.get("dialog") else ("main", "banner"):
        if seen.get(role) != 1:
            problems.append(f"{seen.get(role, 0)} {role} landmarks instead of one")
    headings = page.locator("h1:visible").count()
    if headings != 1:
        problems.append(f"{headings} main headings instead of one")
    return problems


def accessibility(studio: Studio) -> str:
    """Every screen in the accessibility tree, and every control in reach at twice the size."""
    page = studio.page
    page.goto(studio.base)
    page.get_by_role("heading", name="What do you want to build?").wait_for(timeout=WAIT_MS)
    problems = [f"home: {problem}" for problem in screen_reader_problems(page)]

    def check(where: str, part: str) -> None:
        problems.extend(f"{where}: {problem}" for problem in screen_reader_problems(page))
        # 200% zoom shows half as many points, and larger text makes everything on the full window larger.
        for size, width, text in (("zoomed to 200%", 800, "100%"), ("with 200% text", 1600, "200%")):
            page.set_viewport_size({"width": width, "height": 450 if width == 800 else 900})
            page.evaluate("size => { document.documentElement.style.fontSize = size; }", text)
            problems.extend(f"{where} {size}: {name!r} is out of reach" for name in page.evaluate(OUT_OF_REACH, part))
            if where in ("Home", "World", "Objects"):
                studio.shot(f"large-{where.lower()}-{width}")
        page.set_viewport_size({"width": 1600, "height": 900})
        page.evaluate("document.documentElement.style.fontSize = ''")
        print(f"  {where} checked", flush=True)

    check("Home", "main, header")
    world = studio.open_world()
    studio.hold_view(True)
    check("World", "main, header")
    tools = ("Objects", "Add", "Sky", "Water", "Plants", "Ground", "Sound", "Spells")
    for tool in tools:
        studio.button(tool).click()
        expect(studio.button(tool)).to_have_attribute("aria-pressed", "true")
        check(tool, ".dock")
    studio.button(tools[-1]).click()
    expect(studio.button(tools[-1])).to_have_attribute("aria-pressed", "false")
    studio.button("Details").click()
    for tab in page.get_by_role("tab").all():
        tab.click()
        expect(tab).to_have_attribute("aria-selected", "true")
        check(f"Details {tab.inner_text()}", ".dock")
    studio.button("Details").click()
    for name in ("Export", "Settings", world["name"]):
        studio.button(name).click()
        page.get_by_role("dialog").wait_for()
        check(f"Dialog {name}", "dialog[open]")
        page.keyboard.press("Escape")
        page.get_by_role("dialog").wait_for(state="detached")
    studio.button("Home").click()
    studio.button(f"{world['name']} options").first.click()
    page.get_by_role("menu").wait_for()
    check("World options", ".menu__list")
    assert not problems, f"{len(problems)} problems: " + "; ".join(problems[:20])
    return f"home, the world, {len(tools)} tools, the details, a menu and three dialogs, by name and at twice the size"


def without_a_mouse(studio: Studio) -> str:
    """The first run with the keyboard alone: make a world, change it, plant, play and leave."""
    page = studio.page
    keys = page.keyboard

    def focused() -> str:
        focus = page.evaluate(FOCUS)
        assert focus["ring"], f"nothing shows that {focus['name']!r} has the keyboard focus"
        return focus["name"]

    def go_to(name: str, key: str = "Tab") -> None:
        passed = []
        for _ in range(70):
            keys.press(key)
            passed.append(focused())
            if passed[-1] == name:
                print(f"  {name}: {len(passed)} presses", flush=True)
                return
        raise AssertionError(f"{key} never reached {name!r}: {passed}")

    page.goto(studio.base)
    page.get_by_role("heading", name="What do you want to build?").wait_for(timeout=WAIT_MS)
    go_to("Describe a world")
    keys.type(SMALL_WORLD)
    keys.press("Enter")
    page.wait_for_url(re.compile(r"#/world/"), timeout=GENERATION_TIMEOUT_MS)
    studio.wait_until_drawn()
    assert page.evaluate("document.activeElement !== document.body"), "the keyboard was lost when the world opened"
    studio.hold_view(True)

    keys.press("/")
    prompt = page.get_by_label("Change this world")
    expect(prompt).to_be_focused()
    keys.type("Add two benches")
    keys.press("Enter")
    expect(page.locator(".prompt__answer")).to_have_text("Added 2 benches.", timeout=GENERATION_TIMEOUT_MS)
    expect(prompt).to_be_focused()
    go_to("Undo: Add two benches", "Shift+Tab")
    keys.press("Enter")
    expect(page.get_by_role("button", name="Redo: Add two benches")).to_be_focused(timeout=120_000)

    go_to("Objects", "Shift+Tab")
    keys.press("Enter")
    page.get_by_role("complementary", name="Objects").wait_for()
    row = page.locator(".objects__row[tabindex='0']")
    first = row.inner_text()
    go_to(first)
    keys.press("ArrowDown")
    second = focused()
    for _ in range(40):  # the focus moves once the list is drawn again
        if second != first:
            break
        page.wait_for_timeout(250)
        second = focused()
    assert second != first, "the arrow keys don't move through the list"
    keys.press("Enter")
    page.get_by_role("complementary", name=second).wait_for(timeout=WAIT_MS)
    expect(page.get_by_role("complementary", name=second).get_by_label("Turn")).to_be_visible()
    go_to("Close objects", "Shift+Tab")
    keys.press("Enter")
    expect(studio.button("Objects")).to_be_focused()

    go_to("Plants")
    keys.press("Enter")
    go_to("World view")
    studio.hold_view(False)
    keys.press("ArrowRight")
    keys.press("+")
    studio.shot("keyboard")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as planted:
        keys.press("Enter")
    assert planted.value.ok, f"planting failed (HTTP {planted.value.status}): {planted.value.text()}"
    expect(studio.button("Undo")).to_be_enabled(timeout=WAIT_MS)

    studio.hold_view(True)
    go_to("Play world", "Shift+Tab")
    studio.hold_view(False)
    keys.press("Enter")
    page.get_by_role("list", name="Controls").wait_for(timeout=60_000)
    # All of the screen is the game now, so nothing needs to show where the keys go, and nothing lies over the world.
    game = page.evaluate(FOCUS)
    assert game["name"] == "World exploration", f"the keyboard is on {game['name']!r} while playing"
    assert not game["ring"], "a frame lies over the world while playing"
    keys.press("Escape")
    page.get_by_role("dialog", name="Paused").wait_for(timeout=WAIT_MS)
    go_to("Leave the world")
    keys.press("Enter")
    expect(studio.button("Play world")).to_be_enabled(timeout=WAIT_MS)
    assert page.evaluate("document.activeElement !== document.body"), "the keyboard was lost when Play ended"
    return "a world made, changed, undone, walked through, planted and played with the keyboard alone"

# Counts what the page draws, and keeps a chat request back until `letGo` is called.
KEEP_WAITING = """() => {
  window.drawn = 0;
  for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
    const draw = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...how) { window.drawn += 1; return draw.apply(this, how); };
  }
  const send = window.fetch;
  window.fetch = (to, how) => !String(to).includes("/chat/stream") ? send(to, how) : new Promise((resolve, reject) => {
    how?.signal?.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")));
    window.letGo = () => resolve(send(to, how));
  });
}"""


def world_waits(studio: Studio) -> str:
    """Nothing is drawn while an answer is worked out, and Stop gives the words back (#557)."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")
    studio.open_world()
    page.evaluate(KEEP_WAITING)
    page.wait_for_function("window.drawn > 0", timeout=WAIT_MS)
    world, prompt = page.locator(".viewport__canvas"), page.get_by_label("Change this world")

    def ask(words: str) -> None:
        prompt.fill(words)
        prompt.press("Enter")
        page.wait_for_function("() => Boolean(window.letGo)", timeout=WAIT_MS)
        expect(world).to_have_attribute("data-still", "true")

    ask("Add two benches")
    before = page.evaluate("window.drawn")
    page.wait_for_timeout(1500)
    assert page.evaluate("window.drawn") == before, "the world was drawn while the answer was worked out"
    studio.shot("world-waits")
    page.evaluate("() => { const go = window.letGo; window.letGo = null; go(); }")
    expect(page.locator(".prompt__answer")).to_have_text("Added 2 benches.", timeout=GENERATION_TIMEOUT_MS)
    expect(world).to_have_attribute("data-still", "false")
    page.wait_for_function(f"window.drawn > {before}", timeout=WAIT_MS)

    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    ask("Make it foggy")
    page.get_by_role("log", name="Conversation").get_by_role("button", name="Stop").click()
    expect(world).to_have_attribute("data-still", "false")
    expect(prompt).to_have_value("Make it foggy")
    expect(page.locator(".prompt__answer")).to_have_text("Added 2 benches.")
    return "the world stood still until the answer was there, and Stop gave the words back"


def talk_to_someone(studio: Studio) -> str:
    """Walk up to somebody, talk, and see them do what they agree to while Play goes on."""
    page = studio.page
    project = studio.open_world("A flat 200 m meadow with no people")
    edits = f"{studio.base}/api/projects/{project['id']}/edits"
    person = {"type": "add_object", "kind": "person", "label": "Mara", "position": [40, 0, 40]}
    made = httpx.post(edits, json={"commands": [person]}, timeout=60)
    made.raise_for_status()
    mara = next(item for item in made.json()["project"]["preview"]["objects"] if item["label"] == "Mara")
    place = {"x": mara["position"][0], "z": mara["position"][2] + 1.8, "yaw": 0, "pitch": 0.1, "time": 0.45,
             "firstPerson": False, "cycle": False}
    saved = {"version": 1, "seed": project["preview"]["terrain"]["seed"], "position": place}
    page.evaluate("([slot, saved]) => localStorage.setItem(slot, saved)", [f"p2w-play-{project['id']}", json.dumps(saved)])
    page.reload()
    studio.wait_until_drawn()
    page.get_by_role("button", name="Play world").click()
    page.keyboard.press("Escape")
    menu = page.get_by_role("dialog", name="Paused")
    menu.get_by_role("button", name="Go to my saved place").click()
    menu.get_by_role("button", name="Keep playing").click()
    page.get_by_text("Talk to Mara").wait_for(timeout=WAIT_MS)
    page.keyboard.press("e")

    talk = page.get_by_role("dialog", name="Talking to Mara")
    talk.get_by_text("I'm Mara").wait_for()
    box = talk.get_by_role("textbox")
    expect(box).to_be_focused()
    expect(box).to_have_value("")
    box.fill("I'm Sam. Who are you?")
    page.keyboard.press("Enter")
    talk.get_by_text("not AI").wait_for(timeout=GENERATION_TIMEOUT_MS)
    page.wait_for_timeout(1500)
    studio.shot("talk")
    page.keyboard.press("Escape")
    expect(talk).to_have_count(0)
    # They know the player again.
    page.keyboard.press("e")
    talk.get_by_text("Sam").first.wait_for()
    box.fill("Please walk around")
    page.keyboard.press("Enter")
    # They leave once they have said so, and the world hasn't stopped.
    expect(talk).to_have_count(0, timeout=GENERATION_TIMEOUT_MS)
    expect(page.get_by_role("button", name="Play world")).to_have_count(0)
    now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()
    doing = next(item["person"]["doing"] for item in now["preview"]["objects"] if item["id"] == mara["id"])
    assert doing == "stroll", f"Mara agreed to walk around, but the world says {doing}"
    return "walk up to somebody, a greeting, an answer, being remembered, and a request they carry out"


def describe_somebody(studio: Studio) -> str:
    """Make somebody by describing them, then shape them by hand and in words, and take a change back."""
    page = studio.page
    page.emulate_media(reduced_motion="reduce")  # The camera jumps, so the pictures show what it goes to.
    project = studio.open_world("A flat 200 m meadow with no people")

    def somebody() -> dict:
        now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]["objects"]
        return next(item for item in now if item["kind"] == "person")

    prompt = page.get_by_label("Change this world")
    prompt.fill("Make an old fisherman with a grey beard, round glasses and a scar on his cheek")
    prompt.press("Enter")
    # Four designs come first, and nobody is in the world until one is picked.
    designs = page.get_by_role("dialog", name="Pick a design")
    designs.wait_for(timeout=GENERATION_TIMEOUT_MS)
    ready = designs.locator("canvas[data-ready]")
    expect(ready).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(500)
    studio.shot("designs")
    now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]["objects"]
    assert all(item["kind"] != "person" for item in now), "somebody is in the world before a design was picked"
    designs.get_by_role("tab", name="Face").click()
    page.wait_for_timeout(1500)
    studio.shot("designs-faces")
    designs.get_by_role("button", name="In between").click()
    expect(designs.get_by_role("button", name="2. In between")).to_have_attribute("aria-pressed", "true", timeout=60_000)
    expect(ready).to_have_count(4, timeout=180_000)
    designs.get_by_role("button", name="1. First designs").click()
    expect(ready).to_have_count(4, timeout=180_000)
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    expect(page.locator(".prompt__answer")).to_contain_text("grey beard", timeout=GENERATION_TIMEOUT_MS)
    made = somebody()
    figure = made["person"]["figure"]
    assert (made["person"]["beard"], figure["years"], figure["glasses"], figure["marks"]["scar"]) == ("full", 72, "round", "cheek"), made
    # They are selected, so everything about them can be changed at once.
    panel = page.get_by_role("complementary", name=made["label"])
    panel.get_by_text("Made from: old fisherman").wait_for(timeout=30_000)
    page.wait_for_timeout(1500)
    studio.shot("person-made")

    heavier = studio.saves_slider("Weight", "ArrowRight", "The weight")
    assert heavier["person"]["figure"]["weight"] > -1, heavier
    studio.tab("Face").click()
    panel.get_by_text("Nose", exact=True).click()
    nose = panel.get_by_role("slider", name="Tip width", exact=True)
    nose.scroll_into_view_if_needed()
    wider = studio.saves_slider("Tip width", "ArrowRight", "The nose")
    assert "noseTipWidth" in wider["person"]["figure"]["shape"], wider
    page.wait_for_timeout(1500)
    studio.shot("person-face")
    studio.tab("Clothes").click()
    with page.expect_response(lambda response: response.url.endswith("/edits")) as dressed:
        panel.get_by_label("Outfit").select_option("suit")
    assert studio.command(dressed.value, "The outfit")["person"]["figure"]["outfit"] == "suit"

    box = panel.get_by_label("In your own words")
    expect(box).to_be_editable(timeout=15_000)
    box.fill("bald, with a red tie")
    box.press("Enter")
    expect(page.locator(".prompt__answer")).to_contain_text("bald", timeout=GENERATION_TIMEOUT_MS)
    changed = somebody()["person"]
    assert (changed["hairstyle"], changed["figure"]["outfit"], changed["beard"]) == ("bald", "suit", "full"), changed
    page.wait_for_timeout(1500)
    studio.shot("person-changed")
    studio.button("Undo").click()
    expect(page.locator(".viewport[data-drawn=true]")).to_be_visible(timeout=30_000)
    page.wait_for_function("""async ([url, id]) => {
      const project = await (await fetch(url)).json();
      return project.preview.objects.find((item) => item.id === id).person.hairstyle !== 'bald';
    }""", arg=[f"{studio.base}/api/projects/{project['id']}", made["id"]], timeout=30_000)
    return "somebody from a sentence, shaped with sliders, dressed from a list, changed in words and taken back"


def a_master_and_its_floor(studio: Studio) -> str:
    """Start a floor from the master's land, build on it, bring it in with a button, and again with a sentence."""
    page = studio.page
    master = studio.open_world("A flat 400 m meadow at noon with no houses and 10 trees")
    page.get_by_role("navigation", name="Tools").get_by_role("button", name="Maps").click()
    studio.button("New floor").click()
    dialog = page.get_by_role("dialog", name="New floor")
    studio.shot("new-floor")
    dialog.get_by_role("radio", name=re.compile("Use the land there")).click()
    dialog.get_by_label("Name", exact=True).fill("Old mill")
    dialog.get_by_role("button", name="Add the floor").click()

    bar = page.get_by_role("group", name="This floor and its master")
    bar.get_by_text("Old mill").wait_for(timeout=60_000)
    studio.wait_until_drawn()
    prompt = page.get_by_label("Change this world")
    prompt.fill("Add a modern building 10 feet tall with white walls.")
    prompt.press("Enter")
    expect(page.locator(".prompt__answer")).to_have_text("Added a modern building.", timeout=GENERATION_TIMEOUT_MS)
    studio.shot("floor")
    bar.get_by_role("button", name="Bring into master").click(timeout=WAIT_MS)

    floors = page.get_by_role("list", name="Floors")
    floors.get_by_text("In the master").wait_for(timeout=GENERATION_TIMEOUT_MS)
    expect(bar).to_have_count(0)
    studio.wait_until_drawn()
    studio.shot("master")
    joined = httpx.get(f"{studio.base}/api/projects/{master['id']}", timeout=30).json()["preview"]
    houses = [item["id"] for item in joined["objects"] if item["kind"] == "building"]
    assert len(houses) == 1 and houses[0].startswith("f1_"), f"the floor's building isn't in the master: {houses}"
    studio.button("Undo").click(timeout=WAIT_MS)
    floors.get_by_text("Not in yet").wait_for(timeout=GENERATION_TIMEOUT_MS)
    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    prompt.fill("Bring floor 1 into the master")
    prompt.press("Enter")
    expect(page.locator(".prompt__answer").last).to_contain_text("Old mill is in the master now", timeout=GENERATION_TIMEOUT_MS)
    floors.get_by_text("In the master").wait_for(timeout=WAIT_MS)
    return "a floor from the master's land with a building of its own, brought in, undone, and brought in by a sentence"


def cast_a_spell(studio: Studio) -> str:
    """Describe a spell in the chat, pick one of its designs, then cast it in Play at the enemy that came with it."""
    page = studio.page
    project = studio.open_world()
    prompt = page.get_by_label("Change this world")
    prompt.fill("Create an ice spell that with Q lands 20 ice shards on the target enemy")
    prompt.press("Enter")

    def now() -> dict:
        return httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]

    # Several designs come first, each cast again and again, and nothing is in the world until one is picked.
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(1500)
    studio.shot("spell-designs")
    assert not now().get("spells"), "a spell was made before a design was picked"
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    expect(page.locator(".prompt__answer").last).to_contain_text("20 ice shards", timeout=60_000)
    # It opens in the panel where everything about it can be changed.
    expect(page.get_by_role("list", name="Spells in this world").get_by_role("button", pressed=True)).to_have_count(1)
    expect(page.get_by_role("combobox", name="Moves")).to_be_visible()
    preview = now()
    assert [(spell["key"], spell["count"]) for spell in preview["spells"]] == [("q", 20)], preview["spells"]
    assert [item["prop_kind"] for item in preview["objects"] if (item.get("parts") or {}).get("foe")] == ["golem"]

    # The new enemy is looked at and a picture of the world is taken, which keeps software WebGL busy for a while.
    page.get_by_role("button", name="Play world").click(timeout=GENERATION_TIMEOUT_MS)
    slot = page.get_by_role("list", name="Spells").get_by_role("listitem")
    slot.wait_for(timeout=60_000)
    # The mark is on the golem before anything is cast.
    page.wait_for_function("document.querySelector('[data-enemy]').style.opacity === '1'", timeout=60_000)
    studio.shot("spell-aim")
    page.keyboard.press("q")
    page.wait_for_function("!document.querySelector('[data-slot]').classList.contains('fight__slot--ready')", timeout=WAIT_MS)
    # The shards land one after the other, and each takes some of its health.
    health = "Number(document.querySelector('[data-health]').style.transform.match(/scaleX\\((.*)\\)/)?.[1] ?? 1)"
    page.wait_for_function(f"{health} < 0.95", timeout=120_000)
    studio.shot("spell-lands")
    page.wait_for_function(f"{health} < 0.65", timeout=120_000)
    left = page.evaluate(health)
    assert left > 0.2, f"one cast left the golem {left:.0%} of its health"
    studio.shot("spell-after")
    return f"a sentence gave four designs, the picked one came with an enemy, and one press of Q left it {left:.0%} of its health"


def describe_an_enemy(studio: Studio) -> str:
    """Describe animals and monsters in the chat, change them in words and by hand, then meet them in Play."""
    page = studio.page
    project = studio.open_world("A flat 200 m meadow with no people")

    def creatures() -> list[dict]:
        now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]["objects"]
        return [item for item in now if item.get("prop_kind") == "creature"]

    prompt = page.get_by_label("Change this world")
    prompt.fill("Three wolves that circle me")
    prompt.press("Enter")
    # Each design is modelled, moves and attacks in its own window before one is picked.
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(1500)
    studio.shot("creature-designs")
    assert not creatures(), "a creature was made before a design was picked"
    studio.pick_first("3 of them")
    pack = creatures()
    assert [item["asset"]["params"]["kind"] for item in pack] == ["wolf"] * 3, pack
    spots = [(item["position"][0], item["position"][2]) for item in pack]
    close = min(math.dist(one, other) for at, one in enumerate(spots) for other in spots[at + 1:])
    assert close > 0.8, f"two wolves stand {close:.2f} m apart"
    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    prompt.fill("Give the wolves curved horns")
    prompt.press("Enter")
    expect(page.locator(".prompt__answer").last).to_contain_text("Changed how 3 wolves look", timeout=60_000)
    assert {item["asset"]["params"].get("horns") for item in creatures()} == {"curved"}

    # One by itself opens in the panel where each part of it can be changed.
    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    prompt.fill("Add a minotaur with a huge axe that charges at me")
    prompt.press("Enter")
    studio.pick_first("")
    [bull] = [item for item in creatures() if item["asset"]["params"]["kind"] == "minotaur"]
    panel = page.get_by_role("complementary", name=bull["label"])
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        panel.get_by_label("Covered in").select_option("ice")
    assert Studio.command(saved.value, "What covers a creature")["creature"] == {"coat": "ice"}
    page.wait_for_timeout(3000)
    studio.shot("creature-panel")

    # By itself it shows its movements, and leaves with them, its bones and its skin.
    studio.button("Add").click()
    page.get_by_label("Search things to add").fill("Wolf")
    shelf = page.get_by_role("region", name="Creatures", exact=True)
    shelf.get_by_role("button", name="Add Wolf", exact=True).hover()
    shelf.get_by_role("button", name="Look closer at Wolf").click()
    alone = page.get_by_role("dialog", name="Wolf")
    movement = alone.get_by_label("Movement")
    movement.select_option("Run", timeout=180_000)
    page.wait_for_timeout(2000)
    studio.shot("creature-alone")
    with page.expect_download(timeout=180_000) as packed:
        alone.get_by_role("button", name="Save for a game").click()
    with zipfile.ZipFile(packed.value.path()) as pack_file:
        model = pack_file.read("Models/SK_Wolf.glb")
    file = json.loads(model[20:20 + int.from_bytes(model[12:16], "little")])
    clips = [clip["name"] for clip in file["animations"]]
    assert {"Stand", "Walk", "Run", "Strike", "Fall"} <= set(clips), clips
    assert len(file["skins"][0]["joints"]) > 20 and len(file["images"]) >= 4, "the wolf left without its bones or its skin"
    alone.get_by_role("button", name="Close Wolf").click()

    # The place where Play usually begins can be far from where somebody put an enemy, so it can begin in front of one.
    panel.get_by_role("button", name="Meet it in Play").click(timeout=GENERATION_TIMEOUT_MS)
    page.wait_for_function("document.querySelector('[data-enemy]')?.style.opacity === '1'", timeout=120_000)
    page.wait_for_timeout(4000)
    studio.shot("creature-play")
    return f"three wolves {close:.1f} m apart got horns by a sentence, a minotaur turned to ice by hand, both came in Play, and a wolf left with {len(clips)} movements"


def call_a_helper(studio: Studio) -> str:
    """Describe a spell that calls somebody, change who comes by hand, then call them in Play."""
    page = studio.page
    project = studio.open_world("A flat 200 m meadow with no people")

    def helper() -> dict:
        [spell] = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]["spells"]
        [effect] = [each for each in spell["does"] if each["what"] == "summon"]
        return effect["helper"]

    prompt = page.get_by_label("Change this world")
    prompt.fill("Create a spell on F that summons a wolf for 40 seconds")
    prompt.press("Enter")
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(1500)
    studio.shot("helper-designs")
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    assert (helper()["label"], helper()["count"]) == ("Wolf", 1), helper()

    # Who comes is opened under what the spell does, and changes like a creature in the world.
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_role("combobox", name="Horns").select_option("curved")
    changed = Studio.command(saved.value, "The horns of a helper")["spell"]["does"][0]["helper"]
    assert changed["look"]["horns"] == "curved", changed
    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    prompt.fill("Make the wolf bigger")
    prompt.press("Enter")
    # The answer before this one names the wolf as well.
    expect(page.locator(".prompt__answer").last).to_contain_text("Changed.", timeout=60_000)
    assert helper()["size"][1] > 1 and helper()["look"]["horns"] == "curved", helper()
    studio.shot("helper-panel")

    page.get_by_role("button", name="Play world").click(timeout=GENERATION_TIMEOUT_MS)
    page.get_by_role("list", name="Spells").get_by_role("listitem").wait_for(timeout=60_000)
    page.keyboard.press("f")
    page.wait_for_function("document.querySelector('[data-called]')?.hidden === false", timeout=120_000)
    page.wait_for_timeout(3000)
    studio.shot("helper-play")
    return f"a wolf got curved horns by hand, grew to {helper()['size'][1]:g} m by a sentence, and came at the press of F"


def send_a_model(studio: Studio) -> str:
    """Name a model in a spell, change which one it is and what it's made of by hand, then cast it in Play."""
    page = studio.page
    project = studio.open_world("A flat 200 m meadow with no people")

    def sent() -> dict:
        now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]
        [spell] = now["spells"]
        return spell["thing"]

    prompt = page.get_by_label("Change this world")
    prompt.fill("Create a spell on F that drops a giant piano on the enemy")
    prompt.press("Enter")
    # There is no piano. The answer says so, and names what there is.
    expect(page.locator(".prompt__answer").last).to_contain_text("I have no model of a piano", timeout=60_000)
    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    prompt.fill("Create a spell on F that drops a giant anvil on the enemy")
    prompt.press("Enter")
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(1500)
    studio.shot("thing-designs")
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    thing = sent()
    assert (thing["label"], thing["goes"]) == ("Anvil", "fall"), thing

    # Another model, by hand: it comes the way the anvil did.
    page.get_by_role("button", name="Choose another model").click()
    page.get_by_role("searchbox", name="Search a model for this spell").fill("bell")
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_role("button", name="Send Bell", exact=True).click(timeout=60_000)
    assert Studio.command(saved.value, "The model of a spell")["spell"]["thing"]["label"] == "Bell"
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_role("combobox", name="Made of").select_option("ice")
    thing = Studio.command(saved.value, "What it's made of")["spell"]["thing"]
    assert (thing["goes"], thing["shown"]) == ("fall", "ice"), thing
    studio.shot("thing-panel")

    page.get_by_role("button", name="Play world").click(timeout=GENERATION_TIMEOUT_MS)
    page.wait_for_function("document.querySelector('[data-enemy]')?.style.opacity === '1'", timeout=120_000)
    page.keyboard.press("f")
    health = "Number(document.querySelector('[data-health]').style.transform.match(/scaleX\\((.*)\\)/)?.[1] ?? 1)"
    page.wait_for_function(f"{health} < 0.9", timeout=120_000)
    left = page.evaluate(health)
    studio.shot("thing-play")
    return f"a missing piano was said, an anvil became a bell of ice by hand, and it left the enemy {left:.0%} of its health"


def fill_a_space(studio: Studio) -> str:
    """Name a shape in a spell, change it by a sentence and by hand, then cast it in Play."""
    page = studio.page
    project = studio.open_world("A flat 200 m meadow with no people")

    def spell() -> dict:
        now = httpx.get(f"{studio.base}/api/projects/{project['id']}", timeout=10).json()["preview"]
        [only] = now["spells"]
        return only

    prompt = page.get_by_label("Change this world")
    prompt.fill("Create a ring of fire around the enemy on F, 20 meters across")
    prompt.press("Enter")
    designs = page.get_by_role("dialog", name="Pick a design")
    expect(designs.locator("canvas[data-ready]")).to_have_count(4, timeout=180_000)
    page.wait_for_timeout(1500)
    studio.shot("field-designs")
    designs.get_by_role("button", name=re.compile("^Pick ")).first.click()
    expect(designs).to_have_count(0, timeout=60_000)
    made = spell()
    assert (made["element"], made["key"]) == ("fire", "f"), made
    assert (made["field"]["outline"], made["field"]["long"], made["field"]["at"]) == ("ring", 20, "aim"), made

    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    prompt.fill("Make the ring twice as high")
    prompt.press("Enter")
    expect(page.locator(".prompt__answer").last).to_contain_text("Changed", timeout=60_000)
    high = spell()["field"]["high"]
    assert high == 2 * made["field"]["high"], (made["field"], high)
    # By hand: another shape, as far across as it was. It stands in the world meanwhile.
    expect(prompt).to_be_enabled(timeout=WAIT_MS)
    with page.expect_response(lambda response: response.url.endswith("/edits")) as saved:
        page.get_by_role("combobox", name="Shape").select_option("dome", timeout=60_000)
    field = Studio.command(saved.value, "The shape of a field")["spell"]["field"]
    assert (field["outline"], field["long"], field["at"]) == ("dome", 20, "aim"), field
    page.wait_for_timeout(2500)
    studio.shot("field-panel")

    page.get_by_role("button", name="Play world").click(timeout=GENERATION_TIMEOUT_MS)
    page.wait_for_function("document.querySelector('[data-enemy]')?.style.opacity === '1'", timeout=120_000)
    page.keyboard.press("f")
    health = "Number(document.querySelector('[data-health]').style.transform.match(/scaleX\\((.*)\\)/)?.[1] ?? 1)"
    page.wait_for_function(f"{health} < 0.95", timeout=120_000)
    left = page.evaluate(health)
    studio.shot("field-play")
    return f"a ring of fire grew to {high:g} m by a sentence, became a dome by hand, and burned an enemy in it down to {left:.0%}"


WINDOWS_APP = """(() => {
    // Plays packaging/windows/installer/StudioWindow.cs: what the page says is kept, and answered as the window would.
    const listeners = new Set(), news = { kind: 'update', state: 'looking', version: '', installed: '0.5.9', share: 0, why: '', automatic: true };
    const tell = (data) => setTimeout(() => listeners.forEach((listener) => listener({ data })));
    window.heard = [];
    window.updateNews = (change) => tell({ ...Object.assign(news, change) });
    window.chrome = Object.assign(window.chrome || {}, { webview: {
        addEventListener: (_, listener) => listeners.add(listener), removeEventListener: (_, listener) => listeners.delete(listener),
        postMessage: (message) => {
            window.heard.push(message);
            if (message.startsWith('bar:')) tell({ kind: 'buttons', width: 138 * devicePixelRatio });
            if (message === 'update') tell(news);
            if (message === 'update:on' || message === 'update:off') window.updateNews({ automatic: message === 'update:on' });
        },
    } });
})()"""


def windows_app(studio: Studio) -> str:
    """The page as the Windows app shows it: one top bar, room for the window's buttons, and updates by itself (#546, #548)."""
    page = studio.page
    page.add_init_script(WINDOWS_APP)
    studio.open_world()
    bar = page.get_by_role("banner")
    height = page.evaluate("Math.round(document.querySelector('.topbar').getBoundingClientRect().height * devicePixelRatio)")
    assert f"bar:{height}" in page.evaluate("window.heard"), f"the window doesn't know its bar is {height} high"

    def clear_of_the_buttons() -> None:
        """Nothing to press lies under the window's buttons, in whatever width."""
        page.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--window-buttons').trim() === '138px'")
        under = page.evaluate("""() => [...document.querySelectorAll('.topbar button, .topbar a, dialog[open] button')]
            .filter((button) => { const at = button.getBoundingClientRect();
                return at.width && at.right > innerWidth - 138 && at.top < document.querySelector('.topbar').offsetHeight; })
            .map((button) => button.ariaLabel || button.textContent)""")
        assert not under, f"under the window's buttons: {under}"

    clear_of_the_buttons()
    drags = page.evaluate("""() => ['.topbar', '.topbar button'].map((what) => {
        const style = getComputedStyle(document.querySelector(what));
        return style.getPropertyValue('app-region') || style.getPropertyValue('-webkit-app-region'); })""")
    assert drags == ["drag", "no-drag"], f"the bar moves the window and its buttons don't: {drags}"
    studio.shot("windows-app-bar")

    # A new version is on its way, then ready.
    page.evaluate("window.updateNews({ state: 'getting', version: '0.6.0', share: 0.34 })")
    bar.get_by_role("button", name="Getting 0.6.0: 34%").click()
    about = page.get_by_role("dialog", name="Settings")
    expect(about).to_contain_text("Getting version 0.6.0: 34%. You can go on working.")
    clear_of_the_buttons()
    studio.shot("windows-app-getting")
    page.evaluate("window.updateNews({ state: 'ready', share: 1 })")
    expect(about.get_by_role("button", name="Restart now")).to_be_visible()
    about.get_by_label("Get new versions by itself when it opens").click()
    page.wait_for_function("() => window.heard.includes('update:off')")
    about.get_by_role("button", name="Third-party notices").click()
    page.keyboard.press("Escape")
    bar.get_by_role("button", name="Restart to update").click()
    assert page.evaluate("window.heard.slice(-2)") == ["notices", "update:restart"], page.evaluate("window.heard")
    page.evaluate("window.updateNews({ state: 'failed', why: 'The update to 0.6.0 did not finish.' })")
    bar.get_by_role("button", name="Update didn't work").click()
    expect(about).to_contain_text("The update to 0.6.0 did not finish.")
    about.get_by_role("button", name="Try again").click()
    page.keyboard.press("Escape")
    page.wait_for_function("() => window.heard.at(-1) === 'update:get'")

    # A narrow window, then Play, which has a slim bar of its own.
    page.set_viewport_size({"width": 900, "height": 600})
    clear_of_the_buttons()
    studio.shot("windows-app-narrow")
    page.set_viewport_size({"width": 1600, "height": 900})
    studio.button("Play world").click()
    expect(page.locator(".play")).to_be_visible()
    slim = page.evaluate("Math.round(document.querySelector('.topbar').getBoundingClientRect().height * devicePixelRatio)")
    page.wait_for_function("(slim) => window.heard.at(-1) === `bar:${slim}`", arg=slim)
    assert 0 < slim < height, f"Play's bar is {slim} high, the studio's {height}"
    studio.shot("windows-app-play")
    return "one bar holds the page's and the window's buttons, moves the window, and an update shows from its start to its restart"


TESTS: dict[str, tuple[str, Callable[[Studio], str]]] = {
    "scene": ("Prompt to scene", prompt_to_scene),
    "home": ("Home screen", home_screen),
    "picture": ("A world from a photo", from_a_picture),
    "handles": ("Move things by hand", handles),
    "whole-world": ("The whole world from outside", whole_world),
    "grass": ("The look of the grass", grass),
    "play": ("Play the world", play_the_world),
    "talk": ("Talk to somebody", talk_to_someone),
    "person": ("Somebody from a description", describe_somebody),
    "spell": ("A spell from a sentence", cast_a_spell),
    "creature": ("Animals and monsters from a sentence", describe_an_enemy),
    "helper": ("Somebody called by a spell", call_a_helper),
    "thing": ("A model sent by a spell", send_a_model),
    "field": ("A spell that fills a space", fill_a_space),
    "keyboard": ("Without a mouse", without_a_mouse),
    "accessibility": ("Screen reader and large text", accessibility),
    "chat": ("Chat edit, undo and redo", chat_and_undo),
    "waits": ("The world stands still while the chat works", world_waits),
    "houses": ("Houses from the chat", houses_from_chat),
    "walls": ("Walls of any size", walls_of_any_size),
    "ocean": ("An ocean, a bridge and a mansion", ocean_and_bridge),
    "swim": ("Swimming and diving", swimming),
    "created": ("Made for every world", made_for_every_world),
    "parts": ("Things that do something", things_that_do_something),
    "materials": ("Surface materials", surface_materials),
    "surface-further": ("A surface goes to a paint program and comes back", surface_goes_out),
    "plants": ("Plants painted on the ground", plants),
    "water": ("Water features", water_features),
    "atmosphere": ("Atmosphere", atmosphere),
    "sound": ("How loud everything is", sound_levels),
    "recording": ("A recording of one's own", own_recordings),
    "floors": ("A master and its floor", a_master_and_its_floor),
    "first-steps": ("First steps", first_steps),
    "further": ("A sound goes to another program and comes back", another_program),
    "objects": ("Name and hide things", object_list),
    "exports": ("Exports", exports),
    "game": ("A game without the studio", a_game),
    "falling": ("Things that fall", things_that_fall),
    "local-ai": ("Local AI offer", local_ai),
    "windows-app": ("The page inside the Windows app", windows_app),
    "own-models": ("Your own models", own_models),
    "model-editor": ("Editing a model", model_editor),
    "model-further": ("A model goes to another program and comes back", model_goes_out),
}


def run_test(browser: Browser, base: str, out: Path, name: str) -> tuple[str | None, str]:
    """Run one test on a page of its own. Returns the failure, if any, and what it proved."""
    # Half a pixel per point: the same studio at the same size, with a quarter of
    # the 3D pixels. A processor draws them, and at full size one frame in play
    # mode can take longer than a click may wait.
    context = browser.new_context(viewport={"width": 1600, "height": 900}, device_scale_factor=0.5)
    context.set_default_timeout(WAIT_MS)
    # Explicit screenshots are saved by the tests. Capturing every WebGL frame
    # makes trace finalization prohibitively slow on software renderers.
    context.tracing.start(screenshots=False, snapshots=True)
    context.add_init_script(HOLD_FRAMES)
    # The greeting has a test of its own, and would lie over the world in the others.
    context.add_init_script("try { localStorage.setItem('p2w-first-steps', '1'); } catch { /* a game in a frame of its own has no storage */ }")
    page = context.new_page()
    page_errors: list[str] = []
    page.on("pageerror", lambda error: page_errors.append(str(error)))
    # Errors the studio caught and logged itself, said only when the test fails.
    logged: list[str] = []
    page.on("console", lambda line: logged.append(line.text) if line.type == "error" else None)
    failure, detail = None, ""
    try:
        detail = TESTS[name][1](Studio(page, base, out))
        assert not page_errors, f"uncaught errors in the page: {page_errors}"
        # What the graphics card can't build isn't drawn: whole worlds went missing that way, with every other check passing.
        unbuilt = [line for line in logged if "Shader Error" in line]
        assert not unbuilt, f"{len(unbuilt)} surfaces can't be drawn, the first: {unbuilt[0][:1500]}"
    except Exception as exc:  # report every failure the same way, with the evidence saved
        failure = f"{type(exc).__name__}: {exc}"
        # A test that ran out of time often did so because the page broke first: say how.
        if page_errors and "uncaught errors in the page" not in failure:
            failure += f"\nUncaught errors in the page before that: {page_errors[:5]}"
        if logged:
            failure += f"\nErrors the page logged: {[line[:300] for line in logged[-5:]]}"
        save_screenshot(page, out / f"failed-{name}.png")
    finally:
        context.tracing.stop(path=str(out / f"trace-{name}.zip") if failure else None)
        context.close()
    return failure, detail


# About how long each test takes on GitHub's machines, in seconds. One that isn't here counts as an average one.
SECONDS = {"scene": 180, "further": 95, "home": 85, "picture": 5, "handles": 320, "play": 95, "talk": 90, "spell": 190, "creature": 240, "helper": 170, "thing": 190, "field": 180, "keyboard": 65,
           "accessibility": 40, "chat": 175, "waits": 45, "houses": 120, "walls": 110, "created": 110, "parts": 100, "materials": 125, "plants": 60, "water": 85, "atmosphere": 115,
           "floors": 110, "first-steps": 115, "objects": 145, "exports": 115, "game": 125, "falling": 55, "local-ai": 120,
           "own-models": 160, "model-editor": 70,
           "model-further": 130, "surface-further": 130}


def parts_of(names: list[str], count: int) -> list[list[str]]:
    """The tests in parts that take about as long: the longest first, each to the part with the least to do."""
    parts: list[list[str]] = [[] for _ in range(count)]
    usual = sum(SECONDS.values()) / len(SECONDS)

    def length(name: str) -> float:
        return SECONDS.get(name, usual)

    for name in sorted(names, key=length, reverse=True):
        min(parts, key=lambda part: sum(map(length, part))).append(name)
    return [sorted(part, key=names.index) for part in parts]


def shard(text: str) -> tuple[int, int]:
    match = re.fullmatch(r"(\d+)/(\d+)", text)
    if not match or not 1 <= int(match[1]) <= int(match[2]) <= len(TESTS):
        raise argparse.ArgumentTypeError(f"use I/N, with N from 1 to {len(TESTS)}")
    return int(match[1]), int(match[2])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=Path(tempfile.gettempdir()) / "all-floors-ai-e2e",
                        help="Folder for the screenshots, and the trace of a test that fails.")
    parser.add_argument("--only", nargs="+", choices=list(TESTS), metavar="NAME",
                        help=f"Run only these tests: {', '.join(TESTS)}.")
    parser.add_argument("--shard", type=shard, metavar="I/N",
                        help="Run part I of N, so CI can split the tests over several machines.")
    parser.add_argument("--list", action="store_true", help="List the tests and exit.")
    args = parser.parse_args()
    if args.list:
        for name, (title, _) in TESTS.items():
            print(f"{name:<12} {title}")
        return 0
    out: Path = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)

    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        print("The studio is not built. Run `npm --prefix frontend run build` first.", file=sys.stderr)
        return 1

    names = list(args.only or TESTS)
    if args.shard:
        index, count = args.shard
        names = parts_of(names, count)[index - 1]
    log_path = out / "server.log"
    results: list[tuple[str, str | None, str, float]] = []
    broken: str | None = None
    try:
        with running_app(log_path) as base, sync_playwright() as playwright:
            # Software WebGL, so the test runs the same on a runner without a GPU.
            browser = playwright.chromium.launch(args=["--enable-unsafe-swiftshader"])
            for name in names:
                started = time.perf_counter()
                failure, detail = run_test(browser, base, out, name)
                results.append((TESTS[name][0], failure, detail, time.perf_counter() - started))
                print(f"[{'FAIL' if failure else 'pass'}] {TESTS[name][0]}: {failure or detail} "
                      f"({results[-1][3]:.1f} s)", flush=True)
            browser.close()
    except Exception as exc:  # the server or the browser itself, not one test
        broken = f"{type(exc).__name__}: {exc}"

    table = ["| Test | Result | Detail | Time |", "|---|---|---|---:|"]
    for title, failure, detail, seconds in results:
        # A failure's own line breaks and pipes would break the table.
        text = (failure or detail).replace("|", "\\|").replace("\n", "<br>")
        table.append(f"| {title} | {'**FAILED**' if failure else 'pass'} | {text} | {seconds:.1f} s |")
    if broken:
        table.append(f"| **The app or the browser stopped** | **FAILED** | {broken} | |")
    print(f"\nScreenshots and server log: {out}")
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write("### Browser end-to-end test\n\n" + "\n".join(table) + "\n\n")
    failed = [title for title, failure, _, _ in results if failure]
    if failed or broken:
        if os.environ.get("GITHUB_ACTIONS"):
            for title, failure, _, _ in results:
                if failure:
                    text = failure.replace("%", "%25").replace("\r", "").replace("\n", "%0A")
                    print(f"::error title=Browser test failed: {title}::{text}")
        print(f"\nFailed: {', '.join(failed) or broken}")
        print("\nLast server output:\n" + log_path.read_text(encoding="utf-8", errors="replace")[-3000:])
        return 1
    return 0


if __name__ == "__main__":
    # A Windows console uses cp1252; printing the report or the server log must not crash it.
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
