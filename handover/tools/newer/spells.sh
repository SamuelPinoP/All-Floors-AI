#!/bin/bash
# spells.sh "<spec>_<seconds>" ... : one cast each, in worlds of their own, three at a time
cd $LAB/render
for j in "$@"; do i=${j%%_*}; echo "$i $j"; done | xargs -P 2 -L 1 bash -c 'REST=3 SPECS=${SPECS:-previews/stone.json} Q=${Q:-medium} timeout 420 node spshot.mjs $LAB/render/s411.cjs out/sp/st$1 spell sp_$1 ${DIM:-640x400} > out/sp/st$1.log 2>&1; mv out/sp/st$1-spell-sp_$1.png out/sp/st$1.png'
