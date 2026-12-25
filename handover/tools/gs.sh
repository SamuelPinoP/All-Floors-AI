#!/bin/bash
# gs.sh <bundle> <name> <scene> <mode> ... : grass close-ups, all at once (env ONLY, WX, DIM)
b=$1; n=$2; s=$3; shift 3; rm -f out/n/$n[0-9]*; i=0
for m in "$@"; do i=$((i+1)); (Q=${Q:-high} ALONE=1 timeout 110 node shot.mjs /work/render/$b.cjs out/n/$n$i $s $m ${DIM:-960x600} > out/n/$n$i.log 2>&1) & done; wait
grep -h -A12 "rror" out/n/$n*.log | cut -c1-400 | head -40; tail -qn1 out/n/$n*.log | cut -c1-200; ls out/n | grep "^$n.*png"
