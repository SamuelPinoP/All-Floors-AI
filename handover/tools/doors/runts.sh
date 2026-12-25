#!/bin/bash
# runts.sh file.ts args : bundle a script against the studio's viewport (REPO) and run it
R=${REPO:-/work/all-floors-ai}; f=$1; shift; o=/work/render/_$(basename $f .ts)$$.cjs
$R/frontend/node_modules/.bin/esbuild $f --bundle --platform=node --format=cjs --outfile=$o --log-level=warning --alias:@v=$R/frontend/src/viewport --alias:three=$R/frontend/node_modules/three && node $o "$@"; rm -f $o
