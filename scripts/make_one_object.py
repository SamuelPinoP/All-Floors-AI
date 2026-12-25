"""Make one object with the real models, start to finish, on a PC without a graphics card. Windows only.

    python scripts/make_one_object.py <folder> --picture cup.png
    python scripts/make_one_object.py <folder> --words "a stone dragon statue"

Uses the studio's own download, runner and steps, so it proves the whole way from a picture to a model file. A
processor takes hours for what a graphics card does in minutes, so `--quick` works at half the detail with half
the passes. Its result shows that everything fits together, not how good an object from the studio looks.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.maker.recipe import Graph, object_steps, picture_steps
from app.maker.runner import Runner, RunnerError
from app.maker.setup import OBJECT, WORDS, install
from app.services.own_models import inspect


def quick(graph: Graph) -> Graph:
    """Half the passes, and the coarse form as the last one."""
    steps = {name: {**item, "inputs": dict(item["inputs"])} for name, item in graph.items()}
    for name in ("fine", "fine_form"):
        del steps[name]
    steps["dense"]["inputs"]["samples"] = ["coarse_form", 0]
    steps["surface"]["inputs"].update(positive=["coarse", 0], negative=["coarse", 1], shape_latent=["coarse_form", 0])
    for name in ("filled", "coarse_form", "painted"):
        steps[name]["inputs"]["steps"] //= 2
    return steps


async def make(folder: Path, picture: Path | None, words: str, fast: bool, out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    log = out / "runner.log"
    # Each file is read again when it is needed, so that a machine with 16 GB can hold them one after the other.
    runner = Runner(folder, log, "--cpu", "--cache-none")
    runner.run_timeout_s = 5.6 * 3600
    began = time.monotonic()

    def say(what: str) -> None:
        print(f"{(time.monotonic() - began) / 60:6.1f} min  {what}", flush=True)

    async def follow() -> None:
        """What the runner writes, for whoever reads this machine's log later."""
        place = 0
        while True:
            await asyncio.sleep(60)
            with log.open("rb") as written:
                written.seek(place)
                text = written.read().decode("utf-8", "replace")
                place = written.tell()
            lines = [line.strip() for line in text.replace("\r", "\n").split("\n") if line.strip()]
            for line in lines[-3:]:
                say(f"    {line[:200]}")

    follower = None
    try:
        await runner.start()
        say("The program runs")
        follower = asyncio.create_task(follow())
        if words:
            drawn = await runner.run(picture_steps(words, 7), ".png")
            picture = out / "picture.png"
            picture.write_bytes(drawn)
            say(f"Drew a picture: {len(drawn):,} bytes")
        name = await runner.give("thing.png", picture.read_bytes())
        steps = object_steps(name, 7)
        made = await runner.run(quick(steps) if fast else steps, ".glb", lambda count: None)
        (out / "object.glb").write_bytes(made)
        size, triangles = inspect(made)
        say(f"Made an object: {triangles:,} triangles, {len(made) / 1e6:.1f} MB, size {size}")
        (out / "object.json").write_text(json.dumps({
            "words": words, "quick": fast, "triangles": triangles, "size": size,
            "minutes": round((time.monotonic() - began) / 60)}))
        return 0
    except RunnerError as exc:
        say(f"It did not work: {exc}")
        return 1
    finally:
        if follower:
            follower.cancel()
        await runner.stop()
        print(log.read_text("utf-8", "replace")[-6000:] if log.is_file() else "no log")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, help="where the program and the models go, 15 to 27 GB")
    parser.add_argument("--picture", type=Path)
    parser.add_argument("--words", default="")
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--out", type=Path, default=Path("made"))
    asked = parser.parse_args()
    if bool(asked.picture) == bool(asked.words):
        parser.error("Give a picture or some words.")
    last = ""

    def report(state: dict) -> None:
        nonlocal last
        now = f"{state['message']} {state['step']}, {state['done'] / 1e9:.0f} GB"
        if now != last:
            last = now
            print(now, flush=True)

    files = (WORDS if asked.words else ()) + OBJECT
    install(asked.folder, asked.folder.with_name("setup"), files, report, lambda: False)
    return asyncio.run(make(asked.folder, asked.picture, asked.words, asked.quick, asked.out))


if __name__ == "__main__":
    raise SystemExit(main())
