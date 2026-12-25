#!/bin/bash
# rk.sh <name> scene:mode,mode[:WxH] ... : draw scenes at once, one process each, then a sheet (env Q COLS)
cd /work/render; n=$1; shift; mkdir -p out/r/$n; ./bundle.sh ${REPO:-/work/all-floors-ai} /work/render/$n.cjs; i=0
for j in "$@"; do i=$((i+1)); IFS=: read s m d <<< "$j"; (Q=${Q:-medium} timeout 200 node shot.mjs /work/render/$n.cjs out/r/$n/$i $s $m ${d:-800x500} > out/r/$n/$i.log 2>&1) & done; wait
grep -h -A5 "Error\|ERROR" out/r/$n/*.log | cut -c1-300 | head; python3 sheet.py out/r/$n.jpg ${COLS:-2} $(ls -v out/r/$n/*.png)
