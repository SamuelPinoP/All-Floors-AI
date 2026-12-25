#!/bin/bash
# bn.sh : bundle the bounce branch with bounce on at medium quality
cd /work/render; ./bundle.sh /work/all-floors-ai /work/render/bn.cjs 2>/dev/null
python3 - <<'P'
import re
s=open('/work/render/bn.cjs').read()
m=re.search(r"medium: \{.*?bounce: null",s,re.S)
open('/work/render/bn.cjs','w').write(s[:m.start()]+m.group(0).replace("bounce: null","bounce: { cells: [112, 48], rays: 48 }")+s[m.end():])
P
