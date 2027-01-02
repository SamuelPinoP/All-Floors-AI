import sys
from PIL import Image
out,cols,*fs=sys.argv[1:]; cols=int(cols); W,H=Image.open(fs[0]).size
ims=[Image.open(f).convert("RGB") for f in fs]
rows=(len(ims)+cols-1)//cols; s=Image.new("RGB",(W*cols,H*rows))
for i,im in enumerate(ims):
    im.thumbnail((W,H)); s.paste(im,((i%cols)*W,(i//cols)*H))
s.thumbnail((2000,2400)); s.save(out)
