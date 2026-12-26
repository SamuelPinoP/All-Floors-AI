"""Tests for the local model path: JSON extraction, one repair, safe fallback.

No weights are loaded. The transport tests use a tiny local HTTP server that
mimics llama-server, and the service tests use a fake model manager.
"""

from __future__ import annotations

import asyncio
import json
import socket
import threading
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest

from app.config import Settings
from app.llm.client import LocalModelManager, ModelError, ModelOutOfRoom, ModelStatus, ModelUnavailable
from app.orchestrator import signals
from app.services.generation import GenerationError, GenerationService, _extract_json
from app.store import Store

PROMPT = "Create a misty pine island with 6 waterfront buildings and a small harbor."

BLUEPRINT: dict[str, Any] = {
    "name": "Lantern Isle",
    "summary": "A misty pine island with a small harbor.",
    "theme": "coastal",
    "terrain": {
        "preset": "island",
        "size_m": 700,
        "relief_m": 90,
        "water_coverage": 0.5,
        "roughness": 0.5,
        "seed": 101,
    },
    "buildings": {
        "count": 6,
        "style": "futuristic",
        "min_height_m": 8,
        "max_height_m": 30,
        "footprint_m": 14,
        "district": "waterfront",
    },
    "roads": {"network": "organic", "width_m": 8, "main_roads": 2},
    "props": [{"kind": "streetlight", "count": 6}],
    "vegetation": {"species": "pine", "count": 60},
    "water": {"sea": True},
    "lighting": {"time_of_day": "dusk", "weather": "foggy", "fog": 0.5},
}


# --------------------------------------------------------------------- extraction
def test_extract_json_accepts_a_plain_object():
    assert _extract_json('{"name": "Harbor"}') == {"name": "Harbor"}


def test_extract_json_strips_markdown_code_fences():
    text = '```json\n{"name": "Harbor", "theme": "coastal"}\n```'
    assert _extract_json(text)["theme"] == "coastal"


def test_extract_json_ignores_prose_around_the_object():
    text = 'Here is the scene:\n```json\n{"name": "Harbor"}\n```\nDone.'
    assert _extract_json(text) == {"name": "Harbor"}


def test_extract_json_keeps_nested_objects_and_arrays():
    text = 'Result: {"props": [{"kind": "bench"}], "water": {"sea": true}}'
    parsed = _extract_json(text)
    assert parsed["props"][0]["kind"] == "bench"
    assert parsed["water"]["sea"] is True


def test_extract_json_rejects_a_reply_without_an_object():
    with pytest.raises(ValueError, match="did not contain a JSON object"):
        _extract_json("I cannot help with that.")


def test_extract_json_rejects_broken_json():
    with pytest.raises(ValueError, match="invalid JSON"):
        _extract_json('{"name": "Harbor",}')


