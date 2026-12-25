"""Check the object maker against the real program that runs its models. Windows only.

    python scripts/check_object_maker.py

Downloads the program (2 GB) but no model. It proves that the download is the one we expect, that Windows
unpacks it, that it starts and answers, and that it knows every step the studio asks for. Empty files stand in
for the models, so nothing is made. Making an object needs a graphics card with 8 GB.
"""

from __future__ import annotations

import asyncio
import hashlib
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import httpx
from app.maker.recipe import Graph, object_steps, picture_steps
from app.maker.runner import Runner
from app.maker.setup import OBJECT, RUNNER, WORDS, python_of, unpack, weights_of
from app.model_transfer import stage

PIXEL = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8"
                      "cfc000000301010018dd8db00000000049454e44ae426082")


def problems(graph: Graph, known: dict) -> list[str]:
    """Steps and inputs that the program doesn't know, or that it needs and doesn't get."""
    found = []
    for name, step in graph.items():
        kind = known.get(step["class_type"])
        if kind is None:
            found.append(f"{name}: there is no {step['class_type']}")
            continue
        needed, may = kind["input"].get("required") or {}, kind["input"].get("optional") or {}
        found += [f"{name}: {step['class_type']} has no input {key}" for key in step["inputs"]
                  if key.split(".")[0] not in {**needed, **may}]
        found += [f"{name}: {step['class_type']} needs {key}" for key in needed if key not in step["inputs"]]
    return found


async def check(folder: Path) -> list[str]:
    runner = Runner(folder, folder.with_name("runner.log"), "--cpu")
    found: list[str] = []
    try:
        await runner.start()
        async with httpx.AsyncClient(timeout=120, trust_env=False) as client:
            stats = (await client.get(f"{runner.url}/system_stats")).json()["system"]
            print(f"The program runs: ComfyUI {stats.get('comfyui_version')}, Python {stats.get('python_version')}")
            known = (await client.get(f"{runner.url}/object_info")).json()
            picture = await runner.give("check.png", PIXEL)
            for title, graph in (("words", picture_steps("a lamp", 1)), ("picture", object_steps(picture, 1))):
                mine = problems(graph, known)
                answer = await client.post(f"{runner.url}/prompt", json={"prompt": graph})
                if answer.status_code != 200:
                    mine.append(f"refused: {answer.text[:3000]}")
                print(f"Steps from {title}: {len(graph)}, {'accepted' if not mine else 'NOT accepted'}")
                found += [f"{title}: {line}" for line in mine]
                await client.post(f"{runner.url}/interrupt")
    finally:
        await runner.stop()
    return found


def main() -> int:
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        folder = Path(temporary)
        archive = folder / RUNNER.name
        stage(RUNNER.url, archive, lambda _: None)
        with archive.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        print(f"{RUNNER.name}: {archive.stat().st_size / 1e9:.2f} GB, sha256 {digest}")
        (folder / "unpacked").mkdir()
        unpack(archive, folder / "unpacked")
        [program] = (folder / "unpacked").glob("*/python_embeded/python.exe")
        maker = program.parent.parent
        size = sum(file.stat().st_size for file in maker.rglob("*") if file.is_file())
        print(f"Unpacked to {size / 1e9:.1f} GB")
        assert python_of(maker) == program
        for path in weights_of(maker, OBJECT + WORDS):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"")
        found = asyncio.run(check(maker))
        if found:
            print("\n".join(found))
            print((folder / "unpacked" / "runner.log").read_text("utf-8", "replace")[-4000:])
        if digest != RUNNER.digest:
            found.append(f"The checksum in setup.py is {RUNNER.digest or 'missing'}.")
            print(found[-1])
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main())
