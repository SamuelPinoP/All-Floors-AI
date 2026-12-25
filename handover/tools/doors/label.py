import sys
from PIL import Image, ImageDraw, ImageFont
# label.py out.jpg cols "text|file" ...
out,cols,*items=sys.argv[1:]; cols=int(cols); ims=[(t.split("|")[0],Image.open(t.split("|")[1]).convert("RGB")) for t in items]; W,H=ims[0][1].size
rows=-(-len(ims)//cols); s=Image.new("RGB",(W*cols+8*(cols-1),H*rows+8*(rows-1)),"white"); d=ImageDraw.Draw(s)
f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",22)
for i,(t,im) in enumerate(ims):
    x,y=(i%cols)*(W+8),(i//cols)*(H+8); s.paste(im,(x,y))
    if t: w=d.textlength(t,font=f); d.rounded_rectangle((x+14,y+14,x+34+w,y+52),8,fill=(20,24,30)); d.text((x+24,y+20),t,font=f,fill="white")
s.save(out,quality=86)
print(s.size)
