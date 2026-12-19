"""Exercise model download staging without downloading model weights."""

import importlib.util
import io
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("stage_local_model", ROOT / "scripts" / "stage_local_model.py")
staging = importlib.util.module_from_spec(spec)
spec.loader.exec_module(staging)


class Response(io.BytesIO):
    def __init__(self, body: bytes, status: int, headers: dict[str, str]):
        super().__init__(body)
        self.status = status
        self.headers = headers


def test_resumes_partial_download(tmp_path):
    target = tmp_path / "model.download"
    partial = tmp_path / "model.download.part"
    partial.write_bytes(b"abc")
    requests = []
    progress = []

    def open_url(request, timeout):
        requests.append(request.get_header("Range"))
        return Response(b"def", 206, {"Content-Range": "bytes 3-5/6", "Content-Length": "3"})

    staging.stage("https://example.invalid/model", target, progress.append, open_url)
    assert requests == ["bytes=3-"]
    assert target.read_bytes() == b"abcdef"
    assert not partial.exists()
    assert progress[-1] == (6, 6)


def test_interruption_leaves_partial_for_next_attempt(tmp_path):
    target = tmp_path / "model.download"

    class Interrupted(Response):
        def read(self, size=-1):
            if self.tell():
                raise OSError("interrupted")
            return super().read(3)

    def open_url(request, timeout):
        return Interrupted(b"abcdef", 200, {"Content-Length": "6"})

    with pytest.raises(OSError, match="interrupted"):
        staging.stage("https://example.invalid/model", target, lambda _: None, open_url)
    assert not target.exists()
    assert (tmp_path / "model.download.part").read_bytes() == b"abc"


def test_server_ignoring_resume_does_not_append_or_replace(tmp_path):
    target = tmp_path / "model.download"
    partial = tmp_path / "model.download.part"
    partial.write_bytes(b"abc")

    def open_url(request, timeout):
        return Response(b"abcdef", 200, {"Content-Length": "6"})

    with pytest.raises(OSError, match="resume"):
        staging.stage("https://example.invalid/model", target, lambda _: None, open_url)
    assert partial.read_bytes() == b"abc"
    assert not target.exists()


def test_completed_stage_is_not_downloaded_again(tmp_path):
    target = tmp_path / "model.download"
    target.write_bytes(b"existing")

    def open_url(request, timeout):
        pytest.fail("An existing staged file should not be fetched again")

    staging.stage("https://example.invalid/model", target, lambda _: None, open_url)
    assert target.read_bytes() == b"existing"


def test_mismatched_resume_range_preserves_partial(tmp_path):
    target = tmp_path / "model.download"
    partial = tmp_path / "model.download.part"
    partial.write_bytes(b"abc")

    def open_url(request, timeout):
        return Response(b"def", 206, {"Content-Range": "bytes 2-4/6", "Content-Length": "3"})

    with pytest.raises(OSError, match="resume"):
        staging.stage("https://example.invalid/model", target, lambda _: None, open_url)
    assert partial.read_bytes() == b"abc"
    assert not target.exists()


def test_short_response_stays_partial(tmp_path):
    target = tmp_path / "model.download"

    def open_url(request, timeout):
        return Response(b"abc", 200, {"Content-Length": "6"})

    with pytest.raises(OSError, match="ended early"):
        staging.stage("https://example.invalid/model", target, lambda _: None, open_url)
    assert (tmp_path / "model.download.part").read_bytes() == b"abc"
    assert not target.exists()
