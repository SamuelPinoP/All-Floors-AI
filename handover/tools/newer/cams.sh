#!/bin/bash
# cams.sh <bundle> <name> scene:x_z_h_tx_tz_th[:WxH[:hour]]... : free cameras, h metres above the ground (env Q COLS MODE)
cd $LAB/render; mkdir -p out/s; b=$1; n=$2; shift 2; rm -f out/s/$n-*.png; i=0
for job in "$@"; do i=$((i+1)); IFS=: read scene cam dim hour <<< "$job"; (KIND=cam HOUR=$hour Q=${Q:-medium} timeout ${T:-160} node sshot.mjs $b out/s/$n-$i $scene x "$cam" ${dim:-800x500} 1 $n$i > out/s/$n-$i.log 2>&1; rm -f _ss_$n$i.mjs) & done; wait
grep -h -A4 "ERROR\|Error" out/s/$n-*.log | cut -c1-240 | head -12
python3 sheet.py out/s/$n.jpg ${COLS:-2} $(ls out/s/$n-*.png)
