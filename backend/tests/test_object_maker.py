"""Objects from pictures and words. A small server stands in for the program that runs the models."""

from __future__ import annotations

import asyncio
import hashlib
import json
import sys
import time
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.llm.client import ModelUnavailable
from app.main import create_app
from app.maker import runner as running
from app.maker import setup
from app.maker.jobs import ObjectMaker, kind_of
from app.maker.recipe import broken_links, object_steps, picture_steps
from app.maker.runner import RunnerError, command, files_in, reason
from tests.test_own_models import glb

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40
GPU = {"name": "NVIDIA GeForce RTX 4070 Laptop GPU", "vram_total_mb": 8188, "measuring": False}

# What the real program answers, as far as the studio uses it.
SERVER = '''
import json, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
here = Path(__file__).parent
plan, asked = json.loads((here / "plan.json").read_text()), []

class Answer(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def say(self, content, status=200, kind="application/json"):
        raw = content if isinstance(content, bytes) else json.dumps(content).encode()
        self.send_response(status); self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
    def do_GET(self):
        if self.path == "/system_stats": return self.say({"system": {}})
        if self.path.startswith("/history/"):
            run = int(self.path.rsplit("/", 1)[1])
            if plan.get("dies"): sys.exit(3)
            if time.monotonic() - asked[run][1] < plan.get("takes", 0): return self.say({})
            if plan.get("fails"):
                error = {"node_type": "KSampler", "exception_message": plan["fails"]}
                status = {"status_str": "error", "completed": False, "messages": [["execution_error", error]]}
                return self.say({str(run): {"status": status, "outputs": {}}})
            ends = asked[run][0]["save"]["class_type"]
            made = {"3d": [{"filename": "object_1.glb", "subfolder": "", "type": "output"}]} if ends == "SaveGLB" else {
                "images": [{"filename": "picture_1.png", "subfolder": "", "type": "output"}]}
            status = {"status_str": "success", "completed": True}
            return self.say({str(run): {"status": status, "outputs": {"save": made}}})
        self.say((here / ("made.glb" if ".glb" in self.path else "made.png")).read_bytes(), kind="image/any")
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/upload/image": return self.say({"name": "given.png", "subfolder": "", "type": "input"})
        if plan.get("refuses"):
            errors = {"dense": {"errors": [{"details": plan["refuses"]}]}}
            return self.say({"error": {"message": "It failed validation"}, "node_errors": errors}, 400)
        asked.append((json.loads(body)["prompt"], time.monotonic()))
        (here / "asked.json").write_text(json.dumps([graph for graph, _ in asked]))
        print("100%|##########| 12/12", flush=True)
        self.say({"prompt_id": str(len(asked) - 1), "number": 1})

HTTPServer(("127.0.0.1", int(sys.argv[1])), Answer).serve_forever()
'''


@pytest.fixture
def maker(settings, tmp_path: Path, monkeypatch):
    """The studio with everything downloaded, on a PC that can use it. `plan` says how the server behaves."""
    settings = replace(settings, log_path=tmp_path / ".runtime" / "logs" / "llama-server.log")
    folder = settings.maker_dir
    for path in [setup.python_of(folder), *setup.weights_of(folder, setup.OBJECT + setup.WORDS)]:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x")
    (tmp_path / "server.py").write_text(SERVER)
    (tmp_path / "plan.json").write_text("{}")
    (tmp_path / "made.glb").write_bytes(glb())
    (tmp_path / "made.png").write_bytes(PNG)
    monkeypatch.setattr(running, "command", lambda _, port, *__: [
        sys.executable, str(tmp_path / "server.py"), str(port)])
    monkeypatch.setattr(running.Runner, "pause_s", 0.02)
    monkeypatch.setattr(ObjectMaker, "problem", lambda *_: None)
    app = create_app(settings)
    with TestClient(app) as client:
        project = client.post("/api/projects", json={"name": "Workshop"}).json()["id"]

        def make(picture: bytes = b"", plan: dict | None = None, **asked) -> dict:
            (tmp_path / "plan.json").write_text(json.dumps(plan or {}))
            answer = client.post(f"/api/projects/{project}/make", params={"name": "Axe", **asked}, content=picture)
            assert answer.status_code == 202, answer.text
            return answer.json()

        def finished() -> dict:
            deadline = time.monotonic() + 20
            while (job := client.get("/api/maker").json()["job"])["state"] == "working":
                assert time.monotonic() < deadline, job
                time.sleep(0.02)
            return job

        yield type("Maker", (), {"app": app, "client": client, "project": project, "make": staticmethod(make),
                                 "finished": staticmethod(finished), "folder": tmp_path})