# ---------------------------------------------------------------------- transport
def _completion(text: str, tokens: int = 24) -> dict[str, Any]:
    return {
        "model": "qwen-test",
        "choices": [
            {"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}
        ],
        "usage": {"prompt_tokens": 120, "completion_tokens": tokens},
    }


class _Handler(BaseHTTPRequestHandler):
    def log_message(self, *args: Any) -> None:  # noqa: ANN002 - silence test output
        return

    def _send(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 - http.server naming
        if self.path == "/v1/models":
            self._send(200, {"data": [{"id": "qwen-test"}]})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802 - http.server naming
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        self.server.calls.append(body)  # type: ignore[attr-defined]
        replies = self.server.replies  # type: ignore[attr-defined]
        status, payload = replies.pop(0) if replies else (200, _completion("{}"))
        if status == 0:
            # Drop the connection without an HTTP reply, like a crashed server.
            self.close_connection = True
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            self.connection.close()
            return
        self._send(status, payload)


@pytest.fixture()
def llama_stub():
    """A minimal llama-server stand-in on a free local port."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    server.daemon_threads = True
    server.handle_error = lambda *args: None  # dropped sockets are expected
    server.calls = []
    server.replies = []
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def _manager(settings: Settings, server: ThreadingHTTPServer) -> LocalModelManager:
    return LocalModelManager(replace(settings, llama_port=server.server_address[1]))


def test_complete_parses_text_usage_and_timing(settings, llama_stub):
    llama_stub.replies.append((200, _completion('{"ok": true}', tokens=30)))

    result = asyncio.run(
        _manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}])
    )

    assert result["text"] == '{"ok": true}'
    assert result["model"] == "qwen-test"
    assert result["finish_reason"] == "stop"
    assert result["prompt_tokens"] == 120
    assert result["completion_tokens"] == 30
    assert result["tokens_per_second"] == round(30 / (result["duration_ms"] / 1000), 1)

    sent = llama_stub.calls[0]
    assert sent["response_format"] == {"type": "json_object"}
    assert sent["stream"] is False
    assert sent["max_tokens"] == 1800


def test_prompts_ignore_proxy_variables_and_stay_on_this_pc(settings, llama_stub, monkeypatch):
    # A proxy that refuses every connection: a request routed through it would fail.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        dead_proxy = f"http://127.0.0.1:{sock.getsockname()[1]}"
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        monkeypatch.setenv(name, dead_proxy)
    for name in ("NO_PROXY", "no_proxy"):
        monkeypatch.delenv(name, raising=False)
    llama_stub.replies.append((200, _completion('{"ok": true}', tokens=5)))
    manager = _manager(settings, llama_stub)

    assert asyncio.run(manager._http_ready())[0] is True
    assert asyncio.run(manager.complete([{"role": "user", "content": "plan"}]))["text"] == '{"ok": true}'
    assert len(llama_stub.calls) == 1


def test_complete_says_when_a_request_is_longer_than_the_models_memory(settings, llama_stub):
    llama_stub.replies.append((400, {"error": {
        "code": 400, "type": "exceed_context_size_error",
        "message": "the request exceeds the available context size, try increasing it"}}))
    with pytest.raises(ModelOutOfRoom):
        asyncio.run(_manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}]))
    # It isn't sent again without its format: that would be as long.
    assert len(llama_stub.calls) == 1


def test_complete_retries_without_response_format_on_http_400(settings, llama_stub):
    llama_stub.replies.extend(
        [
            (400, {"error": "response_format is not supported"}),
            (200, _completion('{"ok": true}')),
        ]
    )

    result = asyncio.run(
        _manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}])
    )

    assert result["text"] == '{"ok": true}'
    assert len(llama_stub.calls) == 2
    assert "response_format" in llama_stub.calls[0]
    assert "response_format" not in llama_stub.calls[1]


def test_complete_sends_a_schema_constraint(settings, llama_stub):
    schema = {
        "type": "object",
        "properties": {"commands": {"type": "array", "items": {"type": "string"}}},
        "required": ["commands"],
        "additionalProperties": False,
    }
    llama_stub.replies.append((200, _completion('{"commands": []}')))

    result = asyncio.run(
        _manager(settings, llama_stub).complete(
            [{"role": "user", "content": "edit"}], response_schema=schema
        )
    )

    assert result["text"] == '{"commands": []}'
    assert llama_stub.calls[0]["response_format"] == {
        "type": "json_object",
        "schema": schema,
    }


def test_complete_never_drops_an_edit_schema_after_http_400(settings, llama_stub):
    schema = {"type": "object", "properties": {"commands": {"type": "array"}}}
    llama_stub.replies.append((400, {"error": "schema is not supported"}))

    with pytest.raises(ModelError, match="schema-constrained edit request"):
        asyncio.run(
            _manager(settings, llama_stub).complete(
                [{"role": "user", "content": "edit"}], response_schema=schema
            )
        )

    assert len(llama_stub.calls) == 1
    assert llama_stub.calls[0]["response_format"]["schema"] == schema


def test_complete_raises_a_clear_error_on_http_500(settings, llama_stub):
    llama_stub.replies.append((500, {"error": "boom"}))

    with pytest.raises(ModelError, match="HTTP 500"):
        asyncio.run(
            _manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}])
        )


def test_complete_rejects_an_empty_reply(settings, llama_stub):
    llama_stub.replies.append((200, _completion("")))

    with pytest.raises(ModelError, match="empty response"):
        asyncio.run(
            _manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}])
        )


def test_complete_rejects_an_unexpected_response_shape(settings, llama_stub):
    llama_stub.replies.append((200, {"choices": []}))

    with pytest.raises(ModelError, match="unexpected response shape"):
        asyncio.run(
            _manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}])
        )


def test_complete_wraps_a_dropped_connection_in_model_error(settings, llama_stub):
    llama_stub.replies.append((0, {}))

    with pytest.raises(ModelError, match="Could not reach the local model server"):
        asyncio.run(
            _manager(settings, llama_stub).complete([{"role": "user", "content": "plan"}])
        )


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def test_probe_reports_a_stopped_server_when_model_files_exist(settings, tmp_path):
    tuned = _with_model_files(settings, tmp_path)
    manager = LocalModelManager(replace(tuned, llama_port=_free_port()))

    status = asyncio.run(manager.probe())

    assert status.state == "stopped"
    assert "not loaded" in status.message


def test_probe_reports_missing_model_files(settings):
    manager = LocalModelManager(replace(settings, llama_port=_free_port()))

    status = asyncio.run(manager.probe())

    assert status.state == "not_configured"
    assert "No local model found" in status.message


def test_probe_reports_a_ready_external_server(settings, llama_stub):
    status = asyncio.run(_manager(settings, llama_stub).probe())

    assert status.state == "ready"
    assert status.model == "qwen-test"
    assert status.managed is False


def test_start_reuses_an_external_server_and_leaves_it_running(settings, llama_stub, monkeypatch):
    tied: list[object] = []
    monkeypatch.setattr("app.llm.client.end_with_this_process", tied.append)
    manager = _manager(settings, llama_stub)

    loaded = asyncio.run(manager.start())
    assert loaded.state == "ready"
    assert loaded.managed is False
    assert "already running" in loaded.message

    stopped = asyncio.run(manager.stop())
    assert "started outside" in stopped.message

    assert asyncio.run(manager.probe()).state == "ready"
    # Someone else's server is never tied to the app's process (#50).
    assert tied == []


def test_start_spawns_a_managed_server_and_stop_frees_it(settings, tmp_path, monkeypatch):
    tuned = replace(_with_model_files(settings, tmp_path), auto_start_model=True)
    manager = LocalModelManager(tuned)
    spawned: list[list[str]] = []

    class FakeProcess:
        returncode: int | None = None

        def poll(self):
            return self.returncode

        def terminate(self):
            self.returncode = 0

        def wait(self, timeout=None):
            return self.returncode

        def kill(self):
            self.returncode = -9

    def fake_popen(command, **kwargs):
        spawned.append(command)
        return FakeProcess()

    monkeypatch.setattr("app.llm.client.subprocess.Popen", fake_popen)
    tied: list[object] = []
    monkeypatch.setattr("app.llm.client.end_with_this_process", tied.append)
    replies = iter([(False, None), (True, "qwen-test")])

    async def fake_ready(timeout=2.0):
        return next(replies)

    monkeypatch.setattr(manager, "_http_ready", fake_ready)

    loaded = asyncio.run(manager.start())
    assert loaded.state == "ready"
    assert loaded.managed is True
    assert loaded.model == "qwen-test"
    assert loaded.load_ms is not None
    assert spawned and spawned[0][-1] == "--jinja"
    assert "-ngl" in spawned[0]
    assert str(tuned.model_path) in spawned[0]
    # The app's own server ends with the app's process, however that ends (#50).
    assert len(tied) == 1 and tied[0] is manager._proc

    stopped = asyncio.run(manager.stop())
    assert stopped.state == "stopped"
    assert stopped.managed is False
    assert "VRAM is free" in stopped.message


def test_start_reports_a_process_that_exits_while_loading(settings, tmp_path, monkeypatch):
    tuned = replace(_with_model_files(settings, tmp_path), auto_start_model=True)
    manager = LocalModelManager(tuned)

    class DeadProcess:
        returncode = 2

        def poll(self):
            return self.returncode

        def wait(self, timeout=None):
            return self.returncode

    monkeypatch.setattr(
        "app.llm.client.subprocess.Popen", lambda *args, **kwargs: DeadProcess()
    )

    async def not_ready(timeout=2.0):
        return False, None

    monkeypatch.setattr(manager, "_http_ready", not_ready)

    with pytest.raises(ModelUnavailable, match="exited while loading"):
        asyncio.run(manager.start())

    asyncio.run(manager.stop())


# ------------------------------------------------- the app owns what it starts
class _RunningProcess:
    """A llama-server stand-in that keeps running until it is told to stop."""

    def __init__(self) -> None:
        self.returncode: int | None = None
        self.terminated = False

    def poll(self):
        return self.returncode

    def terminate(self):
        self.terminated = True
        self.returncode = 0

    def wait(self, timeout=None):
        return self.returncode

    def kill(self):
        self.returncode = -9


def _spawning_manager(settings, tmp_path, monkeypatch, ready_replies):
    """A manager whose Popen returns fake processes and whose readiness follows `ready_replies`."""
    tuned = replace(_with_model_files(settings, tmp_path), auto_start_model=True)
    manager = LocalModelManager(tuned)
    processes: list[_RunningProcess] = []

    def fake_popen(command, **kwargs):
        processes.append(_RunningProcess())
        return processes[-1]

    monkeypatch.setattr("app.llm.client.subprocess.Popen", fake_popen)
    replies = iter(ready_replies)

    async def fake_ready(timeout=2.0):
        return next(replies, (False, None))

    monkeypatch.setattr(manager, "_http_ready", fake_ready)
    return manager, processes


def test_a_second_load_keeps_ownership_so_unload_frees_vram(settings, tmp_path, monkeypatch):
    # Load model pressed while a generation is loading the model: the second
    # start() finds the app's own server ready and must not call it external.
    manager, processes = _spawning_manager(
        settings, tmp_path, monkeypatch, [(False, None), (True, "qwen-test"), (True, "qwen-test")]
    )

    async def scenario():
        await manager.start()
        again = await manager.start()
        stopped = await manager.stop()
        return again, stopped

    again, stopped = asyncio.run(scenario())

    assert len(processes) == 1
    assert again.managed is True
    assert "started outside" not in again.message
    assert "VRAM is free" in stopped.message
    assert processes[0].terminated is True


def test_app_shutdown_after_a_second_load_stops_the_server(settings, tmp_path, monkeypatch):
    manager, processes = _spawning_manager(
        settings, tmp_path, monkeypatch, [(False, None), (True, "qwen-test"), (True, "qwen-test")]
    )

    async def scenario():
        await manager.start()
        await manager.start()
        await manager.shutdown()

    asyncio.run(scenario())

    assert processes[0].terminated is True


def test_a_load_that_times_out_stops_the_process_and_closes_the_log(settings, tmp_path, monkeypatch):
    manager, processes = _spawning_manager(settings, tmp_path, monkeypatch, [])
    manager.load_timeout_s = 0.0

    with pytest.raises(ModelUnavailable, match="did not become ready"):
        asyncio.run(manager.start())

    assert processes[0].terminated is True
    assert manager._log is None
    assert manager._base_status().managed is False


def test_a_server_that_exits_while_loading_is_no_longer_reported_as_managed(settings, tmp_path, monkeypatch):
    manager, processes = _spawning_manager(settings, tmp_path, monkeypatch, [])

    async def scenario():
        task = asyncio.create_task(manager.start())
        await asyncio.sleep(0.05)
        processes[0].returncode = 3  # llama-server crashed while loading
        with pytest.raises(ModelUnavailable, match="exited while loading"):
            await task

    asyncio.run(scenario())

    assert manager._log is None
    assert manager._base_status().managed is False


def test_a_cancelled_load_stops_the_process(settings, tmp_path, monkeypatch):
    # The browser closed the progress stream while the weights were loading.
    manager, processes = _spawning_manager(settings, tmp_path, monkeypatch, [])

    async def scenario():
        task = asyncio.create_task(manager.start())
        await asyncio.sleep(0.05)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(scenario())

    assert processes[0].terminated is True
    assert manager._log is None
    assert asyncio.run(manager.probe()).state == "stopped"


# ----------------------------------------------------------------------- service
class FakeManager:
    """Stands in for LocalModelManager without loading 5 GB of weights."""

    def __init__(self, replies: list[Any]):
        self.replies = list(replies)
        self.calls: list[list[dict[str, str]]] = []
        self.options: list[dict[str, Any]] = []

    def _status(self) -> ModelStatus:
        return ModelStatus(
            state="ready",
            message="Ready.",
            model="Qwen3-VL test",
            configured=True,
            managed=True,
            load_ms=1200,
        )

    async def probe(self) -> ModelStatus:
        return self._status()

    async def ensure_ready(self, progress=None) -> ModelStatus:
        return self._status()

    async def shutdown(self) -> None:
        return None

    async def complete(
        self,
        messages: list[dict[str, str]],
        *,
        seed: int = 0,
        max_tokens: int = 1800,
        temperature: float = 0.2,
    ) -> dict[str, Any]:
        self.calls.append(messages)
        self.options.append(
            {"seed": seed, "max_tokens": max_tokens, "temperature": temperature}
        )
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return {
            "text": reply,
            "model": "qwen-test",
            "finish_reason": "stop",
            "prompt_tokens": 320,
            "completion_tokens": 41,
            "duration_ms": 850,
            "tokens_per_second": 48.2,
        }


class UnavailableManager(FakeManager):
    async def ensure_ready(self, progress=None) -> ModelStatus:
        raise ModelUnavailable("The local model server is not ready.")


def _with_model_files(settings: Settings, tmp_path) -> Settings:
    server = tmp_path / "llama-server.exe"
    server.write_bytes(b"stub")
    model = tmp_path / "model.gguf"
    model.write_bytes(b"stub")
    return replace(settings, llama_server=server, model_path=model)


@pytest.fixture()
def model_env(settings, tmp_path):
    """Settings with model files present, an empty store and one project."""
    tuned = _with_model_files(settings, tmp_path)
    store = Store(tuned.db_path)
    store.init()
    project = store.create(name="Model path test")
    return tuned, store, project


def _generate(settings: Settings, store: Store, project: dict[str, Any], manager: FakeManager):
    service = GenerationService(settings, store, manager)
    return asyncio.run(service.generate(project["id"], PROMPT))


def test_valid_model_output_is_saved_as_ai(model_env):
    settings, store, project = model_env
    manager = FakeManager(["```json\n" + json.dumps(BLUEPRINT) + "\n```"])

    result = _generate(settings, store, project, manager)

    assert len(manager.calls) == 1
    request = manager.calls[0]
    assert request[0]["role"] == "system"
    assert "scene planner" in request[0]["content"]
    assert PROMPT in request[1]["content"]
    assert manager.options[0]["seed"] == signals.seed_from_prompt(PROMPT)
    assert manager.options[0]["max_tokens"] == 2000
    assert result["engine"]["kind"] == "llm"
    assert result["engine"]["ai"] is True
    assert result["engine"]["attempts"] == 1
    assert result["engine"]["duration_ms"] == 850
    assert result["engine"]["completion_tokens"] == 41
    assert result["blueprint"]["name"] == "Lantern Isle"
    assert result["preview"]["stats"]["object_count"] > 0
    assert result["validation"]["ok"] is True
    assert result["history"][-1]["engine"] == "llm"
    assert result["history"][-1]["ai"] is True


def test_invalid_blueprint_requests_one_repair(model_env):
    settings, store, project = model_env
    bad = json.dumps({"name": "Too Small", "terrain": {"size_m": 5}})
    manager = FakeManager([bad, json.dumps(BLUEPRINT)])

    result = _generate(settings, store, project, manager)

    assert len(manager.calls) == 2
    repair_request = manager.calls[1][-1]["content"]
    assert "rejected by validation" in repair_request
    assert "terrain.size_m" in repair_request
    assert "size_m" in repair_request
    assert result["engine"]["kind"] == "llm"
    assert result["engine"]["attempts"] == 2
    assert result["blueprint"]["name"] == "Lantern Isle"


def test_repair_accepts_a_blueprint_envelope(model_env):
    settings, store, project = model_env
    bad = json.dumps({"name": "Too Small", "terrain": {"size_m": 5}})
    manager = FakeManager([bad, json.dumps({"blueprint": BLUEPRINT})])

    result = _generate(settings, store, project, manager)

    assert result["engine"]["kind"] == "llm"
    assert result["engine"]["attempts"] == 2
    assert result["blueprint"]["name"] == "Lantern Isle"


def test_two_invalid_blueprints_fall_back_with_a_reason(model_env):
    settings, store, project = model_env
    bad = json.dumps({"name": "Too Small", "terrain": {"size_m": 5}})
    manager = FakeManager([bad, bad])

    result = _generate(settings, store, project, manager)

    assert len(manager.calls) == 2
    assert result["engine"]["kind"] == "heuristic"
    assert result["engine"]["ai"] is False
    assert "invalid blueprint twice" in (result["engine"]["fallback_reason"] or "")
    assert result["blueprint"]["name"] != "Too Small"
    assert result["preview"]["stats"]["object_count"] > 0
    assert any(
        "invalid blueprint twice" in repair for repair in result["validation"]["repairs"]
    )


def test_unparseable_json_falls_back_without_a_repair(model_env):
    settings, store, project = model_env
    manager = FakeManager(["I am sorry, I cannot return JSON."])

    result = _generate(settings, store, project, manager)

    assert len(manager.calls) == 1
    assert result["engine"]["kind"] == "heuristic"
    assert result["engine"]["ai"] is False
    assert "did not contain a JSON object" in (result["engine"]["fallback_reason"] or "")
    assert result["blueprint"]["name"]


def test_model_transport_error_falls_back_and_keeps_the_reason(model_env):
    settings, store, project = model_env
    manager = FakeManager([ModelError("Local model request failed with HTTP 500")])

    result = _generate(settings, store, project, manager)

    assert result["engine"]["kind"] == "heuristic"
    assert "HTTP 500" in (result["engine"]["fallback_reason"] or "")


def test_unavailable_model_falls_back_and_keeps_the_reason(model_env):
    settings, store, project = model_env
    manager = UnavailableManager([])

    result = _generate(settings, store, project, manager)

    assert result["engine"]["kind"] == "heuristic"
    assert "not ready" in (result["engine"]["fallback_reason"] or "")


def test_dropped_model_connection_falls_back_end_to_end(model_env, llama_stub):
    settings, store, project = model_env
    llama_stub.replies.append((0, {}))
    manager = LocalModelManager(replace(settings, llama_port=llama_stub.server_address[1]))

    result = _generate(settings, store, project, manager)

    assert result["engine"]["kind"] == "heuristic"
    assert result["engine"]["ai"] is False
    assert "Could not reach the local model server" in (
        result["engine"]["fallback_reason"] or ""
    )


def test_disabled_fallback_raises_a_clear_error(model_env):
    settings, store, project = model_env
    strict = replace(settings, allow_heuristic_fallback=False)
    manager = FakeManager([ModelError("The local model server is not ready.")])

    with pytest.raises(GenerationError, match="no world was made"):
        _generate(strict, store, project, manager)
