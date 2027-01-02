#!/bin/bash
# bundle.sh <repo> <out.cjs>
cd "$1/frontend" && node_modules/.bin/esbuild src/viewport/SceneView.ts --bundle --platform=node --format=cjs --outfile="$2" --log-level=warning
