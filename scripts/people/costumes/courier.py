import sys; from pathlib import Path; sys.path.insert(0,str(Path(__file__).parent)); from wear import *
b=Body("courier"); m=Maker(b); J=b.j; y=b.y; W=J["spine"][1]+0.05; neck=J["neck"][1]
YEL=dict(color="#d99a3a",kind="cloth"); RED=dict(color="#b8463c",kind="cloth"); CRM=dict(color="#d9cfbd",kind="cloth"); IND=dict(color="#3b3f52",kind="cloth"); BR=dict(color="#7a4a2e",kind="leather"); HAIR=dict(color="#2a8285",kind="hair"); GOLD=dict(color="#e8c05a",kind="metal"); BOOT=dict(color="#5a3328",kind="leather")
bodice(m,CRM,RED,W-0.03,neck,sleeve=0.40,off=0.022,flare=0.05,rim=0.006,front=lambda q:0.02+0.05*smooth(neck-0.2,neck,q))
# Wide sleeves, like a coat cut for running.
for L in "LR":
    A,B=J["fore"+L]*0.75+J["arm"+L]*0.25,J["fore"+L]*0.25+J["hand"+L]*0.75; u=(B-A)/np.linalg.norm(B-A); s=np.cross(u,[0,0,1.0]); s/=np.linalg.norm(s); t=np.cross(u,s); a=np.arange(40)/40*2*math.pi; rows=[]
    for i in range(16): f=i/15; r=0.062+0.05*f; rows.append(np.stack([A+(B-A)*f+s*math.cos(x)*r+t*math.sin(x)*r+np.array([0,-0.05*f*(0.5+0.5*math.sin(x*1.0)),0]) for x in a]))
    o=m.grid("sleeve",np.array(rows),True); m.add(o,YEL,thick=0.005,sub=1); m.rims(o,0.006,RED)
skirt(m,IND,YEL,W,0.70,0,2*math.pi,flare=0.09,folds=16,depth=0.07,off=0.022,frames=36,closed=True,pleat=True,N=192,R=26,rim=0.005,stiff=22,bend=4)
m.on="trunk"; at=m.band(W+0.005,0.036,0.085,RED); at=m.band(W+0.005,0.046,0.022,GOLD)
# The knot at the back.
k=at[np.argmin(at[:,2]+np.abs(at[:,0]))]
for s in (-1,1): m.tube([k+np.array([s*0.11*math.sin(t*math.pi)*1.0+0*t,0.05*math.sin(t*math.pi*2)*1.0,-0.02-0.03*math.sin(t*math.pi)]) for t in np.linspace(0,1,20)],0.024,RED,flat=0.35); m.tube([k+np.array([s*(0.02+0.07*t),-0.42*t,-0.025-0.05*math.sin(t*2)]) for t in np.linspace(0,1,20)],0.028,RED,flat=0.18,taper=np.linspace(0.6,1.3,20))
scarf(m,RED,neck,fat=0.040,reach=0.088,rise=0.008,seed=1.0)
m.on="chest"
for s,l in ((1,0.62),(0.4,0.5)): m.tube([np.array([0.05*s-0.02,neck+0.02,J["neck"][2]-0.10])+np.array([0.10*s*t+0.03*math.sin(t*6),-l*t*0.75,-0.10*math.sin(t*2.6)-0.22*t]) for t in np.linspace(0,1,26)],0.045,RED,flat=0.12,taper=np.linspace(0.7,1.2,26))
# A satchel across the body.
S=onto(m,[(-0.10+0.26*t,neck-0.03-(neck-W+0.06)*t) for t in np.linspace(0,1,44)],0.036); m.tube(even(S),0.017,BR,flat=0.22,up=np.tile([0,0.15,1.0],(len(S),1)))
m.on="trunk"; e=np.array([0.215,W-0.13,0.03]); m.box(e,(0.17,0.13,0.06),(1,0,0.25),BR,0.02); m.box(e+[0.012,0.025,0.003],(0.176,0.085,0.062),(1,0,0.25),dict(color="#8f5a38",kind="leather"),0.018); m.box(e+[0.046,-0.012,0.012],(0.022,0.03,0.008),(1,0,0.25),GOLD,0.004); m.on="all"
boots(m,BOOT,dict(color="#f4ead8",kind="leather"),YEL,top=0.34,off=0.022,rim=0.007); gloves(m,BR,at=0.93)
e=J["eyeL"]
for s in (-1,1): decal(m,s*(abs(e[0])+0.0025),e[1]-0.004,0.056,0.056,"eye",mirror=s<0)
h=b.p[np.isin(np.arange(len(b.p)),b.used)&(np.abs(b.p[:,0])<0.004)&(y<e[1]-0.02)&(y>neck+0.02)&(b.p[:,2]>J["head"][2]+0.03)]; chin=h[h[:,1]<e[1]-0.03][:,1].min()
decal(m,0,chin+(e[1]-chin)*0.36,0.046,0.040,"mouth",out=0.002)
rg=np.random.default_rng(8); L=[]
for i,a in enumerate(np.linspace(0.62,2*math.pi-0.62,21)): L.append((a+rg.uniform(-.05,.05),0.0,0.33+0.03*rg.random()+0.03*(i%2),0.030,1.1))
for i,a in enumerate(np.linspace(0.5,2*math.pi-0.5,17)): L.append((a+rg.uniform(-.06,.06),1.0,0.28+0.04*rg.random(),0.026,0.9))
for a,l,w in ((-0.66,0.002,0.019),(-0.44,0.020,0.019),(-0.22,0.030,0.019),(-0.02,0.022,0.018),(0.20,0.034,0.019),(0.42,0.018,0.018),(0.66,-0.004,0.019)): L.append((a,1.2,l,w,0.2))
L+= [(0.78,1.3,0.42,0.016,0.5),(-0.80,1.3,0.43,0.016,0.5)]
locks(m,HAIR,L)
m.save()
