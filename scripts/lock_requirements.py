"""Lock the exact packages the Windows app ships with.

`backend/requirements.txt` says which versions the app works with, as ranges.
The packaged app must be the same every time it's built, so this writes the
newest matching set, with the checksum of each file, to
`backend/requirements.lock.txt`. `scripts/build_portable.py` installs exactly
that, and pip refuses a file whose checksum differs.

Run it after changing `requirements.txt`, on any system. It only asks PyPI for
versions; it installs nothing.

Usage: python scripts/lock_requirements.py
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REQUIREMENTS = ROOT / "backend" / "requirements.txt"
LOCK = ROOT / "backend" / "requirements.lock.txt"
PYTHON = "3.14"  # the version build_portable.py embeds
# pip picks conditional dependencies for the system it runs on, not for the
# target. These are the ones Windows adds (click needs colorama there).
WINDOWS_ONLY = ("colorama>=0.4.6,<1",)
HEADER = """\
# The exact packages in the Windows app, with their checksums. Made by
# scripts/lock_requirements.py from requirements.txt: change that file, then run it.
"""


def resolve() -> list[tuple[str, str, str]]:
    with tempfile.TemporaryDirectory(prefix="all-floors-lock-") as temporary:
        report = Path(temporary) / "report.json"
        subprocess.run([
            sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check",
            "--dry-run", "--ignore-installed", "--report", str(report), "--only-binary=:all:",
            "--platform", "win_amd64", "--implementation", "cp", "--python-version", PYTHON,
            "--target", str(Path(temporary) / "unused"), "-r", str(REQUIREMENTS), *WINDOWS_ONLY,
        ], check=True)
        found = json.loads(report.read_text(encoding="utf-8"))["install"]
    return sorted(
        (item["metadata"]["name"].lower().replace("_", "-"), item["metadata"]["version"],
         item["download_info"]["archive_info"]["hashes"]["sha256"])
        for item in found
    )


def main() -> int:
    packages = resolve()
    lines = [f"{name}=={version} \\\n    --hash=sha256:{digest}\n" for name, version, digest in packages]
    LOCK.write_text(HEADER + "".join(lines), encoding="utf-8", newline="\n")
    print(f"Locked {len(packages)} packages in {LOCK.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
