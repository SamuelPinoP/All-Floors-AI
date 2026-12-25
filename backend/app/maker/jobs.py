"""One object at a time, from asking to standing in the library."""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.config import Settings
from app.llm.client import LocalModelManager
from app.maker.recipe import OBJECT_STAGES, object_steps, picture_steps
from app.maker.runner import Runner, RunnerError
from app.maker.setup import MakerSetup
from app.services import own_models
from app.store import Store

log = logging.getLogger("prompt2world.maker")
VRAM_MB = 7_500
MAX_PICTURE = 20_000_000
KINDS = {b"\x89PNG": "png", b"\xff\xd8\xff": "jpg"}
SOURCE = "Made by AI on this PC (Pixal3D)"
LICENSE = "Yours to use, as far as the picture was"


def kind_of(picture: bytes) -> str | None:
    """How a picture's file is packed, or None when it is none the model reads."""
    if picture[:4] == b"RIFF" and picture[8:12] == b"WEBP":
        return "webp"
    return next((kind for start, kind in KINDS.items() if picture.startswith(start)), None)


@dataclass
class Job:
    project: str
    label: str
    height_m: float
    words: str = ""
    picture: bytes | None = None
    id: str = field(default_factory=lambda: "made_" + secrets.token_hex(6))
    state: str = "working"
    message: str = "Getting the graphics card ready"
    stage: int = 0
    began: float = field(default_factory=time.monotonic)
    ended: float | None = None
    asset: str | None = None

    @property
    def stages(self) -> int:
        return 1 + bool(self.words) + len(OBJECT_STAGES)

    def said(self) -> dict[str, Any]:
        return {"id": self.id, "project": self.project, "label": self.label, "words": self.words, "state": self.state,
                "message": self.message, "stage": self.stage, "stages": self.stages, "asset": self.asset,
                "seconds": round((self.ended or time.monotonic()) - self.began), "picture": self.picture is not None}


class ObjectMaker:
    def __init__(self, settings: Settings, store: Store, model: LocalModelManager,
                 runner: Callable[[], Runner] | None = None) -> None:
        self.settings, self.store, self.model = settings, store, model
        self.setups = {"objects": MakerSetup(settings), "words": MakerSetup(settings, words=True)}
        written = settings.log_path.with_name("object-maker.log")
        self.runner = runner() if runner else Runner(settings.maker_dir, written)
        self.job: Job | None = None
        self._task: asyncio.Task[None] | None = None

    def busy(self) -> bool:
        return self._task is not None and not self._task.done()

    def problem(self, gpu: dict[str, Any], windows: bool) -> str | None:
        """Why this PC can't make objects, or None when it can."""
        if not windows:
            return "This needs Windows 11."
        if gpu.get("measuring"):
            return "Looking at the graphics card…"
        memory = gpu.get("vram_total_mb")
        if not memory:
            return "This needs an NVIDIA graphics card with 8 GB of memory. This PC doesn't show one."
        if memory < VRAM_MB:
            return f"This needs a graphics card with 8 GB of memory. {gpu.get('name')} has {memory / 1024:.0f} GB."
        return None

    def start(self, job: Job) -> Job:
        if self.busy():
            raise ValueError("One object is being made already. Wait for it, or stop it.")
        needed = ["objects", *(["words"] if job.words else [])]
        if missing := [self.setups[part].what for part in needed if not self.setups[part].installed()]:
            raise ValueError(f"{missing[0]} isn't installed yet.")
        self.job = job
        self._task = asyncio.create_task(self._work(job))
        return job

    async def stop(self) -> None:
        """Ends what is being made and frees the graphics card."""
        if self._task is not None and not self._task.done():
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def _work(self, job: Job) -> None:
        def at(stage: int, message: str) -> None:
            job.stage, job.message = stage, message

        try:
            # A graphics card with 8 GB holds the studio's local AI or this, not both.
            await self.model.lend("The graphics card is busy making an object. Try again when it's finished.")
            await self.runner.start()
            if job.words:
                at(1, "Drawing a picture of it")
                job.picture = await self.runner.run(picture_steps(job.words, secrets.randbelow(2**32)), ".png")
            first = job.stages - len(OBJECT_STAGES)
            at(first, OBJECT_STAGES[0])
            picture = job.picture or b""
            name = await self.runner.give(f"{job.id}.{kind_of(picture) or 'png'}", picture)

            def passed(count: int) -> None:
                count = min(count, len(OBJECT_STAGES) - 1)
                at(first + count, OBJECT_STAGES[count])

            made = await self.runner.run(object_steps(name, secrets.randbelow(2**32)), ".glb", passed)
            at(job.stages - 1, "Putting it in your library")
            job.asset = await asyncio.to_thread(self._keep, job, made)
            end = "done", f"{job.label} is ready."
        except asyncio.CancelledError:
            end = "stopped", "Stopped. The graphics card is free again."
        except (RunnerError, ValueError, OSError) as exc:
            log.warning("Could not make %s: %s", job.id, exc)
            end = "failed", str(exc)
        except Exception:
            log.exception("Making %s failed", job.id)
            end = "failed", "Something went wrong. The details are in the object maker's log."
        finally:
            await self.runner.stop()
            self.model.lent_to = None
        # Only now is it over: whoever sees this may use the graphics card.
        job.ended = time.monotonic()
        job.state, job.message = end

    def _keep(self, job: Job, made: bytes) -> str:
        size, triangles = own_models.inspect(made)
        name = own_models.name_of(made)
        entry = own_models.model_entry(name, job.label, LICENSE, size, triangles, SOURCE, job.height_m)
        own_models.keep(self.settings.models_dir, made)
        if self.store.save_asset(job.project, entry) is None:
            raise ValueError("This world is gone, so the object has no library to go to.")
        return entry["id"]

    async def shutdown(self) -> None:
        await self.stop()
        await asyncio.gather(*(asyncio.to_thread(setup.pause, 5) for setup in self.setups.values()))
