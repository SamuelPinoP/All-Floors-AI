"""Take the pictures that show what the world and the studio look like.

It opens the real studio in headless Chromium, builds the six worlds of the
quality audit (portfolio/audit) with the deterministic planner (NOT AI), and
takes each one after generating and after pressing Play world, the clearing from
each of the views that it keeps, and the main screens. With --before, it compares every picture with the one of the same name
in that folder and says how much of it changed.

CI runs it on main, and on a pull request that gets the label `pictures`, and
shows the result there (.github/workflows/look.yml). The pictures are drawn on a processor, not
a graphics card, so they say what a scene looks like and nothing about speed.

Needs the same things as scripts/e2e_test.py.

Usage:
    python scripts/capture_look.py --out DIR [--before DIR] [--only NAME ...] [--shard I/N]
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path

import httpx
from e2e_test import HOLD_FRAMES, ROOT, running_app
from playwright.sync_api import Browser, Page, sync_playwright

sys.path.insert(0, str(ROOT / "backend"))

from app.clearing import VIEWS as CLEARING_VIEWS

WORLDS = {
    "coastal": "Create a 600m modern coastal city at sunset with 12 residential buildings, a river, roads, "
               "streetlights, palm trees and vehicles.",
    "alpine": "Generate a remote alpine valley at dawn with steep snow-capped peaks, a clear river, a dense "
              "pine forest and no roads or buildings.",
    "canyon": "Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon "
              "floor, sparse dry vegetation and no buildings or roads.",
    "island": "Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees "
              "and no buildings or roads.",
    "village": "Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf "
               "trees, a lake, benches and a road.",
    "neon": "Create an 800m cyberpunk city at night with a river, 12 futuristic buildings, magenta and cyan "
            "neon signs, 8 vehicles, 24 streetlights, vending machines and trees.",
}
WORLD_SIZE = {"width": 960, "height": 540}
SCREEN_SIZE = {"width": 1440, "height": 900}
PHONE_SIZE = {"width": 390, "height": 844}
JPEG_QUALITY = 72
SLOW_MS = 240_000  # one frame drawn by a processor can take seconds, a whole world minutes
# Shows only the 3D view, whatever the studio puts over it.
ONLY_THE_WORLD = """
body * { visibility: hidden !important; }
canvas { visibility: visible !important; }
.viewport, .viewport-host, .viewport-host canvas {
  position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important;
}
"""
# A pixel counts as changed past this difference (0 to 255).
PIXEL_CHANGE = 24


def noticeable(name: str) -> float:
    """The share of a picture that has to change before it asks for a look.

    Grass and water move in play mode, so two pictures of one commit differ by up
    to 7%. The rest holds still, within 0.2%, and the Play world button is 0.4% of a screen.
    """
    if name.endswith("-play"):
        return 0.1
    return 0.003 if name.startswith("screen-") else 0.01


COMPARE = """
async ([before, after, limit]) => {
  const pixels = async (b64) => {
    const img = new Image();
    img.src = "data:image/jpeg;base64," + b64;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width; canvas.height = img.height;
    const context = canvas.getContext("2d");
    context.drawImage(img, 0, 0);
    return context.getImageData(0, 0, img.width, img.height);
  };
  const [a, b] = [await pixels(before), await pixels(after)];
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const most = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (most > limit) changed++;
  }
  return changed / (a.data.length / 4);
}
"""


class Camera:
    """Opens the studio and takes pictures. Notes what the page did, for when one fails."""

    def __init__(self, browser: Browser, base: str, out: Path) -> None:
        self.browser = browser
        self.base = base
        self.out = out
        self.notes: list[str] = []
        self.started = 0.0

    def note(self, text: str) -> None:
        self.notes.append(f"{time.perf_counter() - self.started:.0f} s: {text}")

    @contextmanager
    def studio(self, size: dict[str, int], prompt: str | None, sample: str | None = None) -> Iterator[Page]:
        """A fresh page of the studio: on a new world when there is a prompt, on a ready made one, or at home."""
        self.notes, self.started = [], time.perf_counter()
        made = {"url": f"{self.base}/api/samples/{sample}"} if sample else {
            "url": f"{self.base}/api/projects", "json": {"name": "Look"}}
        project = httpx.post(**made, timeout=60).json()
        if prompt:
            httpx.post(f"{self.base}/api/projects/{project['id']}/blueprint", json={"prompt": prompt},
                       timeout=120).raise_for_status()
        context = self.browser.new_context(viewport=size, reduced_motion="reduce")
        try:
            # A processor would get the lowest quality; show what a common graphics card gets.
            context.add_init_script("localStorage.setItem('p2w-quality', 'medium')")
            context.add_init_script("try { localStorage.setItem('p2w-first-steps', '1'); } catch { /* a game in a frame of its own has no storage */ }")
            context.add_init_script(HOLD_FRAMES)
            page = context.new_page()
            page.set_default_timeout(SLOW_MS)
            page.on("pageerror", lambda error: self.note(f"page error: {error}"))
            page.on("console", lambda message: message.type == "error" and self.note(f"console: {message.text}"))
            page.goto(f"{self.base}/#/world/{project['id']}" if prompt or sample else self.base)
            self.until(page, "document.querySelector('main textarea') !== null", "the studio is there")
            if prompt or sample:
                self.until(page, "document.querySelector('.viewport[data-drawn=true]') !== null", "the world is drawn")
            page.wait_for_timeout(2000)
            yield page
        finally:
            context.close()

    def until(self, page: Page, condition: str, what: str) -> None:
        # Asked from here, not with wait_for: that waits for frames, which are slow here.
        deadline = time.perf_counter() + SLOW_MS / 1000
        while not page.evaluate(condition):
            if time.perf_counter() > deadline:
                raise TimeoutError(f"waited {SLOW_MS // 1000} s until {what}")
            time.sleep(0.5)
        self.note(what)

    def press(self, page: Page, name: str) -> None:
        # From the page, because the world pictures hide the studio's buttons.
        page.evaluate("""name => {
          const named = [...document.querySelectorAll("button")].filter((button) =>
            [button.textContent.trim(), button.getAttribute("aria-label")].includes(name));
          if (!named.length) throw new Error(`the studio has no button called ${name}`);
          named[0].click();
        }""", name)
        self.note(f"pressed {name}")

    def play(self, page: Page) -> None:
        self.press(page, "Play world")
        # "Exit play" is what the studio had before #155, for the pictures of a "before".
        self.until(page, "document.querySelector('.play') !== null || "
                   "[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Exit play')",
                   "play has started")
        page.wait_for_timeout(2000)

    def shot(self, page: Page, name: str) -> None:
        # Two frames, so the view has drawn whatever changed last.
        page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")
        page.evaluate("window.holdFrames(true)")
        page.screenshot(path=str(self.out / f"{name}.jpg"), type="jpeg", quality=JPEG_QUALITY, timeout=SLOW_MS)
        page.evaluate("window.holdFrames(false)")
        self.note(f"took {name}")


def world(camera: Camera, name: str) -> None:
    with camera.studio(WORLD_SIZE, WORLDS[name]) as page:
        page.add_style_tag(content=ONLY_THE_WORLD)
        page.wait_for_timeout(1000)
        camera.shot(page, f"{name}-edit")
        camera.play(page)
        camera.shot(page, f"{name}-play")


def shot_name(view: str) -> str:
    return "clearing-" + view.lower().replace(" ", "-")


def clearing(camera: Camera) -> None:
    """The same six pictures each time: the views are kept in the world itself, and its grass stands still."""
    with camera.studio(WORLD_SIZE, None, sample="clearing") as page:
        page.add_style_tag(content=ONLY_THE_WORLD)
        for view in CLEARING_VIEWS:
            camera.press(page, "Views you keep")
            camera.press(page, view)
            camera.press(page, "Views you keep")
            page.wait_for_timeout(4000)  # Plants grow in around a place that the camera just came to.
            camera.shot(page, shot_name(view))


def studio(camera: Camera) -> None:
    with camera.studio(SCREEN_SIZE, WORLDS["village"]) as page:
        camera.shot(page, "screen-studio")
        camera.press(page, "Objects")
        page.wait_for_timeout(1500)
        camera.shot(page, "screen-objects")
        page.evaluate("document.querySelector('.objects__row').click()")
        page.wait_for_timeout(1500)
        camera.shot(page, "screen-selected")
        page.evaluate("""[...document.querySelectorAll('.objects__row')].find((row) =>
            row.textContent.includes('Residence') || row.textContent.includes('House')).click()""")
        page.wait_for_timeout(1500)
        page.evaluate("document.querySelector('.selection button[aria-label=\"Look at it\"]').click()")
        page.wait_for_timeout(1500)
        camera.shot(page, "screen-building")
        page.evaluate("""document.querySelector('.objects__row').dispatchEvent(
            new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 620, clientY: 420 }))""")
        page.wait_for_timeout(300)
        camera.shot(page, "screen-menu")
        page.keyboard.press("Escape")
        camera.press(page, "Objects")
        camera.press(page, "Clear selected object")
        page.get_by_label("Change this world").fill("Add three streetlights.")
        page.keyboard.press("Enter")
        camera.until(page, "document.querySelector('.prompt__link') !== null", "the answer is there")
        page.wait_for_timeout(1500)
        camera.shot(page, "screen-answer")
        camera.press(page, "Add")
        # A processor draws each of these pictures in seconds. Some of them are enough to look at.
        camera.until(page, "document.querySelectorAll('.library__image').length >= 3", "the Add panel has pictures")
        page.wait_for_timeout(40_000)
        camera.shot(page, "screen-add")
        camera.press(page, "Add")
        page.keyboard.press("Control+Comma")
        page.wait_for_timeout(300)
        camera.shot(page, "screen-settings")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+k")
        page.get_by_role("combobox", name="Find anything").fill("su")
        page.wait_for_timeout(300)
        camera.shot(page, "screen-finder")


def play(camera: Camera) -> None:
    with camera.studio(SCREEN_SIZE, WORLDS["village"]) as page:
        camera.play(page)
        camera.shot(page, "screen-play")


def new_world(camera: Camera) -> None:
    with camera.studio(SCREEN_SIZE, None) as page:
        camera.shot(page, "screen-new-world")


def phone(camera: Camera) -> None:
    with camera.studio(PHONE_SIZE, WORLDS["village"]) as page:
        camera.shot(page, "screen-phone")


SHOTS: dict[str, tuple[tuple[str, ...], Callable[[Camera], None]]] = {
    **{name: ((f"{name}-edit", f"{name}-play"), lambda camera, name=name: world(camera, name)) for name in WORLDS},
    "clearing": (tuple(shot_name(view) for view in CLEARING_VIEWS), clearing),
    "studio": (("screen-studio", "screen-objects", "screen-selected", "screen-building", "screen-menu",
                "screen-answer", "screen-add", "screen-settings", "screen-finder"), studio),
    "play": (("screen-play",), play),
    "new-world": (("screen-new-world",), new_world),
    "phone": (("screen-phone",), phone),
}
# In this order each of three parts takes about 16 minutes: the studio's own screens take as long as four worlds.
SHOTS = {name: SHOTS[name] for name in (
    "canyon", "alpine", "studio", "neon", "village", "phone", "coastal", "play", "new-world", "island", "clearing")}


def compare(page: Page, before: Path, after: Path) -> float:
    encoded = [base64.b64encode(path.read_bytes()).decode("ascii") for path in (before, after)]
    return float(page.evaluate(COMPARE, [*encoded, PIXEL_CHANGE]))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, required=True, help="Folder for the pictures and look-I.json.")
    parser.add_argument("--before", type=Path, help="Folder with the pictures to compare with.")
    parser.add_argument("--only", nargs="+", choices=list(SHOTS), metavar="NAME",
                        help=f"Take only these: {', '.join(SHOTS)}.")
    parser.add_argument("--shard", metavar="I/N", default="1/1", help="Take part I of N of them.")
    args = parser.parse_args()
    part, parts = (int(number) for number in args.shard.split("/"))
    out: Path = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        print("The studio is not built. Run `npm --prefix frontend run build` first.", file=sys.stderr)
        return 1

    pictures: dict[str, dict] = {}
    with running_app(out / "server.log") as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(args=["--enable-unsafe-swiftshader"])
        camera = Camera(browser, base, out)
        for shot in list(args.only or SHOTS)[part - 1::parts]:
            names, take = SHOTS[shot]
            started = time.perf_counter()
            problem = None
            try:
                take(camera)
            except Exception as exc:  # one missing picture must not hide the others
                problem = f"{type(exc).__name__}: {str(exc).splitlines()[0]}"
                print("\n".join(["What happened:", *camera.notes[-20:]]), flush=True)
            for name in names:
                taken = (out / f"{name}.jpg").is_file()
                pictures[name] = {"taken": taken} if taken else {"taken": False, "problem": problem}
            print(f"[{'FAIL' if problem else 'ok'}] {shot}: {problem or ', '.join(names)} "
                  f"({time.perf_counter() - started:.1f} s)", flush=True)
        if args.before and args.before.is_dir():
            page = browser.new_page()
            for name, entry in pictures.items():
                before = args.before / f"{name}.jpg"
                if entry["taken"] and before.is_file():
                    entry["share"] = round(compare(page, before, out / f"{name}.jpg"), 4)
                    entry["changed"] = entry["share"] >= noticeable(name)
                    print(f"{name}: {entry['share']:.1%} of the picture changed", flush=True)
        browser.close()

    (out / f"look-{part}.json").write_text(json.dumps({"pictures": pictures}, indent=1), encoding="utf-8")
    missing = [name for name, entry in pictures.items() if not entry["taken"]]
    if missing:
        print(f"Not taken: {', '.join(missing)}")
        return 1
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
