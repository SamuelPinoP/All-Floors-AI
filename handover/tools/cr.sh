#!/bin/bash
# cr.sh <name> index:angle:dist ... : cars close up
cd /work/render; n=$1; shift; mkdir -p out/r/$n; ./bundle.sh ${REPO:-/work/wt-props} /work/render/$n.cjs; i=0
for j in "$@"; do i=$((i+1)); IFS=: read k a d <<< "$j"; (N=$k Q=medium timeout 100 node shot.mjs /work/render/$n.cjs out/r/$n/$i cars ob_vehicle_${a}_${d}_0.75_0.4 900x560 > out/r/$n/$i.log 2>&1) & done; wait
grep -h -A5 "Error" out/r/$n/*.log | cut -c1-200 | head; python3 sheet.py out/r/$n.jpg 2 $(ls -v out/r/$n/*.png)
