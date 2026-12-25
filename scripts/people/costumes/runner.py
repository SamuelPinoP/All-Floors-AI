import sys; from pathlib import Path; sys.path.insert(0,str(Path(__file__).parent)); from wear import *
b=Body("runner"); m=Maker(b); J=b.j; y=b.y; W=J["spine"][1]+0.02; neck=J["neck"][1]
SAND=dict(color="#8c7146",kind="cloth",scale=10,bump=.8); RUST=dict(color="#7c3420",kind="cloth",scale=9,bump=.9); TEAL=dict(color="#1c4f52",kind="cloth",scale=12,bump=.7); BR=dict(color="#4a2e1d",kind="leather"); BRASS=dict(color="#b88a45",kind="metal"); BONE=dict(color="#d9cdb2",kind="cloth",scale=14)
bodice(m,SAND,RUST,W,neck-0.01,sleeve=0.42,off=0.010,flare=0.020,rim=0.005,folds=0.09)
skirt(m,SAND,RUST,W,0.62,0.18,math.pi*1.02,flare=0.12,folds=9,frames=40,N=90,R=30,bend=1.0); skirt(m,SAND,RUST,W,0.62,math.pi*0.98,2*math.pi+0.28,flare=0.12,folds=9,frames=40,N=90,R=30,bend=1.0,off=0.026,phase=1.4)
# The wrap over the chest.
for g,r in ((0.022,0.009),): m.tube(even(onto(m,[( -0.085+0.20*t,neck-0.03-(neck-W-0.03)*t) for t in np.linspace(0,1,40)],g)),r,RUST,flat=0.5)
m.tube(even(onto(m,[( 0.10-0.24*t,neck-0.02-(neck-W+0.01)*t) for t in np.linspace(0,1,40)],0.024)),0.019,BR,flat=0.22,up=np.tile([0,0.15,1.0],(40,1)))
for s in (-1,1): front(m,[(s*(0.115-0.02*t),neck-0.12-(neck-W-0.18)*t) for t in np.linspace(0,1,22)],SAND,0.0155)
m.on='trunk'
for h,w,o_,c in ((0.0,0.05,0.034,RUST),(0.04,0.045,0.028,RUST),(-0.035,0.045,0.030,RUST),(0.005,0.022,0.046,BR)): at=m.band(W+0.01+h,o_,w,c,tilt=0.008*(h!=0))
k=np.argmax(at[:,2]-np.abs(at[:,0]-0.05)*3); m.box(at[k]+[0,0,0.01],(0.05,0.05,0.012),(0,0,1),BRASS,0.02)
# Tails of the sash.
for x0,L in ((-0.09,0.40),(-0.045,0.52)):
    P=np.zeros((34,10,3)); q=at[np.argmin(np.abs(at[:,0]-x0)+(at[:,2]<0))]
    for i in range(34): P[i]=np.stack([q[0]+np.linspace(-0.03,0.03,10)*(1+0.5*i/33),np.full(10,q[1]-L*i/33),q[2]+0.012+0.006*np.sin(np.linspace(0,6,10))],1)
    o=m.grid("tail",P[:, ::-1],False); pin=np.zeros(340); pin[:20]=1; o=m.cloth(o,pin,frames=30,stiff=10,bend=0.4); m.add(o,RUST,thick=0.002,sub=1)
m.on='all'; drape(m,TEAL,BRASS,neck,1.5,2*math.pi-1.5,lambda a:0.78+0.12*math.cos(a-math.pi),inner=0.09,folds=11,depth=0.04,frames=64,gap=0.024)
# A scarf in heavy folds.
scarf(m,TEAL,neck,fat=0.041,reach=0.094,rise=0.010)
for L in "LR": wrap(m,J["fore"+L]*0.7+J["hand"+L]*0.3,J["fore"+L]*0.06+J["hand"+L]*0.94,0.03,7,BONE,wide=0.013); wrap(m,J["shin"+L]*0.82+J["foot"+L]*0.18,J["shin"+L]*0.1+J["foot"+L]*0.9,0.045,9,BONE,wide=0.022,gap=0.006)
boots(m,BR,dict(color="#1a120d",kind="leather"),None,top=0.17)
m.on='trunk'; at=m.band(W-0.05,0.05,0.026,BR,tilt=-0.03); k=np.argmin(np.abs(at[:,0]+0.17)+(at[:,2]<0)); m.box(at[k]+[-0.03,-0.06,0.0],(0.07,0.09,0.045),(-1,0,0.4),BR,0.012); m.box(at[k]+[-0.055,-0.045,0.01],(0.02,0.02,0.008),(-1,0,0.4),BRASS)
m.on='chest'; m.rigid=np.array([0,neck-0.12,-0.12])
# A staff on the back.
A=np.array([-0.27,0.80,-0.23]); B=np.array([0.36,1.98,-0.20]); L=[A+(B-A)*t for t in np.linspace(0,1,20)]; m.tube(L,0.013,BR); 
for t in (0.03,0.97,0.5): m.tube([A+(B-A)*(t+d) for d in np.linspace(-0.025,0.025,6)],0.018,BRASS)
m.save()
