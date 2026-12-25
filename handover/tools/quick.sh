#!/bin/bash
# quick.sh <bundle> <name> scene:cam[:WxH[:hour]]... : two at a time, small, stops as soon as each picture is written
cd /work/render; b=$1; n=$2; shift 2; rm -f out/s/$n-*.png out/s/$n.ok; i=0
one(){  IFS=: read scene cam dim hour <<< "$1"; KIND=cam HOUR=$hour Q=${Q:-medium} timeout 240 node sshot.mjs $b out/s/$n-$2 $scene x "$cam" ${dim:-560x350} 1 $n$2 > out/s/$n-$2.log 2>&1 & p=$!; for k in $(seq 1 960); do ls out/s/$n-$2-*.png >/dev/null 2>&1 && { sleep 0.4; kill $p 2>/dev/null; break; }; kill -0 $p 2>/dev/null || break; sleep 0.25; done; wait $p 2>/dev/null; rm -f _ss_$n$2.mjs; }
for job in "$@"; do i=$((i+1)); one "$job" $i & [ $((i%${PAR:-3})) = 0 ] && wait; done; wait
python3 sheet.py out/s/$n.jpg ${COLS:-2} $(ls out/s/$n-*.png)
