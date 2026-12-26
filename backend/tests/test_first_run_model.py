"""Local first-run setup using small in-memory fixtures."""

import hashlib
import io
import time
import urllib.error
import zipfile
from dataclasses import replace

import pytest

from app import first_run_model as setup


def archive(name: str, contents: bytes) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as result:
        result.writestr(name, contents)
    return buffer.getvalue()


@pytest.fixture
def files(monkeypatch):
    content = {
        "llama.zip": archive("llama-server.exe", b"server"),
        "cuda.zip": archive("runtime.dll", b"runtime"),
        "model.gguf": b"model",
        "vision.gguf": b"vision",
    }

    def entry(name):
        return setup.File(name, name, hashlib.sha256(content[name]).hexdigest())

    monkeypatch.setattr(setup, "ARCHIVES", tuple(entry(name) for name in ("llama.zip", "cuda.zip")))
    monkeypatch.setattr(setup, "MODELS", tuple(entry(name) for name in ("model.gguf", "vision.gguf")))
    return content


def test_install_and_repeat_preserve_existing_files(tmp_path, files):
    events = []
    requests = []

    def transfer(url, target, progress):
        requests.append(url)
        target.parent.mkdir(parents=True, exist_ok=True)
        progress((0, len(files[url])))
        target.write_bytes(files[url])
        progress((len(files[url]), len(files[url])))

    setup.install(tmp_path, events.append, lambda: False, transfer)
    runtime = tmp_path / ".runtime"
    assert (runtime / "llama" / "llama-server.exe").read_bytes() == b"server"
    assert (runtime / "llama" / "runtime.dll").read_bytes() == b"runtime"
    assert (runtime / "models" / "model.gguf").read_bytes() == b"model"
    assert events[-1]["message"] == "Local AI is ready"
    requests.clear()
    setup.install(tmp_path, events.append, lambda: False, transfer)
    assert requests == []


def test_bad_download_is_not_installed(tmp_path, files):
    def transfer(url, target, progress):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"incomplete")

    with pytest.raises(ValueError, match="checksum"):
        setup.install(tmp_path, lambda _: None, lambda: False, transfer)
    assert not (tmp_path / ".runtime" / "llama" / "llama-server.exe").exists()
    assert list((tmp_path / ".runtime" / "model-setup").glob("*.incomplete-*"))


def test_pause_does_not_install(tmp_path, files):
    def transfer(url, target, progress):
        progress((0, len(files[url])))

    with pytest.raises(InterruptedError, match="resume"):
        setup.install(tmp_path, lambda _: None, lambda: True, transfer)
    assert not (tmp_path / ".runtime" / "llama").exists()


def test_existing_runtime_folder_is_preserved(tmp_path, files):
    existing = tmp_path / ".runtime" / "llama" / "custom.txt"
    existing.parent.mkdir(parents=True)
    existing.write_text("keep", encoding="utf-8")
    with pytest.raises(OSError, match="preserved"):
        setup.install(tmp_path, lambda _: None, lambda: False)
    assert existing.read_text(encoding="utf-8") == "keep"


@pytest.fixture
def local_ai(tmp_path, monkeypatch, settings):
    monkeypatch.setattr(setup, "ROOT", tmp_path)
    monkeypatch.setattr(setup, "SPACE_GB", 0)
    paths = {"llama_server": tmp_path / ".runtime" / "llama" / "llama-server.exe",
             "model_path": tmp_path / ".runtime" / "models" / "model.gguf"}

    def make(run):
        made.append(setup.LocalAiSetup(replace(settings, **paths), run))
        return made[-1]

    made = []
    yield make
    for each in made:
        each.pause(5)


def wait_until(condition):
    deadline = time.monotonic() + 5
    while not condition():
        assert time.monotonic() < deadline, "The setup did not get there."
        time.sleep(0.01)


def test_the_studio_can_pause_and_resume_the_download(local_ai):
    runs = []

    def run(root, report, cancelled):
        runs.append(root)
        (root / ".runtime" / "model-setup").mkdir(parents=True, exist_ok=True)
        report({"message": "Downloading local AI", "done": 5, "total": 10, "step": 2})
        while not cancelled():
            time.sleep(0.01)
        raise InterruptedError("paused")

    ai = local_ai(run)
    assert ai.status()["state"] == "idle"
    ai.start()
    ai.start()
    wait_until(lambda: ai.status()["step"] == 2)
    assert ai.status() | {"state": "downloading", "done": 5, "total": 10, "steps": 4} == ai.status()
    assert ai.pause(5)["state"] == "paused"
    ai.start()
    wait_until(lambda: len(runs) == 2)
    ai.pause(5)
    assert local_ai(run).status()["state"] == "paused", "A later start of the app must offer to resume."


def test_a_failed_download_says_why_and_can_be_tried_again(local_ai):
    def run(root, report, cancelled):
        raise urllib.error.URLError("no connection")

    ai = local_ai(run)
    ai.start()
    wait_until(lambda: ai.status()["state"] == "failed")
    assert "connection" in ai.status()["message"]


def test_a_full_drive_is_refused_before_downloading(local_ai, monkeypatch):
    monkeypatch.setattr(setup.LocalAiSetup, "space_gb", 10**9)
    ai = local_ai(lambda *_: pytest.fail("Nothing may be downloaded."))
    ai.start()
    wait_until(lambda: ai.status()["state"] == "failed")
    assert "GB free" in ai.status()["message"]


def test_a_finished_setup_reads_as_installed(local_ai):
    def run(root, report, cancelled):
        for file in (ai.settings.llama_server, ai.settings.model_path):
            file.parent.mkdir(parents=True)
            file.write_bytes(b"x")

    ai = local_ai(run)
    ai.start()
    wait_until(lambda: ai.status()["state"] == "installed")
