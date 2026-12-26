"""Managed llama.cpp runtime.

All Floors AI starts and stops its own llama-server process, so the 5 GB of
weights only occupy VRAM while planning. External llama.cpp / LM Studio servers
on the same port are detected and reused, never killed.
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

import httpx

from app.config import Settings
from app.llm.job import end_with_this_process

ProgressCallback = Callable[[str], Awaitable[None]]


# How long a readiness probe waits for llama-server to accept a connection.
PROBE_CONNECT_TIMEOUT_S = 0.1


def local_client(timeout: httpx.Timeout | float) -> httpx.AsyncClient:
    """An HTTP client for llama-server, which speaks plain HTTP on 127.0.0.1.

    TLS is never used, so the client skips loading the CA bundle, which took about
    200 ms per client on Windows and made every status probe slow (#12). It also
    ignores proxy environment variables, so a system-wide HTTP_PROXY can't route
    prompts off this PC.
    """
    return httpx.AsyncClient(timeout=timeout, verify=False, trust_env=False)


class ModelError(RuntimeError):
    """A local model runtime could not complete the request."""


class ModelOutOfRoom(ModelError):
    """A request, or the answer to it, is longer than what the model can hold at once."""


class ModelUnavailable(ModelError):
    """No usable local model is installed or running."""


@dataclass
class ModelStatus:
    state: str
    message: str
    provider: str = "llama.cpp"
    model: str | None = None
    model_path: str | None = None
    model_size_gb: float | None = None
    context: int = 8192
    load_ms: int | None = None
    url: str = ""
    local: bool = True
    managed: bool = False
    configured: bool = False
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "state": self.state,
            "message": self.message,
            "provider": self.provider,
            "model": self.model,
            "model_path": self.model_path,
            "model_size_gb": self.model_size_gb,
            "context": self.context,
            "load_ms": self.load_ms,
            "url": self.url,
            "local": self.local,
            "managed": self.managed,
            "configured": self.configured,
            **self.extra,
        }


class LocalModelManager:
    # How long a freshly started llama-server may take to answer before the load is abandoned.
    load_timeout_s = 180.0

    def __init__(self, settings: Settings):
        self.settings = settings
        self._proc: subprocess.Popen[bytes] | None = None
        self._log = None
        self._model_id: str | None = None
        self._load_ms: int | None = None
        self._message = "Not started"
        self._state = "stopped"
        self._start_lock = asyncio.Lock()
        self._infer_lock = asyncio.Lock()
        self._external = False
        # Why the model may not load now, while something else needs the graphics card.
        self.lent_to: str | None = None
        # Whether the server this manager started can look at pictures.
        self._sees = False

    # ---------------------------------------------------------------- status
    def _base_status(self) -> ModelStatus:
        size_gb = None
        if self.settings.model_path.is_file():
            size_gb = round(self.settings.model_path.stat().st_size / 1e9, 2)
        return ModelStatus(
            state=self._state,
            message=self._message,
            model=self._model_id or (self.settings.model_path.name if self.settings.model_configured else None),
            model_path=str(self.settings.model_path) if self.settings.model_path.is_file() else None,
            model_size_gb=size_gb,
            context=self.settings.llama_ctx,
            load_ms=self._load_ms,
            url=self.settings.llama_url,
            managed=self._proc is not None,
            configured=self.settings.model_configured,
            extra={
                "vision_projector": str(self.settings.mmproj_path) if self.settings.mmproj_path.is_file() else None,
                "vision_enabled": self._sees and self._owns_running_process(),
                "license": "Apache-2.0 (weights) · MIT (llama.cpp)",
                "setup_script": "scripts/setup-local-model.sh",
                "vram_hint_gb": round((size_gb or 0) + 1.2, 1),
            },
        )

    async def _http_ready(self, timeout: float = 2.0) -> tuple[bool, str | None]:
        # A local server accepts a connection in milliseconds. On Windows, connecting to a
        # closed port retries for about 2 s, so a short connect timeout tells "not running"
        # quickly; the read keeps the longer timeout.
        try:
            async with local_client(httpx.Timeout(timeout, connect=PROBE_CONNECT_TIMEOUT_S)) as client:
                response = await client.get(f"{self.settings.llama_url}/v1/models")
                if response.status_code != 200:
                    return False, None
                data = response.json()
                models = data.get("data") or []
                model_id = models[0].get("id") if models else None
                return True, model_id
        except (httpx.HTTPError, ValueError, KeyError):
            return False, None

    async def probe(self) -> ModelStatus:
        if self._state == "loading":
            return self._base_status()
        ready, model_id = await self._http_ready()
        if ready:
            self._state = "ready"
            self._model_id = model_id or self._model_id
            self._message = "Local model server is ready."
            return self._base_status()
        if not self.settings.model_configured:
            self._state = "not_configured"
            self._message = (
                "No local model found. Run scripts/setup-local-model.sh, "
                "or use the deterministic planner."
            )
        elif self._state not in ("error",):
            self._state = "stopped"
            self._message = "Local model installed but not loaded."
        return self._base_status()

    # ---------------------------------------------------------------- runtime
    def _tail_log(self, lines: int = 12) -> str:
        path = self.settings.log_path
        if not path.is_file():
            return ""
        try:
            content = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            return ""
        return "\n".join(content[-lines:])

    def _owns_running_process(self) -> bool:
        """True while the llama-server this manager started is still running."""
        return self._proc is not None and self._proc.poll() is None

    async def _discard_process(self) -> None:
        """Stop the llama-server this manager started, if it still runs, and close its log."""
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

    async def _can_see(self) -> bool:
        """Whether the server that answers takes pictures, as it says itself."""
        try:
            async with local_client(httpx.Timeout(2.0, connect=PROBE_CONNECT_TIMEOUT_S)) as client:
                response = await client.get(f"{self.settings.llama_url}/props")
                return response.status_code == 200 and bool((response.json().get("modalities") or {}).get("vision"))
        except (httpx.HTTPError, ValueError, AttributeError):
            return False

    async def ensure_sight(self, progress: ProgressCallback | None = None) -> ModelStatus:
        """A ready server that can look at pictures. Ours loads again with its picture part when it has to."""
        if (await self._http_ready())[0]:
            if await self._can_see():
                return await self.probe()
            if not self._owns_running_process():
                raise ModelUnavailable("The model server that runs outside All Floors AI can't look at pictures.")
        if not self.settings.mmproj_path.is_file():
            raise ModelUnavailable("The local AI's picture part isn't installed.")
        if self._owns_running_process():
            await self._discard_process()
        return await self.start(progress, sees=True)

    async def start(self, progress: ProgressCallback | None = None, *, sees: bool = False) -> ModelStatus:
        if self.lent_to:
            raise ModelUnavailable(self.lent_to)
        async with self._start_lock:
            ready, model_id = await self._http_ready()
            if ready:
                self._state = "ready"
                self._model_id = model_id or self._model_id
                if self._owns_running_process():
                    # The app's own server finished loading, for example because Load model
                    # was pressed while a generation was loading it. It stays ours to stop.
                    self._external = False
                    return self._base_status()
                self._external = True
                self._message = "Using the llama.cpp server already running on this machine."
                return self._base_status()

            if not self.settings.model_configured:
                self._state = "not_configured"
                self._message = (
                    "Model files are missing. Run scripts/setup-local-model.sh and restart the app."
                )
                raise ModelUnavailable(self._message)
            if not self.settings.auto_start_model:
                raise ModelUnavailable("Automatic model loading is disabled in settings.")

            # Never run two servers: drop one of ours that is still running but not answering.
            await self._discard_process()
            self._external = False
            self._state = "loading"
            started = time.perf_counter()
            self._message = "Loading Qwen3-VL 8B into VRAM…"
            if progress:
                await progress(f"Loading {self.settings.model_path.name} into VRAM (one-time, about 15–40 s)…")

            self.settings.log_path.parent.mkdir(parents=True, exist_ok=True)
            # Opening the log and starting the process stay on the event loop on purpose: both take
            # milliseconds, and a cancelled `to_thread` could finish starting llama-server after this
            # coroutine is gone, leaving a process nobody tracks holding ~6.5 GB of VRAM (#3).
            self._log = open(self.settings.log_path, "a", encoding="utf-8", errors="replace")  # noqa: ASYNC230
            self._log.write(f"\n--- All Floors AI starting llama-server {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n")
            self._log.flush()

            command = [
                str(self.settings.llama_server),
                "-m",
                str(self.settings.model_path),
                "-c",
                str(self.settings.llama_ctx),
                "-ngl",
                "99",
                "--parallel",
                "1",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.settings.llama_port),
                "--jinja",
            ]
            if sees:
                # The picture part stays in the PC's memory: next to the model it wouldn't fit in 8 GB of VRAM.
                command += ["--mmproj", str(self.settings.mmproj_path), "--no-mmproj-offload"]
            self._sees = sees
            creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
            try:
                self._proc = subprocess.Popen(  # noqa: S603, ASYNC220 - fixed local binary; see above
                    command,
                    cwd=str(self.settings.llama_server.parent),
                    stdout=self._log,
                    stderr=subprocess.STDOUT,
                    creationflags=creationflags,
                )
            except OSError as exc:
                await self._discard_process()
                self._state = "error"
                self._message = f"Could not start llama-server: {exc}"
                raise ModelUnavailable(self._message) from exc
            # If the app's process ends without running any Python (its window is closed,
            # it is ended in Task Manager), Windows still ends the server and frees VRAM.
            end_with_this_process(self._proc)

            # Every way out of this wait either returns a ready server or stops the
            # process and closes its log, so a failed load never holds VRAM.
            try:
                deadline = time.monotonic() + self.load_timeout_s
                while time.monotonic() < deadline:
                    await asyncio.sleep(0.75)
                    if self._proc.poll() is not None:
                        tail = self._tail_log()
                        await self._discard_process()
                        self._state = "error"
                        self._message = (
                            "llama-server exited while loading. See .runtime/logs/llama-server.log."
                            + (f" Last output: {tail[-300:]}" if tail else "")
                        )
                        raise ModelUnavailable(self._message)
                    ready, model_id = await self._http_ready(timeout=1.0)
                    if ready:
                        self._model_id = model_id
                        self._load_ms = int((time.perf_counter() - started) * 1000)
                        self._state = "ready"
                        self._message = (
                            f"Loaded in {self._load_ms / 1000:.1f} s with {self.settings.llama_ctx} token context."
                        )
                        if progress:
                            await progress(f"Model ready in {self._load_ms / 1000:.1f} s.")
                        return self._base_status()
            except asyncio.CancelledError:
                # The request that triggered the load went away (for example, the browser
                # closed the progress stream). Free the VRAM; the next request loads again.
                await self._discard_process()
                self._state = "stopped"
                self._message = "Model loading was cancelled. VRAM is free."
                raise

            await self._discard_process()
            self._state = "error"
            self._message = (
                f"llama-server did not become ready within {self.load_timeout_s:.0f} s. Check the runtime log."
            )
            raise ModelUnavailable(self._message)

    async def ensure_ready(self, progress: ProgressCallback | None = None) -> ModelStatus:
        status = await self.probe()
        if status.state == "ready":
            return status
        return await self.start(progress)

    async def stop(self) -> ModelStatus:
        if self._external and not self._owns_running_process():
            self._message = (
                "This llama.cpp server was started outside All Floors AI. "
                "Stop it from its own terminal to free VRAM."
            )
            return self._base_status()
        await self._discard_process()
        self._external = False
        self._state = "stopped"
        self._model_id = None
        self._load_ms = None
        self._message = "Model unloaded. VRAM is free."
        return self._base_status()

    async def lend(self, why: str) -> None:
        """Frees the graphics card for something else, once the answer that is being written is done.

        Until `lent_to` is None again, nothing loads the model, and whoever asks hears `why`.
        """
        self.lent_to = why
        async with self._start_lock, self._infer_lock:
            await self.stop()

    async def shutdown(self) -> None:
        await self.stop()

    # ---------------------------------------------------------------- inference
    async def complete(
        self,
        messages: list[dict[str, Any]],
        *,
        seed: int = 0,
        max_tokens: int = 1800,
        temperature: float = 0.2,
        response_schema: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        ready, model_id = await self._http_ready()
        if not ready:
            raise ModelUnavailable("The local model server is not ready.")
        self._model_id = model_id or self._model_id

        payload: dict[str, Any] = {
            "model": model_id or "local-model",
            "messages": messages,
            "temperature": temperature,
            "top_p": 0.9,
            "max_tokens": max_tokens,
            "seed": seed,
            "stream": False,
            "response_format": (
                {"type": "json_object", "schema": response_schema}
                if response_schema is not None
                else {"type": "json_object"}
            ),
            "cache_prompt": True,
        }
        timeout = httpx.Timeout(self.settings.llm_timeout_s, connect=5.0)
        started = time.perf_counter()
        try:
            async with self._infer_lock:
                async with local_client(timeout) as client:
                    response = await client.post(
                        f"{self.settings.llama_url}/v1/chat/completions", json=payload
                    )
                    if response.status_code == 400 and "exceed" in response.text and "context" in response.text:
                        raise ModelOutOfRoom("The request is longer than the local model's memory.")
                    if response.status_code == 400:
                        if response_schema is not None:
                            # Never retry an edit request without its schema constraint.
                            raise ModelError(
                                "The local model rejected the schema-constrained edit request: "
                                f"{response.text[:300]}"
                            )
                        # Older builds may not accept response_format; the prompt still enforces JSON.
                        payload.pop("response_format", None)
                        response = await client.post(
                            f"{self.settings.llama_url}/v1/chat/completions", json=payload
                        )
                    if response.status_code != 200:
                        raise ModelError(
                            f"Local model request failed with HTTP {response.status_code}: "
                            f"{response.text[:300]}"
                        )
                    data = response.json()
        except httpx.HTTPError as exc:
            raise ModelError(
                f"Could not reach the local model server at {self.settings.llama_url}: {exc}"
            ) from exc

        duration_ms = int((time.perf_counter() - started) * 1000)
        try:
            choice = data["choices"][0]
            content = choice["message"]["content"]
            finish_reason = choice.get("finish_reason")
        except (KeyError, IndexError, TypeError) as exc:
            raise ModelError("The local model returned an unexpected response shape.") from exc
        if not isinstance(content, str) or not content.strip():
            raise ModelError("The local model returned an empty response.")
        usage = data.get("usage") or {}
        completion_tokens = usage.get("completion_tokens")
        return {
            "text": content,
            "model": data.get("model") or model_id,
            "finish_reason": finish_reason,
            "prompt_tokens": usage.get("prompt_tokens"),
            "completion_tokens": completion_tokens,
            "duration_ms": duration_ms,
            "tokens_per_second": (
                round(completion_tokens / (duration_ms / 1000), 1)
                if completion_tokens and duration_ms > 0
                else None
            ),
        }
