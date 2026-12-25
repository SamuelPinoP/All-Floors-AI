"""Run a command in CI and show the end of its output on the check when it fails.

    python scripts/ci_step.py "Install over an older version" python scripts/smoke_installer.py setup.exe

GitHub shows an annotation on the pull request and through its API, so the
cause is readable without opening or downloading the log.
"""

from __future__ import annotations

import subprocess
import sys
from collections import deque

TAIL = 40


def escape(text: str) -> str:
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    title, *command = argv
    tail: deque[str] = deque(maxlen=TAIL)
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding="utf-8", errors="replace") as process:
        for line in process.stdout:
            sys.stdout.write(line)
            sys.stdout.flush()
            tail.append(line.rstrip("\n"))
    if process.returncode:
        name = escape(title).replace(":", "%3A").replace(",", "%2C")
        message = escape("\n".join(tail) or f"Exited with {process.returncode} and no output.")
        print(f"::error title={name}::{message}")
    return process.returncode


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main(sys.argv[1:]))