def test_a_picture_becomes_an_object_in_the_library(maker) -> None:
    maker.make(PNG, height_m=1.2)
    job = maker.finished()
    assert (job["state"], job["message"]) == ("done", "Axe is ready.")
    entry = next(item for item in maker.client.get(f"/api/projects/{maker.project}/assets").json()["assets"]
                 if item["id"] == job["asset"])
    assert entry["source"] == "Made by AI on this PC (Pixal3D)"
    assert entry["size"] == [0.6, 1.2, 0.01]
    assert maker.client.get(f"/api/models/{entry['recipe']['params']['model']}.glb").content == glb()
    assert maker.client.get("/api/maker/picture").content == PNG
    # The graphics card is free again, for the local AI too.
    assert not maker.app.state.maker.runner.running
    assert maker.app.state.manager.lent_to is None


def test_words_become_a_picture_and_then_an_object(maker) -> None:
    maker.make(words="a viking axe with runes")
    assert maker.finished()["state"] == "done"
    first, second = json.loads((maker.folder / "asked.json").read_text())
    assert first["words"]["inputs"]["text"].startswith("a viking axe with runes. One single object")
    assert second["photo"]["inputs"]["image"] == "given.png"


@pytest.mark.parametrize(("plan", "why"), [
    ({"fails": "CUDA out of memory. Tried to allocate 2 GiB"}, "ran out of memory"),
    ({"fails": "bad voxel"}, "The model stopped at KSampler: bad voxel"),
    ({"refuses": "sign_mode: 'solid' not in list"}, "sign_mode"),
    ({"dies": True}, "closed while it worked"),
])
def test_a_failure_says_why_and_frees_the_graphics_card(maker, plan: dict, why: str) -> None:
    maker.make(PNG, plan)
    job = maker.finished()
    assert job["state"] == "failed" and why in job["message"]
    assert not maker.app.state.maker.runner.running
    assert maker.app.state.manager.lent_to is None


def test_one_object_at_a_time_and_it_can_be_stopped(maker) -> None:
    maker.make(PNG, {"takes": 60})
    refused = maker.client.post(f"/api/projects/{maker.project}/make", params={"name": "Chair"}, content=PNG)
    assert refused.status_code == 409 and "being made already" in refused.json()["detail"]
    # Meanwhile the local AI can't load, and says why.
    with pytest.raises(ModelUnavailable, match="busy making an object"):
        maker.client.portal.call(maker.app.state.manager.start)
    assert maker.client.post("/api/maker/stop").json()["job"]["state"] == "stopped"
    assert not maker.app.state.maker.runner.running
    assert maker.app.state.manager.lent_to is None


def test_what_cannot_be_used_is_refused(maker) -> None:
    make = f"/api/projects/{maker.project}/make"
    assert maker.client.post(make, params={"name": "Axe"}, content=b"GIF89a").status_code == 415
    assert maker.client.post(make, params={"name": "Axe"}).status_code == 422
    assert maker.client.post("/api/projects/nowhere/make", params={"name": "Axe"}, content=PNG).status_code == 404
    assert maker.client.get("/api/maker/picture").status_code == 404


def test_a_pc_that_cannot_do_it_hears_why(client: TestClient) -> None:
    maker = client.app.state.maker
    assert maker.problem(GPU, True) is None
    assert "Windows" in maker.problem(GPU, False)
    assert "doesn't show one" in maker.problem({"vram_total_mb": None}, True)
    assert "GTX 1650 has 4 GB" in maker.problem({"name": "GTX 1650", "vram_total_mb": 4096}, True)
    project = client.post("/api/projects", json={"name": "Workshop"}).json()["id"]
    answer = client.post(f"/api/projects/{project}/make", params={"name": "Axe"}, content=PNG)
    assert answer.status_code == 409 and "isn't installed yet" in answer.json()["detail"]


