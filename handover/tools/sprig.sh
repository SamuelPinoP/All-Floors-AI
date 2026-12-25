#!/bin/bash
cd /work/all-floors-ai/frontend; cp /work/render/sprig.entry.ts src/_sprig.entry.ts; node_modules/.bin/esbuild src/_sprig.entry.ts --bundle --platform=node --format=cjs --outfile=/work/render/sprig.cjs --log-level=error; rm src/_sprig.entry.ts
cd /work/render; timeout 100 node sprig.mjs $1 2>&1 | tail -12; python3 sheet.py out/f/$1.jpg 2 out/f/$1-0.png out/f/$1-1.png
