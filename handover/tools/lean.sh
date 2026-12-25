#!/bin/bash
# lean.sh <repo> <out.cjs> : the real viewport without clouds, mist and bounced light, so close-ups take seconds
cd /work/render; ./bundle.sh $1 $2 2>/dev/null
python3 - $2 <<'P'
import re,sys
s=open(sys.argv[1]).read()
i=s.index("  high: { pixelRatio"); j=s.index("\n",i); l=s[i:j]
k=re.sub(r"clouds: \{[^}]*\}","clouds: null",l); k=re.sub(r"bounce: \{[^}]*\}","bounce: null",k); k=re.sub(r"airSteps: \d+","airSteps: 0",k); k=re.sub(r"pixelRatio: [\d.]+","pixelRatio: 1",k); k=re.sub(r"sceneryTrees: \d+","sceneryTrees: 300",k)
s=s[:i]+k+s[j:]; open(sys.argv[1],"w").write(s); print(k[:260])
P
