"""The llama-server the app starts ends when the app's process ends, however it ends (#50)."""

from __future__ import annotations

import os
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import psutil
import pytest

from app.llm.job import end_with_this_process

BACKEND = Path(__file__).resolve().parents[1]

pytestmark = pytest.mark.skipif(os.name != "nt", reason="Job Objects are Windows-only; elsewhere this is a no-op")

# A stand-in for the app: starts a long-running "server" the way the model manager
# does (hidden console, CREATE_NO_WINDOW), optionally ties it to itself, prints the
# server's pid, then waits to be killed.
PARENT = textwrap.dedent(
    """
    import subprocess, sys, time
    sys.path.insert(0, sys.argv[1])
    from app.llm.job import end_with_this_process
    server = subprocess.Popen(
        [sys.executable, "-c", "import time; time.sleep(120)"],
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    tied = end_with_this_process(server) if sys.argv[2] == "tie" else False
    print(server.pid, tied, flush=True)
    time.sleep(120)
    """
)


def _server_after_parent_is_killed(mode: str) -> tuple[psutil.Process, bool]:
    parent = subprocess.Popen(
        [sys.executable, "-c", PARENT, str(BACKEND), mode], stdout=subprocess.PIPE, text=True
    )
    try:
        pid, tied = parent.stdout.readline().split()
        server = psutil.Process(int(pid))
    finally:
        parent.kill()  # TerminateProcess: no Python code runs in the parent, as when its window closes
        parent.wait(10)
        parent.stdout.close()
    return server, tied == "True"


def _gone(server: psutil.Process, within_s: float) -> bool:
    deadline = time.monotonic() + within_s
    while time.monotonic() < deadline:
        if not server.is_running():
            return True
        time.sleep(0.05)
    return False


def test_a_tied_server_ends_when_the_app_is_killed() -> None:
    server, tied = _server_after_parent_is_killed("tie")
    try:
        assert tied is True
        assert _gone(server, 5.0), "the server outlived the process that started it"
    finally:
        if server.is_running():
            server.kill()


def test_without_the_job_the_server_outlives_the_app() -> None:
    """The bug #50 fixes, kept as a test so the first one can't pass by accident."""
    server, tied = _server_after_parent_is_killed("leave")
    try:
        assert tied is False
        assert not _gone(server, 1.0)
    finally:
        server.kill()


def test_fake_processes_without_a_pid_are_ignored() -> None:
    class Fake:
        pass

    assert end_with_this_process(Fake()) is False


def test_a_process_that_already_ended_is_reported_not_raised() -> None:
    done = subprocess.Popen([sys.executable, "-c", "pass"])
    done.wait(10)
    assert end_with_this_process(done) is False
