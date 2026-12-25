#!/bin/bash
# backend.sh <repo> <dataDir> <port>
cd "$1" && P2W_DATA_DIR="$2" P2W_MODEL_PATH="$2/none" P2W_LLAMA_SERVER="$2/none.exe" P2W_LLAMA_PORT=8791 P2W_AUTO_START_MODEL=0 exec .venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port "$3"
