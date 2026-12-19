"""Stage the optional local model downloads without installing or activating them."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.model_transfer import CHUNK, stage

LLAMA_RELEASE = "https://github.com/ggml-org/llama.cpp/releases/download/b13171"
MODEL_RELEASE = "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main"
FILES = (
    (f"{LLAMA_RELEASE}/llama-b13171-bin-win-cuda-12.4-x64.zip", "llama-cuda.zip"),
    (f"{LLAMA_RELEASE}/cudart-llama-bin-win-cuda-12.4-x64.zip", "cudart.zip"),
    (f"{MODEL_RELEASE}/Qwen3VL-8B-Instruct-Q4_K_M.gguf", "Qwen3VL-8B-Instruct-Q4_K_M.gguf"),
    (f"{MODEL_RELEASE}/mmproj-Qwen3VL-8B-Instruct-F16.gguf", "mmproj-Qwen3VL-8B-Instruct-F16.gguf"),
)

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
