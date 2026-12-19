"""Stage the optional local model downloads without installing or activating them."""

from __future__ import annotations

import argparse
import re
import urllib.request
from collections.abc import Callable
from pathlib import Path

LLAMA_RELEASE = "https://github.com/ggml-org/llama.cpp/releases/download/b13171"
MODEL_RELEASE = "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main"
FILES = (
    (f"{LLAMA_RELEASE}/llama-b13171-bin-win-cuda-12.4-x64.zip", "llama-cuda.zip"),
    (f"{LLAMA_RELEASE}/cudart-llama-bin-win-cuda-12.4-x64.zip", "cudart.zip"),
    (f"{MODEL_RELEASE}/Qwen3VL-8B-Instruct-Q4_K_M.gguf", "Qwen3VL-8B-Instruct-Q4_K_M.gguf"),
    (f"{MODEL_RELEASE}/mmproj-Qwen3VL-8B-Instruct-F16.gguf", "mmproj-Qwen3VL-8B-Instruct-F16.gguf"),
)
CHUNK = 1024 * 1024


def stage(
    url: str,
    target: Path,
    progress: Callable[[tuple[int, int | None]], None],
    open_url=urllib.request.urlopen,
) -> None:
    """Resume into a partial file, then leave the completed download in staging."""
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    offset = partial.stat().st_size if partial.exists() else 0
    headers = {"Range": f"bytes={offset}-"} if offset else {}
    request = urllib.request.Request(url, headers=headers)
    with open_url(request, timeout=60) as response:
        length = response.headers.get("Content-Length")
        remaining = int(length) if length is not None else None
        total = offset + remaining if remaining is not None else None
        if offset:
            match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", response.headers.get("Content-Range", ""))
            if response.status != 206 or not match or int(match[1]) != offset:
                raise OSError("The server could not resume this download. The partial file was kept.")
            end, total = int(match[2]), int(match[3])
            if end < offset or end >= total or (remaining is not None and end - offset + 1 != remaining):
                raise OSError("The server returned an incomplete resume range.")
        elif response.status != 200:
            raise OSError(f"Unexpected download response: {response.status}")
        done = offset
        with partial.open("ab" if offset else "wb") as output:
            progress((done, total))
            while chunk := response.read(CHUNK):
                output.write(chunk)
                done += len(chunk)
                progress((done, total))
        if total is not None and done != total:
            raise OSError("The download ended early. The partial file was kept.")
    partial.rename(target)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / ".runtime" / "model-staging")
    args = parser.parse_args()
    for url, name in FILES:
        target = args.output / (name + ".download")
        print(f"Staging {name}", flush=True)
        last = -1

        def report(value: tuple[int, int | None]) -> None:
            nonlocal last
            done, total = value
            bucket = done // (64 * CHUNK)
            if bucket != last or done == total:
                print(f"  {done // CHUNK} MiB" + (f" / {total // CHUNK} MiB" if total else ""), flush=True)
                last = bucket

        try:
            stage(url, target, report)
        except (OSError, ValueError) as error:
            parser.exit(1, f"Download stopped: {error}\nRun again to resume the partial file.\n")
    print("Downloads are staged. They have not been installed or activated.")


if __name__ == "__main__":
    main()
