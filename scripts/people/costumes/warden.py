import sys; from pathlib import Path; sys.path.insert(0,str(Path(__file__).parent)); from wear import *
b=Body("warden"); m=Maker(b); J=b.j; y=b.y; W=J["spine"][1]+0.045; neck=J["neck"][1]
NAVY=dict(color="#2f3b30",kind="wool",scale=16,bump=.3); IN=dict(color="#c4b591",kind="cloth"); GOLD=dict(color="#c79a55",kind="metal"); LEA=dict(color="#3a251d",kind="leather"); BLK=dict(color="#17161a",kind="leather"); STEEL=dict(color="#aab2bd",kind="metal")
bodice(m,NAVY,GOLD,W,neck,folds=0.045,bend=1.2)
skirt(m,NAVY,GOLD,W,0.44,0.62,2*math.pi-0.42,flare=0.24,back=0.20,frames=44,seams=(3,40,75,110,146))
for s in (-1,1): front(m,[(s*(0.105-0.035*math.sin(t*math.pi*0.5)),neck-0.09-(neck-W-0.11)*t) for t in np.linspace(0,1,26)],NAVY,0.0215); front(m,[(s*(0.10-0.045*t),neck-0.09-(neck-W-0.11)*t) for t in np.linspace(0,1,26)],NAVY,0.022,back=True)
m.b.sleeves=True
collar(m,NAVY,GOLD,neck,((-0.03,0.024),(0.0,0.016),(0.03,0.018),(0.06,0.026),(0.082,0.036)),0.42)
m.on='trunk'
at=m.band(W+0.005,0.026,0.05,LEA); k=np.argmax(at[:,2]-np.abs(at[:,0])*3); m.box(at[k]+[0,0,0.008],(0.06,0.056,0.010),(0,0,1),GOLD); m.box(at[k]+[0,0,0.012],(0.036,0.032,0.010),(0,0,1),BLK)
at=m.band(W-0.055,0.05,0.028,LEA,tilt=0.045); k=np.argmin(np.abs(at[:,0]-0.17)+(at[:,2]<0)); m.box(at[k]+[0.03,-0.06,0.0],(0.075,0.10,0.045),(1,0,0.5),LEA,0.012); m.box(at[k]+[0.052,-0.05,0.012],(0.022,0.02,0.01),(1,0,0.5),GOLD)
m.on='all'
for q in np.linspace(W+0.075,neck-0.07,5):
    for s in (-1,1):
        h=onto(m,[(s*(0.035+0.030*(q-W)/(neck-W)),q)],0.021); 
        if len(h): m.box(h[0],(0.016,0.016,0.007),(0,0,1),GOLD,0.0045)
drape(m,IN,GOLD,neck,0.32,2.75,lambda a:0.19+0.13*float(smooth(1.1,2.3,a)),folds=7,depth=0.02,gap=0.050,bend=5,stiff=60,frames=36)
S=onto(m,[(x,neck-0.03-0.0*abs(x)) for x in np.linspace(-0.075,0.075,24)],0.03); 
if len(S)>5: m.tube(S+np.array([[0,-0.018*math.cos(i/23*math.pi-math.pi/2),0.01] for i in range(24)])[:len(S)],0.0055,GOLD)
# Two plates on the sword arm.
used=np.isin(np.arange(len(b.p)),b.used)
for i,(u,v,o_) in enumerate(((-0.03,0.17,0.046),(0.13,0.27,0.040))):
    pl=m.shell("plate",used&(b.p[:,0]<0)&(((b.arm>=u)&(b.arm<v))|((i==0)&(np.linalg.norm(b.p-J["armR"],axis=1)<0.085)&(b.p[:,1]>J["armR"][1]-0.01))),o_,relax=10); m.add(pl,STEEL,thick=0.004,sub=1); m.rims(pl,0.005,GOLD)
boots(m,BLK,dict(color="#0d0c0e",kind="leather"),GOLD); gloves(m,LEA)
m.save()
