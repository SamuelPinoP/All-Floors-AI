#!/bin/bash
# view.sh <bundle> <tag> <world.json> <cams>: pictures and load times
cd /work/render; Q=${Q:-medium} timeout 110 node looks.mjs $PWD/$1.cjs $PWD/out/d/$2.png $PWD/$3 ${SIZE:-640x360} "$4" > out/d/$2.log 2>&1; echo "$2"; cat out/d/$2.log
