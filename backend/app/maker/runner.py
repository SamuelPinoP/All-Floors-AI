"""The program that runs the models: started for one object, watched, and stopped, so the graphics card is free again.

It listens on this PC only, may not reach the internet, and loads nothing but its own parts.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import socket
import subprocess
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from app.llm.client import local_client
from app.llm.job import end_with_this_process
from app.maker.recipe import Graph
from app.maker.setup import python_of

log = logging.getLogger("prompt2world.maker")
# One line of its progress bars that is full.
FULL = re.compile(r"100%\|")
OUT_OF_MEMORY = ("out of memory", "OutOfMemory", "not enough memory")


class RunnerError(RuntimeError):
    """The object could not be made. The message says why, in words for the person who asked for it."""


def free_port() -> int:
    """A port that nothing uses, so another copy of the program on this PC is never mistaken for ours."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def command(folder: Path, port: int, *more: str) -> list[str]:
    return [str(python_of(folder)), "-s", str(folder / "ComfyUI" / "main.py"), "--windows-standalone-build",
            "--listen", "127.0.0.1", "--port", str(port), "--disable-auto-launch", "--offline",
            "--disable-all-custom-nodes", "--disable-metadata", "--database-url", "sqlite:///:memory:", *more]


def reason(answer: dict[str, Any]) -> str:
    """Why the runner refused or stopped, from what it says."""
    for kind, details in (answer.get("status") or {}).get("messages") or []:
        if kind == "execution_error":
            said = str(details.get("exception_message") or "")
            if any(sign in said for sign in OUT_OF_MEMORY):
                return ("The graphics card ran out of memory. Close other programs that use it, such as games and "
                        "browsers with many tabs, then try again.")
            return f"The model stopped at {details.get('node_type') or 'a step'}: {said.strip()[:200]}"
    problems = [str(error.get("details") or error.get("message") or "")
                for node in (answer.get("node_errors") or {}).values() for error in node.get("errors") or []]
    main = answer.get("error")
    said = "; ".join(problems[:2]) or (main.get("message") if isinstance(main, dict) else str(main or ""))
    return f"The object maker didn't understand its steps: {said[:200] or 'it gave no reason'}"


def files_in(outputs: Any, suffix: str) -> list[dict[str, str]]:
    """Every file with this ending that a finished run names, wherever it names it."""
    if isinstance(outputs, dict):
        if str(outputs.get("filename", "")).lower().endswith(suffix):
            return [outputs]
        return [file for value in outputs.values() for file in files_in(value, suffix)]
    return [file for value in outputs for file in files_in(value, suffix)] if isinstance(outputs, list) else []


