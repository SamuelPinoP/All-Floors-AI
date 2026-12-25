#!/bin/bash
# phb.sh : ph.cjs from the main clone, patched so a photo is small and medium quality
cd /work/render; ./bundle.sh /work/all-floors-ai /work/render/ph0.cjs 2>/dev/null; python3 - <<'P'
s=open('/work/render/ph0.cjs').read()
i=s.index("function photoSize("); j=s.index("{",i)+1; s=s[:j]+"\n  if (globalThis.__size) return globalThis.__size;"+s[j:]
assert s.count('still2 ? quality("ultra")')==1; s=s.replace('still2 ? quality("ultra")','still2 ? quality("medium")').replace("const cover = pictureOf(canvas)","const cover = null")
open('/work/render/ph.cjs','w').write(s)
P
