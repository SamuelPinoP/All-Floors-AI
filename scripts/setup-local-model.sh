#!/usr/bin/env bash
# All Floors AI - local model runtime setup (Windows / Git Bash)
# Downloads llama.cpp (CUDA 12.4 build) and the Qwen3-VL 8B Instruct Q4_K_M model.
# All files stay inside .runtime/ (gitignored). Nothing is installed system-wide.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME="$ROOT/.runtime"
LLAMA_DIR="$RUNTIME/llama"
MODEL_DIR="$RUNTIME/models"
TMP="$RUNTIME/tmp"
BUILD="${P2W_LLAMA_BUILD:-b13171}"
GH="https://github.com/ggml-org/llama.cpp/releases/download/$BUILD"
HF="https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main"

mkdir -p "$LLAMA_DIR" "$MODEL_DIR" "$TMP" "$RUNTIME/logs"

download() { # url dest label
  local url="$1" dest="$2" label="$3"
  if [ -f "$dest" ] && [ "$(stat -c%s "$dest")" -gt 1000000 ]; then
    echo "[ok] $label already present: $(basename "$dest")"
    return 0
  fi
  echo "[..] downloading $label"
  curl -L --fail --retry 3 --retry-delay 2 -C - -o "$dest" "$url"
  echo "[ok] $label $(du -h "$dest" | cut -f1)"
}

extract_zip() { # zip dest
  python -m zipfile -e "$1" "$2"
}

if [ ! -f "$LLAMA_DIR/llama-server.exe" ]; then
  download "$GH/llama-$BUILD-bin-win-cuda-12.4-x64.zip" "$TMP/llama-cuda.zip" "llama.cpp $BUILD (CUDA 12.4)"
  extract_zip "$TMP/llama-cuda.zip" "$LLAMA_DIR"
  download "$GH/cudart-llama-bin-win-cuda-12.4-x64.zip" "$TMP/cudart.zip" "CUDA runtime DLLs"
  extract_zip "$TMP/cudart.zip" "$LLAMA_DIR"
fi

# Normalise: if the archive nested a folder, lift the binaries to the root.
if [ ! -f "$LLAMA_DIR/llama-server.exe" ]; then
  NESTED="$(find "$LLAMA_DIR" -name llama-server.exe -print -quit)"
  if [ -n "$NESTED" ]; then
    mv "$(dirname "$NESTED")"/* "$LLAMA_DIR"/ 2>/dev/null || true
  fi
fi

download "$HF/Qwen3VL-8B-Instruct-Q4_K_M.gguf" "$MODEL_DIR/Qwen3VL-8B-Instruct-Q4_K_M.gguf" "Qwen3-VL 8B Instruct Q4_K_M (5.0 GB)"
download "$HF/mmproj-Qwen3VL-8B-Instruct-F16.gguf" "$MODEL_DIR/mmproj-Qwen3VL-8B-Instruct-F16.gguf" "Qwen3-VL vision projector (1.2 GB)"

rm -rf "$TMP"
echo
echo "Local runtime ready:"
echo "  server: $LLAMA_DIR/llama-server.exe"
echo "  model : $MODEL_DIR/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