def test_every_step_leads_somewhere_and_uses_a_downloaded_model() -> None:
    named = {file.name for file in setup.OBJECT + setup.WORDS}
    for graph in (picture_steps("a lamp", 1), object_steps("lamp.png", 1)):
        assert broken_links(graph) == []
        used = {value for item in graph.values() for value in item["inputs"].values()
                if isinstance(value, str) and value.endswith(".safetensors")}
        assert used <= named
        named -= used
    assert named == set()


def test_the_program_stays_on_this_pc() -> None:
    asked = command(Path("maker"), 5000)
    assert asked[asked.index("--listen") + 1] == "127.0.0.1"
    assert {"--offline", "--disable-all-custom-nodes", "--disable-metadata"} <= set(asked)


def test_what_it_says_is_read_wherever_it_stands() -> None:
    glb_file = {"filename": "a.GLB", "subfolder": "x"}
    assert files_in({"save": {"3d": [glb_file]}, "other": {"images": [{"filename": "a.png"}]}}, ".glb") == [glb_file]
    assert "gave no reason" in reason({})
    assert reason({"error": "busy"}).endswith("busy")
    kinds = [kind_of(start) for start in (PNG, b"\xff\xd8\xff\xe0", b"RIFF0000WEBP", b"BM")]
    assert kinds == ["png", "jpg", "webp", None]


# ------------------------------------------------------------------ downloads
@pytest.fixture
def files(monkeypatch):
    content = {"runner": b"packed", "one": b"weights"}
    monkeypatch.setattr(setup, "RUNNER", setup.File("runner.7z", "runner", hashlib.sha256(b"packed").hexdigest()))
    return content, (setup.Weights("one.safetensors", "one", hashlib.sha256(b"weights").hexdigest(), "vae"),)


def _unpack(archive: Path, folder: Path) -> None:
    program = folder / "ComfyUI_windows_portable" / "python_embeded" / "python.exe"
    program.parent.mkdir(parents=True)
    program.write_bytes(archive.read_bytes())


def test_the_download_puts_everything_in_its_place_once(tmp_path: Path, files) -> None:
    content, weights = files
    asked: list[str] = []

    def transfer(url, target, progress):
        asked.append(url)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content[url])
        progress((1, 1))

    said: list[dict] = []
    for _ in range(2):
        setup.install(tmp_path / "maker", tmp_path / "wait", weights, said.append, lambda: False, transfer, _unpack)
    assert asked == ["runner", "one"]
    assert setup.python_of(tmp_path / "maker").read_bytes() == b"packed"
    assert (tmp_path / "maker" / "ComfyUI" / "models" / "vae" / "one.safetensors").read_bytes() == b"weights"
    assert said[-1]["message"] == "The object maker is ready"
    assert not list((tmp_path / "wait").iterdir())


def test_a_wrong_download_is_never_unpacked(tmp_path: Path, files) -> None:
    _, weights = files

    def transfer(url, target, progress):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"something else")

    with pytest.raises(ValueError, match="checksum"):
        setup.install(tmp_path / "maker", tmp_path / "wait", weights, lambda _: None, lambda: False, transfer,
                      lambda *_: pytest.fail("Nothing may be unpacked."))
    assert not (tmp_path / "maker").exists()


def test_every_download_has_a_fixed_version_and_checksum() -> None:
    for file in (setup.RUNNER, *setup.OBJECT, *setup.WORDS):
        assert len(file.digest) == 64 and int(file.digest, 16), file.name
        assert file.url.startswith("https://") and "/latest/" not in file.url


def test_a_runner_that_never_answers_is_ended(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(running, "command", lambda *_: [sys.executable, "-c", "import time; time.sleep(60)"])
    monkeypatch.setattr(running.Runner, "pause_s", 0.02)
    monkeypatch.setattr(running.Runner, "start_timeout_s", 0.2)
    runner = running.Runner(tmp_path, tmp_path / "log" / "maker.log")
    with pytest.raises(RunnerError, match="too long to start"):
        asyncio.run(runner.start())
    assert not runner.running
