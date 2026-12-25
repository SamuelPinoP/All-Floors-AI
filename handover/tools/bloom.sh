#!/bin/bash
# bloom.sh <name> <angle_away_eye_aim_x> ... : the flowers of a meadow, alone
cd /work/all-floors-ai/frontend; cp /work/render/bloom.entry.ts src/_bloom.entry.ts; node_modules/.bin/esbuild src/_bloom.entry.ts --bundle --platform=node --format=cjs --outfile=/work/render/bloom.cjs --log-level=error; rm src/_bloom.entry.ts
cd /work/render; n=$1; shift; i=0; f=""; for v in "$@"; do i=$((i+1)); WH=${WH:-900x520} timeout 60 node bloom.mjs $n$i $v 2>&1 | tail -6; f="$f out/f/$n$i.png"; done; python3 sheet.py out/f/$n.jpg ${COLS:-1} $f
