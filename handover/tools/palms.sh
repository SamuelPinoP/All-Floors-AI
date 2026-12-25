cd /work/render
(LEAF='#5a8038' WH=900x560 timeout 60 node tree.mjs pm1 palm 0,3 20_17_1.7_7 0 7 &
LEAF='#5a8038' WH=900x560 timeout 60 node tree.mjs pm2 palm 0,1,2,3,4 20_24_1.7_7 1 6 &
LEAF='#5a8038' WH=900x560 timeout 60 node tree.mjs pm3 palm 0,1,2,3,4 20_24_1.7_7 2 6 &
LEAF='#5a8038' WH=900x560 timeout 60 node tree.mjs pm4 palm 0,3 20_5.5_9_10.4 0 6 & wait)
python3 sheet.py out/f/pm.jpg 2 out/f/pm1.png out/f/pm2.png out/f/pm3.png out/f/pm4.png
