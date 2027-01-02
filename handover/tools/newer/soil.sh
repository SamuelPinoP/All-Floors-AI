#!/bin/bash
# soil.sh <name> <layer_metresShown_tileMetres[_x_y],...>: ground surfaces in low light, seen from above (SIZE=1024)
cd $LAB/render; F=$REPO/frontend; mkdir -p out/soil
NODE_PATH=$F/node_modules $F/node_modules/.bin/esbuild soil.entry.ts --bundle --platform=node --format=cjs --outfile=$PWD/soil.cjs --log-level=error --alias:three=$F/node_modules/three/build/three.module.js 2>/dev/null || NODE_PATH=$F/node_modules $F/node_modules/.bin/esbuild soil.entry.ts --bundle --platform=node --format=cjs --outfile=$PWD/soil.cjs --log-level=error
SPECS=previews/fcrate.json timeout -s KILL 100 node soil.mjs $PWD/soil.cjs out/soil/$1 $2 x ${3:-560x420} 2>&1 | tail -5
