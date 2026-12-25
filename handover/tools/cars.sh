#!/bin/bash
# cars.sh <name> scene:kind:index:angle:dist[:WxH[:hour]]... close-ups of street things, in parallel (env Q EYE AIM COLS)
cd /work/render; ./bundle.sh /work/all-floors-ai /work/render/bld.cjs 2>&1 | grep -i "error"
n=$1; shift; export Q=${Q:-medium}; mkdir -p out/s; rm -f out/s/$n-*.png; i=0
for job in "$@"; do i=$((i+1)); IFS=: read scene kind idx ang dim hour dist <<< "$job"; (KIND=$kind HOUR=$hour timeout 170 node sshot.mjs /work/render/bld.cjs out/s/$n-$i $scene $idx "${ang:-30}" ${dim:-800x560} ${dist:-1.5} $i > out/s/$n-$i.log 2>&1) & done; wait
grep -h -A3 "ERROR\|Error" out/s/$n-*.log | head -8
python3 sheet.py out/s/$n.jpg ${COLS:-3} $(ls out/s/$n-*.png)
