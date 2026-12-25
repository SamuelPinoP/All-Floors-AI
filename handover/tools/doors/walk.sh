#!/bin/bash
# walk.sh files... : walks through every door of those worlds, in four parts
cd /work/render; R=/work/all-floors-ai/frontend; $R/node_modules/.bin/esbuild walk.ts --bundle --platform=node --format=cjs --outfile=out/walk.cjs --log-level=error --alias:@v=$R/src/viewport --alias:three=$R/node_modules/three || exit 1
for i in 0 1 2 3; do timeout 100 node out/walk.cjs $i 4 "$@" > out/walk$i.txt 2>&1 & done; wait; grep -h doors out/walk?.txt; grep -hv doors out/walk?.txt
