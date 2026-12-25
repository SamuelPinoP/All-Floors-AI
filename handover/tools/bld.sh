#!/bin/bash
# bld.sh <name> : bundle and render a fixed set of close-ups, 6 in parallel
cd /work/render; ./bundle.sh /work/all-floors-ai /work/render/bld.cjs 2>&1 | grep -i "error"
n=$1; shift
export ONLY=building Q=${Q:-medium}
for job in "$@"; do IFS=: read scene ids ang dist dim <<< "$job"; (cp bshot.mjs _b_$scene$ids.mjs; sed -i "s/_bshot.mjs/_bs_${scene}_${ids//,/_}.mjs/g" _b_$scene$ids.mjs; timeout 100 node _b_$scene$ids.mjs /work/render/bld.cjs out/b/$n $scene $ids "${ang:-30}" ${dim:-800x560} ${dist:-1.5} > out/b/$n-$scene-$ids.log 2>&1; rm -f _b_$scene$ids.mjs _bs_${scene}_${ids//,/_}.mjs) & done; wait
grep -h -A3 "ERROR" out/b/$n-*.log | head -5
python3 sheet.py out/b/$n.jpg ${COLS:-3} $(ls out/b/$n-*.png)
