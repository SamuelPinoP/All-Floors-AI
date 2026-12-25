import json,base64
def crop(src,cx,cz,cells,out,only=None):
    p=json.load(open(f"previews/{src}.json")); t=p["terrain"]; n=t["resolution"]; c=t["size_m"]/(n-1); m=cells+1
    ix=min(n-m,max(0,round((cx+t["size_m"]/2)/c)-cells//2)); iz=min(n-m,max(0,round((cz+t["size_m"]/2)/c)-cells//2))
    pick=lambda a:[a[(iz+z)*n+ix+x] for z in range(m) for x in range(m)]
    ox=(ix+cells/2)*c-t["size_m"]/2; oz=(iz+cells/2)*c-t["size_m"]/2; h=pick(t["heights"])
    t.update(resolution=m,size_m=cells*c,heights=h,min_height_m=min(h),max_height_m=max(h),relief_m=max(h)-min(h))
    for k,v in t["masks"].items():
        if isinstance(v,str): t["masks"][k]=base64.b64encode(bytes(pick(base64.b64decode(v)))).decode()
    half=cells*c/2; objs=[]
    for o in p["objects"]:
        x,y,z=o["position"]
        if abs(x-ox)<half-3 and abs(z-oz)<half-3 and o["kind"]=="tree": o["position"]=[x-ox,y,z-oz]; objs.append(o)
    p.update(objects=objs,roads=[],paths=[],rivers=[]); p["water"]["visible"]=False; p["landmark"]=None
    json.dump(p,open(f"previews/{out}.json","w")); print(out,len(objs),[(round(o["position"][0]),round(o["position"][2]),o["size"][1]) for o in objs[:12]])
crop("village",89.8,-13.9,32,"gv"); crop("alpine",-174.6,300,32,"ga"); crop("coastal",0,0,32,"gc")
