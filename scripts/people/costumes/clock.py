import sys; from pathlib import Path; sys.path.insert(0,str(Path(__file__).parent)); from wear import *
b=Body("clock"); m=Maker(b); J=b.j; y=b.y; W=J["spine"][1]+0.045; neck=J["neck"][1]
WINE=dict(color="#4a1f2b",kind="wool",scale=15,bump=.3); VEST=dict(color="#2f4a3c",kind="cloth",scale=7,bump=.9); GOLD=dict(color="#cda05a",kind="metal"); BLK=dict(color="#1a1719",kind="leather"); SILK=dict(color="#d8cfb8",kind="cloth"); FELT=dict(color="#241d22",kind="wool",scale=20,bump=.25)
used=np.isin(np.arange(len(b.p)),b.used)
# Waistcoat, then a frock coat open in front.
ve=bodice(m,VEST,GOLD,W-0.10,neck-0.02,sleeve=-1,off=0.012,rim=0.0025,extra=(b.arm<0)&(np.abs(b.p[:,0])<0.125)&((b.p[:,2]<J["spine"][2])|(y<neck-0.11+0.9*np.abs(b.p[:,0]))))
for q in np.linspace(W-0.06,neck-0.14,7):
    h=onto(m,[(0.0,q)],0.017)
    if len(h): m.box(h[0]+np.array([0,0,0.006]),(0.013,0.013,0.006),(0,0,1),GOLD,0.004)
m.slim=0.5; bodice(m,WINE,None,W,neck+0.002,off=0.030,flare=0.008,front=lambda q:0.030+0.0*q)
skirt(m,WINE,None,W,0.50,0.62,2*math.pi-0.62,flare=0.16,folds=9,depth=0.03,off=0.034,back=0.06,frames=44,seams=(4,45,75,105,145))
m.b.sleeves=True
# Lapels and collar turned over.
for s in (-1,1):
    P=[]; 
    for t in np.linspace(0,1,22):
        yy=neck+0.03-(neck-W-0.07)*t; wide=0.082*math.sin(min(1,t*1.25+0.25)*math.pi)**0.7 if t<0.96 else 0.01; x0=0.038+0.016*t; row=onto(m,[(s*(x0+wide*u),yy) for u in np.linspace(0,1,7)],0.043); 
        if len(row)==7: P.append(row+np.array([0,0,0.004]))
    if len(P)>6:
        P=np.array(P); P=P if s<0 else P[:,::-1]
        for _ in range(4): P[1:-1]=P[1:-1]*0.5+0.25*(P[:-2]+P[2:])
        o=m.grid("lapel",P[::-1] if True else P,False); m.on="chest"; m.add(o,dict(color="#2c1219",kind="wool",scale=15,bump=.3),thick=0.004,sub=1); m.rims(o,0.0022,GOLD); m.on="all"
collar(m,WINE,None,neck,((0.055,0.012),(0.062,0.020),(0.045,0.032),(0.01,0.045),(-0.012,0.056)),0.75)
# Silk at the throat.
for i in range(3): 
    a=np.linspace(0,2*math.pi,60,endpoint=False); m.on="chest"; m.tube(np.stack([np.sin(a)*0.066,neck+0.012+0.014*i-0.012*np.cos(a),J["neck"][2]+0.004+np.cos(a)*0.066],1),0.011,SILK,True,flat=0.8,uvk=4)
f=onto(m,[(0.0,neck-0.02)],0.03)
for i,(dx,l) in enumerate(((-0.018,0.10),(0.016,0.085),(0.0,0.12))):
    if len(f): m.tube([f[0]+np.array([dx*t*1.4,0.02-l*t,0.012+0.012*math.sin(t*3)+0.004*i]) for t in np.linspace(0,1,12)],0.017,SILK,flat=0.45,taper=np.linspace(0.6,1.25,12),uvk=3)
# A watch on its chain.
A=onto(m,[(0.0,W+0.045)],0.02); B=onto(m,[(0.085,W+0.02)],0.02)
if len(A) and len(B): m.tube([A[0]*(1-t)+B[0]*t+np.array([0,-0.05*math.sin(t*math.pi),0.006]) for t in np.linspace(0,1,24)],0.0028,GOLD)
# Round glasses.
m.on="head"; e=[J["eyeL"],J["eyeR"]]
for p in e: a=np.linspace(0,2*math.pi,40,endpoint=False); z=0.030; m.tube(np.stack([p[0]+np.cos(a)*0.0235,p[1]-0.004+np.sin(a)*0.0225,p[2]+z-0.10*np.abs(np.cos(a))*0.05+0*a],1),0.0016,GOLD,True)
m.tube([[e[0][0]-0.0235,e[0][1],e[0][2]+0.029],[0,e[0][1]+0.004,e[0][2]+0.033],[e[1][0]+0.0235,e[0][1],e[0][2]+0.029]],0.0016,GOLD)
for p in e: s=np.sign(p[0]); m.tube([[p[0]+s*0.0235,p[1],p[2]+0.026],[p[0]+s*0.043,p[1]+0.002,p[2]-0.01],[p[0]+s*0.045,p[1]+0.002,p[2]-0.07]],0.0014,GOLD)
# A tall hat, a little worn and a little tilted.
h=b.p[used&(y>J["head"][1])]; top=h[:,1].max(); cz=(h[:,2].max()+h[:,2].min())/2-0.012; base=top-0.055; th=np.arange(72)/72*2*math.pi; rows=[]
for r,q in ((0.02,0.215),(0.085,0.215),(0.103,0.212),(0.108,0.204),(0.103,0.15),(0.099,0.08),(0.101,0.03),(0.104,0.004),(0.118,-0.002),(0.150,0.004),(0.168,0.014),(0.170,0.018),(0.166,0.012),(0.15,-0.001),(0.105,-0.006)):
    side=0.016*np.sin(th)**2*(q<0.02)*(r>0.11); x,yy,zz=np.sin(th)*r*0.93,np.full(72,q)+side,np.cos(th)*r*1.1; rows.append(np.stack([x+0.06*(yy)*0.6,base+yy-0.10*(zz)+0.02,cz+zz],1))
o=m.grid("hat",np.array(rows),True); m.add(o,FELT,sub=1)
def ringat(q,r): return np.stack([np.sin(th)*r*0.93+0.036*q,base+q-0.10*(np.cos(th)*r*1.1)+0.02,cz+np.cos(th)*r*1.1],1)
m.add(m.grid("ribbon",np.array([ringat(q,0.1055) for q in (0.05,0.04,0.02,0.012)]),True),dict(color="#6d2a35",kind="cloth"),thick=0.002)
k=ringat(0.032,0.112)[14]; 
for r in (0.02,0.013): a=np.linspace(0,2*math.pi,24,endpoint=False); n=np.array([0.9,0,0.35]); n/=np.linalg.norm(n); t1=np.array([-n[2],0,n[0]]); m.tube(np.stack([k+n*0.006+t1*math.cos(x)*r+np.array([0,1,0])*math.sin(x)*r for x in a]),0.0032,GOLD,True)
m.on="all"; gloves(m,BLK,at=0.90)
m.save()