class Runner:
    start_timeout_s = 240.0
    run_timeout_s = 3600.0
    pause_s = 1.0

    def __init__(self, folder: Path, log_path: Path, *more: str) -> None:
        self.folder, self.log_path, self.more = folder, log_path, more
        self.url = ""
        self._proc: subprocess.Popen[bytes] | None = None
        self._log = None
        self._from = 0

    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    async def start(self) -> None:
        await self.stop()
        port = free_port()
        self.url = f"http://127.0.0.1:{port}"
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        # Both take milliseconds. On another thread, a cancelled start could leave a process that nobody stops.
        self._log = open(self.log_path, "wb")  # noqa: ASYNC230, SIM115 - closed in stop()
        try:
            self._proc = subprocess.Popen(  # noqa: S603, ASYNC220 - fixed local program; see above
                command(self.folder, port, *self.more), cwd=str(self.folder), stdin=subprocess.DEVNULL,
                stdout=self._log, stderr=subprocess.STDOUT,
                env={**os.environ, "HF_HUB_OFFLINE": "1", "PYTHONUTF8": "1"},
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        except OSError as exc:
            await self.stop()
            raise RunnerError(f"The object maker could not start: {exc}") from exc
        end_with_this_process(self._proc)
        deadline = time.monotonic() + self.start_timeout_s
        while time.monotonic() < deadline:
            if not self.running:
                said = await asyncio.to_thread(self._tail)
                await self.stop()
                raise RunnerError(f"The object maker closed while it started. It said: {said[-300:] or 'nothing'}")
            if await self._answers():
                return
            await asyncio.sleep(self.pause_s)
        await self.stop()
        raise RunnerError("The object maker took too long to start. Restart the PC, then try again.")

    async def stop(self) -> None:
        """Ends the program, which frees the graphics card."""
        proc, self._proc = self._proc, None
        if proc is not None and proc.poll() is None:
            proc.terminate()
            try:
                await asyncio.to_thread(proc.wait, 10)
            except subprocess.TimeoutExpired:
                proc.kill()
        if self._log is not None:
            self._log.close()
            self._log = None

    async def _answers(self) -> bool:
        try:
            async with local_client(httpx.Timeout(2.0, connect=0.5)) as client:
                return (await client.get(f"{self.url}/system_stats")).status_code == 200
        except httpx.HTTPError:
            return False

    def _tail(self) -> str:
        try:
            return self.log_path.read_bytes()[-2000:].decode("utf-8", "replace").strip()
        except OSError:
            return ""

    def _passes(self) -> int:
        """How many progress bars it has filled since this run began."""
        try:
            with self.log_path.open("rb") as written:
                written.seek(self._from)
                return len(FULL.findall(written.read().decode("utf-8", "replace")))
        except OSError:
            return 0

    async def give(self, name: str, content: bytes) -> str:
        """Hands over a picture. Says what the runner calls it."""
        async with local_client(60.0) as client:
            answer = await client.post(f"{self.url}/upload/image", files={"image": (name, content)},
                                       data={"overwrite": "true"})
        if answer.status_code != 200:
            raise RunnerError("The object maker could not read this picture. Try a PNG or a JPEG.")
        saved = answer.json()
        return f"{saved['subfolder']}/{saved['name']}" if saved.get("subfolder") else str(saved["name"])

    async def _ask(self, client: httpx.AsyncClient, path: str) -> httpx.Response:
        """Asks again when no answer comes: while a model works, the whole PC can be too busy for a minute."""
        for _ in range(4):
            try:
                return await client.get(self.url + path)
            except httpx.TimeoutException:
                if not self.running:
                    break
        return await client.get(self.url + path)

    async def run(self, graph: Graph, suffix: str, passed: Callable[[int], None] = lambda _: None) -> bytes:
        """Carries out some steps and returns the file they end in. `passed` hears how many passes are done."""
        self._from = await asyncio.to_thread(lambda: self.log_path.stat().st_size if self.log_path.is_file() else 0)
        try:
            async with local_client(60.0) as client:
                asked = await client.post(f"{self.url}/prompt", json={"prompt": graph})
                answer = asked.json()
                if asked.status_code != 200 or not answer.get("prompt_id"):
                    raise RunnerError(reason(answer))
                run, deadline = answer["prompt_id"], time.monotonic() + self.run_timeout_s
                while True:
                    done = (await self._ask(client, f"/history/{run}")).json().get(run)
                    if done and (done.get("status") or {}).get("completed", True):
                        break
                    if done and (done["status"]).get("status_str") == "error":
                        raise RunnerError(reason(done))
                    if time.monotonic() > deadline:
                        raise RunnerError("This took more than an hour, so it was stopped. Try a simpler picture.")
                    passed(await asyncio.to_thread(self._passes))
                    await asyncio.sleep(self.pause_s)
                files = files_in(done.get("outputs") or {}, suffix)
                if not files:
                    raise RunnerError("The model finished without an object. Try another picture.")
                made = await client.get(f"{self.url}/view", params={
                    "filename": files[-1]["filename"], "subfolder": files[-1].get("subfolder", ""),
                    "type": files[-1].get("type", "output")})
                if made.status_code != 200:
                    raise RunnerError("The object maker lost what it made. Try again.")
                return made.content
        except (httpx.HTTPError, ValueError) as exc:
            # A connection breaks a moment before the program that held it is gone.
            await asyncio.sleep(0.5)
            if not self.running:
                raise RunnerError("The object maker closed while it worked. The PC may have run out of memory. "
                                  "Close other programs, then try again.") from exc
            raise RunnerError(f"The object maker stopped answering: {exc}") from exc
