#!/bin/bash
# treeb.sh : bundle the forest alone for tree.mjs (seconds instead of minutes)
cd /work/all-floors-ai/frontend; sed 's|"./viewport|"./viewport|' /work/render/tree.entry.ts > src/_tree.entry.ts; node_modules/.bin/esbuild src/_tree.entry.ts --bundle --platform=node --format=cjs --outfile=/work/render/tree.cjs --log-level=error; rm src/_tree.entry.ts
