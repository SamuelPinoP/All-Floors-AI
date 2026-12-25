"""Run the backend tests on every processor core.

The terrain engine is pure Python, so one pytest process uses one core and the
suite takes minutes. This runs each test file in a pytest process of its own,
several at a time, and prints one total. It runs the same tests as plain
`pytest`: any extra arguments go to every process.

Usage (from the repository root):
    python scripts/run_backend_tests.py [--jobs N] [pytest arguments]
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1] / "backend"
FILE_TIMEOUT_S = 600
COUNT = re.compile(r"(\d+) (passed|failed|skipped|errors?|xfailed|xpassed)\b")


def run_file(path: Path, extra: list[str]) -> tuple[int, str, float]:
    started = time.perf_counter()
    try:
        done = subprocess.run(
            [sys.executable, "-m", "pytest", "-p", "no:cacheprovider", "-ra", str(path.relative_to(BACKEND)), *extra],
            cwd=BACKEND, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", timeout=FILE_TIMEOUT_S,
        )
        code, output = done.returncode, done.stdout
    except subprocess.TimeoutExpired as exc:
        partial = exc.stdout or b""
        text = partial.decode("utf-8", errors="replace") if isinstance(partial, bytes) else partial
        code, output = 1, f"{text}\n{path.name} was still running after {FILE_TIMEOUT_S} s and was stopped."
    return code, output, time.perf_counter() - started


def totals(output: str) -> dict[str, int]:
    """The counts in pytest's last line, such as "34 passed, 1 skipped in 5.12s"."""
    last = output.strip().splitlines()[-1] if output.strip() else ""
    return {("error" if word.startswith("error") else word): int(count) for count, word in COUNT.findall(last)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--jobs", type=int, default=os.cpu_count() or 2, help="Test files to run at once.")
    args, extra = parser.parse_known_args()

    # Biggest files first, so a long one doesn't start last.
    files = sorted((BACKEND / "tests").glob("test_*.py"), key=lambda path: path.stat().st_size, reverse=True)
    if not files:
        print("No test files found.", file=sys.stderr)
        return 1
    started = time.perf_counter()
    counts: dict[str, int] = {}
    times: list[tuple[float, str]] = []
    failed: list[str] = []
    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        running = {pool.submit(run_file, path, extra): path for path in files}
        for future in as_completed(running):
            path = running[future]
            code, output, seconds = future.result()
            times.append((seconds, path.name))
            for word, count in totals(output).items():
                counts[word] = counts.get(word, 0) + count
            # Pytest exits 5 when a file holds no tests: that is a mistake here, not a pass.
            if code != 0:
                failed.append(path.name)
                print(f"\n=== {path.name} failed (exit code {code})\n{output}", flush=True)

    print("Slowest files: " + ", ".join(f"{name} {seconds:.0f} s" for seconds, name in sorted(times, reverse=True)[:5]))
    ordered = sorted(counts.items(), key=lambda item: item[0] != "passed")
    summary = ", ".join(f"{count} {word}" for word, count in ordered)
    print(f"{summary} in {time.perf_counter() - started:.1f} s ({len(files)} files, {args.jobs} at a time)")
    if failed:
        print(f"Failed: {', '.join(sorted(failed))}")
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title=Backend tests failed::{', '.join(sorted(failed))}")
    return 1 if failed else 0


if __name__ == "__main__":
    # A Windows console uses cp1252; a failure's output must not crash the report.
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main())
