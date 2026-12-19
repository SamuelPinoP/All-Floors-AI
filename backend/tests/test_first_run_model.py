"""Local first-run setup using small in-memory fixtures."""

import hashlib
import io
import zipfile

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
