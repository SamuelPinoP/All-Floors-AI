import os, bpy, bmesh, json, sys, math, base64, time
import numpy as np
from mathutils import Vector, kdtree
from mathutils.bvhtree import BVHTree
D=os.environ.get("COSTUMES",".")+"/"; T0=time.time()
rng=np.random.default_rng(5)
def smooth(a,b,v):
    t=np.clip((np.asarray(v,float)-a)/(b-a),0,1); return t*t*(3-2*t)
class Body:
    def __init__(s,id):
        j=json.load(open(f"{D}{id}.body.json")); s.d=j["design"]
        s.p=np.frombuffer(base64.b64decode(j["p"]),np.float32).reshape(-1,3).astype(float); s.t=np.frombuffer(base64.b64decode(j["t"]),np.uint32).reshape(-1,3).astype(int)
        s.j={k:np.array(v) for k,v in j["joints"].items()}
        s.cp=np.frombuffer(base64.b64decode(j["cp"]),np.float32).reshape(-1,3).astype(float); s.ct=np.frombuffer(base64.b64decode(j["ct"]),np.uint32).reshape(-1,3).astype(int); s.used=np.unique(s.t); n=np.zeros_like(s.p); f=np.cross(s.p[s.t[:,1]]-s.p[s.t[:,0]],s.p[s.t[:,2]]-s.p[s.t[:,0]])
        for k in range(3): np.add.at(n,s.t[:,k],f)
        s.n=n/np.maximum(1e-9,np.linalg.norm(n,axis=1))[:,None]
        s.kd=kdtree.KDTree(len(s.used)); [s.kd.insert(s.p[v],int(v)) for v in s.used]; s.kd.balance()
        s.hide=set(); s.parts=[]
        # Which limb a point is on: along the arm and the leg, 0 at the top joint.
        s.arm=np.full(len(s.p),-1.0); s.side=np.sign(s.p[:,0])
        for L in "LR":
            a,b,c=s.j["arm"+L],s.j["fore"+L],s.j["hand"+L]; ab,bc=np.linalg.norm(b-a),np.linalg.norm(c-b)
            for (q,r,o,l) in ((a,b,0,ab),(b,c,ab,bc)):
                u=(r-q)/l; h=(s.p-q)@u; dist=np.linalg.norm(s.p-q-h[:,None]*u,axis=1); on=(dist<(0.10 if o==0 else 0.09))&(h>-0.02)&(np.sign(s.p[:,0])==np.sign(a[0]))&((h<l+0.001)|(o>0))
                s.arm[on]=np.maximum(s.arm[on],((h+o)/(ab+bc))[on])
        s.y=s.p[:,1]
        for L in "LR":
            h=s.j["hand"+L]; g=s.j["middle1"+L]; s.arm[(np.sign(s.p[:,0])==np.sign(h[0]))&((np.linalg.norm(s.p-g,axis=1)<0.13)|(np.linalg.norm(s.p-h,axis=1)<0.06))&(np.abs(s.p[:,0])>abs(h[0])-0.05)]=1.0
        s.flat()
        n=np.zeros_like(s.p); f=np.cross(s.p[s.t[:,1]]-s.p[s.t[:,0]],s.p[s.t[:,2]]-s.p[s.t[:,0]])
        for k in range(3): np.add.at(n,s.t[:,k],f)
        s.n=n/np.maximum(1e-9,np.linalg.norm(n,axis=1))[:,None]
        def tree(mask):
            k=kdtree.KDTree(int(mask.sum())); [k.insert(s.p[v],int(v)) for v in np.where(mask)[0]]; k.balance(); return k
        u=np.isin(np.arange(len(s.p)),s.used); s.trees=dict(all=s.kd,trunk=tree(u&(s.arm<0)),cape=tree(u&(s.arm<0.35)),chest=tree(u&(s.arm<0)&(s.y>s.j["spine"][1])&(s.y<s.j["neck"][1]-0.02)),head=tree(u&(s.y>s.j["head"][1]+0.03)),upper=tree(u&(s.arm<0.35)&(s.y>s.j["spine"][1]-0.02)))
    def flat(s):
        """Clothes bridge a chest, they don't follow it."""
        J=s.j; lo,hi=J["chest"][1]-0.16,J["neck"][1]-0.03; h=0.005; X=np.arange(-0.26,0.26,h); Y=np.arange(lo-0.08,hi+0.06,h); H=np.full((len(Y),len(X)),np.nan)
        zc=J["spine"][2]; q=np.concatenate([s.p[(s.arm<0.05)&np.isin(np.arange(len(s.p)),s.used)],s.cp[(np.abs(s.cp[:,0])<0.2)]]); q=q[(q[:,2]>zc)]
        ix=np.round((q[:,0]-X[0])/h).astype(int); iy=np.round((q[:,1]-Y[0])/h).astype(int); ok=(ix>=0)&(ix<len(X))&(iy>=0)&(iy<len(Y))
        for i,k,v in zip(iy[ok],ix[ok],q[ok,2]): H[i,k]=v if np.isnan(H[i,k]) else max(v,H[i,k])
        def blur(A,sig):
            n=int(3*sig/h); k=np.exp(-0.5*(np.arange(-n,n+1)*h/sig)**2); k/=k.sum(); f=lambda r:np.convolve(np.pad(r,n,mode="edge"),k,"valid"); return np.apply_along_axis(f,1,np.apply_along_axis(f,0,A))
        M=~np.isnan(H); g=np.where(M,H,0); F=blur(g,0.008)/np.maximum(1e-6,blur(M*1.0,0.008)); H=np.where(M,H,np.where(blur(M*1.0,0.008)>1e-4,F,zc))
        G=H.copy()
        for _ in range(4): G=np.maximum(G,blur(G,0.03))
        G=blur(G,0.022); over=np.maximum(0,H-G)
        for _ in range(8): over=np.maximum.reduce([np.roll(over,k,a_) for a_ in (0,1) for k in (-1,0,1)])
        S=G+blur(over,0.016)+0.003
        for name in ("p","cp"):
            q=getattr(s,name); on=(q[:,2]>zc+0.03)&(np.abs(q[:,0])<0.2)&(q[:,1]>lo)&(q[:,1]<hi); 
            if name=="p": on&=s.arm<0.02
            v=q[on]; ix=np.clip(np.round((v[:,0]-X[0])/h).astype(int),0,len(X)-1); iy=np.clip(np.round((v[:,1]-Y[0])/h).astype(int),0,len(Y)-1); w=smooth(0.2,0.15,np.abs(v[:,0]))*smooth(lo,lo+0.06,v[:,1])*smooth(hi,hi-0.05,v[:,1]); v[:,2]+=w*np.maximum(0,S[iy,ix]-v[:,2]); q[on]=v
    def ring(s,y,off=0.0,N=96,arms=False,band=0.018,cx=0.0,only=None):
        """How far out the body reaches all round at a height, as points."""
        m=np.isin(np.arange(len(s.p)),s.used)&(np.abs(s.y-y)<band)
        if not arms: m&=(s.arm<0.05)
        if only is not None: m&=only
        q=s.p[m][:,[0,2]]; c=np.array([cx,(q[:,1].max()+q[:,1].min())/2]); a=np.arctan2(q[:,0]-c[0],q[:,1]-c[1]); r=np.hypot(*(q-c).T); out=np.zeros(N); th=np.arange(N)/N*2*math.pi
        for i,t in enumerate(th):
            d=np.abs((a-t+math.pi)%(2*math.pi)-math.pi); w=d<0.22; out[i]=(r[w]*np.cos(d[w]*0.8)).max() if w.any() else np.nan
        bad=np.isnan(out); 
        if bad.any(): out[bad]=np.interp(th[bad],th[~bad],out[~bad],period=2*math.pi)
        for _ in range(4): out=np.maximum(out,(np.roll(out,1)+np.roll(out,-1)+out)/3); 
        k=np.array([1,2,3,2,1])/9; out=sum(np.roll(out,i-2)*k[i] for i in range(5))
        return th,out+off,c,y
def new(name,v,f):
    m=bpy.data.meshes.new(name); m.from_pydata([tuple(x) for x in v],[],[tuple(int(i) for i in x) for x in f]); m.update(); o=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(o); return o
def arrays(o):
    dg=bpy.context.evaluated_depsgraph_get(); e=o.evaluated_get(dg); m=bpy.data.meshes.new_from_object(e); m.calc_loop_triangles(); v=np.empty(len(m.vertices)*3,np.float32); m.vertices.foreach_get("co",v); t=np.empty(len(m.loop_triangles)*3,np.int32); m.loop_triangles.foreach_get("vertices",t); n=np.empty(len(m.vertices)*3,np.float32); m.vertices.foreach_get("normal",n)
    return v.reshape(-1,3),t.reshape(-1,3),n.reshape(-1,3)
class Maker:
    def __init__(s,b):
        s.b=b; s.on='all'; s.rigid=False; s.thin=float(os.environ.get('THIN','1')); s.body=new("Body",b.cp,b.ct); s.body.modifiers.new("c","COLLISION"); s.body.collision.thickness_outer=0.004; s.body.collision.cloth_friction=8
        s.bvh=BVHTree.FromPolygons([Vector(x) for x in b.cp],[tuple(int(i) for i in t) for t in b.ct])
        t=b.t[(b.arm[b.t]<0).all(1)]; s.legs=new("Legs",b.p,t); s.legs.modifiers.new("c","COLLISION"); s.legs.collision.thickness_outer=0.010; s.legs.collision.cloth_friction=8; s.legs.collision.use=False
        bpy.context.scene.gravity=(0,-9.8,0)
    def add(s,o,material,uv=None,thick=0.0,sub=0,smoothing=True):
        if sub: m=o.modifiers.new("s","SUBSURF"); m.levels=m.render_levels=sub
        if thick: m=o.modifiers.new("t","SOLIDIFY"); m.thickness=thick; m.offset=1.0; m.use_even_offset=False
        if uv is None and s.thin<1 and len(o.data.polygons)>300: q=o.modifiers.new("d","DECIMATE"); q.ratio=s.thin; q.use_collapse_triangulate=True
        v,t,n=arrays(o); s.put(v,t,n,material,uv)
    def put(s,v,t,n,material,uv=None):
        if uv is None:
            J=s.b.j; uv=np.stack([np.arctan2(v[:,0],v[:,2]-J["spine"][2])*0.16,v[:,1]],1)
            for L in "LR":
                A,B=J["arm"+L],J["hand"+L]; l=np.linalg.norm(B-A); d=(B-A)/l; q=v-A; h=q@d; r=q-h[:,None]*d; e=np.cross(d,[0,0,1.0]); e/=np.linalg.norm(e); f=np.cross(d,e); on=(h>0.03)&(np.linalg.norm(r,axis=1)<0.16)&(np.abs(v[:,0])>abs(A[0])+0.01)&(s.on in ("all",)); uv[on]=np.stack([np.arctan2(r@e,r@f)*0.055,h],1)[on]
        near=np.zeros((len(v),4),np.uint32); w=np.zeros((len(v),4),np.float32)
        for i,x in enumerate(v):
            for k,(co,ix,dist) in enumerate(s.b.trees[s.on].find_n(Vector(x),4)): near[i,k]=ix; w[i,k]=1/(dist+0.01)
        if s.rigid is not False: q=s.b.trees[s.on].find_n(Vector(v.mean(0) if s.rigid is True else s.rigid),4); near[:]=[x[1] for x in q]; w[:]=[1/(x[2]+0.01) for x in q]
        w/=w.sum(1)[:,None]; e=lambda a,ty:base64.b64encode(np.ascontiguousarray(a,ty).tobytes()).decode()
        s.b.parts.append(dict(p=e(v,np.float32),t=e(t,np.uint32),n=e(n,np.float32),uv=e(uv,np.float32),near=e(near,np.uint32),w=e(w,np.float32),material=material))
    def shell(s,name,pick,off,hide=True,relax=6):
        """The body's own skin where pick is true, a little further out."""
        b=s.b; ok=pick[b.t].all(1); f=b.t[ok]; used=np.unique(f); at={v:i for i,v in enumerate(used)}; g=np.vectorize(at.get)(f)
        o_=off[used] if hasattr(off,"__len__") else off; v=b.p[used]+b.n[used]*np.reshape(o_,(-1,1)) if hasattr(o_,"__len__") else b.p[used]+b.n[used]*o_
        o=new(name,v,g); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.join_triangles(bm,faces=bm.faces,angle_face_threshold=0.9,angle_shape_threshold=0.9)
        inner=[x for x in bm.verts if not x.is_boundary]
        for _ in range(relax): bmesh.ops.smooth_vert(bm,verts=inner,factor=0.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
        rim=[x for x in bm.verts if x.is_boundary]
        for _ in range(8): bmesh.ops.smooth_vert(bm,verts=rim,factor=0.4,use_axis_x=True,use_axis_y=True,use_axis_z=True)
        bm.to_mesh(o.data); bm.free()
        if hide:
            edge=np.zeros(len(b.p),bool); edge[np.unique(b.t[~ok])]=True; pass
        return o
    def push(s,o,gap):
        """Nothing under the skin: lifts what is, onto it."""
        for v in o.data.vertices:
            hit,n,i,d=s.bvh.find_nearest(v.co)
            if hit is not None and (v.co-hit).dot(n)<gap: v.co=hit+n*gap
    def grid(s,name,P,closed):
        R,N,_=P.shape; f=[(r*N+c,r*N+(c+1)%N,(r+1)*N+(c+1)%N,(r+1)*N+c) for r in range(R-1) for c in range(N if closed else N-1)]
        return new(name,P.reshape(-1,3),f)
    def cloth(s,o,pin,frames=34,shrink=0.0,stiff=12,bend=0.6,mass=0.25,selfc=False,extra=()):
        g=o.vertex_groups.new(name="pin"); 
        for i,w in enumerate(pin):
            if w>0: g.add([i],float(w),"REPLACE")
        c=o.modifiers.new("cloth","CLOTH"); q=c.settings; q.quality=6; q.mass=mass; q.tension_stiffness=q.compression_stiffness=stiff; q.shear_stiffness=stiff*0.6; q.bending_stiffness=bend; q.vertex_group_mass="pin"; q.air_damping=2.5; q.shrink_min=shrink
        c.collision_settings.distance_min=0.004; c.collision_settings.use_self_collision=selfc; c.collision_settings.self_distance_min=0.003; c.collision_settings.collision_quality=3
        c.point_cache.frame_start=1; c.point_cache.frame_end=frames; sc=bpy.context.scene; sc.frame_start=1; sc.frame_end=frames
        e=np.empty(len(o.data.edges)*2,int); o.data.edges.foreach_get('vertices',e); e=e.reshape(-1,2); p=np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',p); p=p.reshape(-1,3); rest=np.maximum(0.006,np.linalg.norm(p[e[:,0]]-p[e[:,1]],axis=1))
        for fr in range(1,frames+1): sc.frame_set(fr)
        v,t,n=arrays(o); 
        dg=bpy.context.evaluated_depsgraph_get(); m=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); r=bpy.data.objects.new(o.name+"_done",m); bpy.context.collection.objects.link(r); bpy.data.objects.remove(o); sc.frame_set(1); calm(r,rest); print(name if False else r.name,len(v),"verts",round(time.time()-T0,1),"s",flush=True); return r
    def tube(s,pts,r,material,closed=False,flat=1.0,twist=None,uvk=1.0,taper=None,N=8,up=None):
        """A cord, strap or lock of hair along points."""
        P=np.asarray(pts,float)
        if s.thin<1:
            N=max(5,int(N*0.7)); k=2 if len(P)>16 else 1; keep=np.unique(np.r_[np.arange(0,len(P),k),[] if closed else [len(P)-1]]).astype(int); m0=len(P); P=P[keep]; up=None if up is None else np.asarray(up)[keep]; taper=None if taper is None else np.asarray(taper)[keep]
        M=len(P); d=np.gradient(P,axis=0); 
        if closed: d=np.roll(P,-1,0)-np.roll(P,1,0)
        d/=np.maximum(1e-9,np.linalg.norm(d,axis=1))[:,None]; U=np.zeros_like(P); u=np.array([0,1,0.01]) if up is None else None
        for i in range(M):
            q=(u if up is None else np.asarray(up[i],float)); q=q-d[i]*(q@d[i]); U[i]=q/max(1e-9,np.linalg.norm(q))
        S=np.cross(d,U); a=np.arange(N)/N*2*math.pi; k=np.ones(M) if taper is None else np.asarray(taper)
        V=P[:,None]+ (S[:,None]*np.cos(a)[None,:,None]+U[:,None]*np.sin(a)[None,:,None]*flat)*(r*k)[:,None,None]
        f=[]; 
        for i in range(M if closed else M-1):
            for c in range(N): A,B=i*N+c,i*N+(c+1)%N; C,E=((i+1)%M)*N+(c+1)%N,((i+1)%M)*N+c; f+= [(A,C,B),(A,E,C)]
        nn=(S[:,None]*np.cos(a)[None,:,None]*flat+U[:,None]*np.sin(a)[None,:,None]); nn/=np.linalg.norm(nn,axis=2)[:,:,None]
        L=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]); uv=np.stack([np.tile(np.arange(N)/N,(M,1)),np.repeat(L[:,None],N,1)*uvk],2)
        s.put(V.reshape(-1,3).astype(np.float32),np.array(f)[:,::-1] if False else np.array(f),nn.reshape(-1,3),material,uv.reshape(-1,2))
    def rims(s,o,r,material,pick=lambda c:True,flat=0.6):
        """A cord along the open edges of a piece."""
        bm=bmesh.new(); bm.from_mesh(o.data); left={e for e in bm.edges if e.is_boundary}
        while left:
            e=left.pop(); line=[e.verts[0],e.verts[1]]
            for end in (1,0):
                while True:
                    v=line[-1] if end else line[0]; n=[x for x in v.link_edges if x in left]
                    if not n: break
                    left.discard(n[0]); w=n[0].other_vert(v); line.append(w) if end else line.insert(0,w)
            pts=np.array([x.co for x in line]); nn=np.array([x.normal for x in line]); closed=np.linalg.norm(pts[0]-pts[-1])<1e-5
            if len(pts)<6: continue
            if closed: pts,nn=pts[:-1],nn[:-1]
            for _ in range(5):
                q=pts.copy(); q[1:-1]=pts[1:-1]*0.5+0.25*(pts[:-2]+pts[2:]); z_=nn.copy(); z_[1:-1]=nn[1:-1]*0.4+0.3*(nn[:-2]+nn[2:])
                if closed: q[0]=pts[0]*0.5+0.25*(pts[-1]+pts[1]); q[-1]=pts[-1]*0.5+0.25*(pts[-2]+pts[0])
                pts,nn=q,z_
            nn=nn/np.maximum(1e-9,np.linalg.norm(nn,axis=1))[:,None]
            keep=np.array([bool(pick(p)) for p in pts]); 
            if closed and keep.all(): s.tube(pts,r,material,True,up=nn,flat=flat); continue
            i=0
            while i<len(pts):
                if not keep[i]: i+=1; continue
                k=i
                while k<len(pts) and keep[k]: k+=1
                if k-i>4: s.tube(pts[i:k],r,material,False,up=nn[i:k],flat=flat)
                i=k
        bm.free()
    def band(s,ys,off,wide,material,N=120,thick=0.004,only=None,tilt=0.0,arms=False,phase=0.0):
        """A belt at a height, tilted if asked."""
        rows=[]
        for h in (-0.5,-0.4,0,0.4,0.5):
            th,r,c,y=s.b.ring(ys,off,N,only=only,arms=arms); hh=ys+h*wide+tilt*np.sin(th+phase); e=0.0 if abs(h)<0.45 else -0.003
            rows.append(np.stack([c[0]+np.sin(th)*(r+e),hh,c[1]+np.cos(th)*(r+e)],1))
        o=s.grid("band",np.array(rows)[::-1],True); s.add(o,material,thick=thick); return np.array(rows)[2]
    def box(s,at,size,normal,material,round_=0.004,up=(0,1,0)):
        n=Vector(normal).normalized(); u=Vector(up); r=u.cross(n).normalized(); u=n.cross(r); bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); 
        for v in bm.verts: c=v.co.copy(); v.co=Vector(at)+r*c.x*size[0]+u*c.y*size[1]+n*c.z*size[2]
        bmesh.ops.bevel(bm,geom=bm.edges[:],offset=min(round_,min(size)*0.45),segments=3,affect="EDGES",profile=0.6); bm.normal_update(); m=bpy.data.meshes.new("b"); bm.to_mesh(m); bm.free(); o=bpy.data.objects.new("b",m); bpy.context.collection.objects.link(o); s.add(o,material)
    def boot(s,leg,top,off,material,sole,cuff=None):
        """A foot in leather, without toes, on a sole."""
        b=s.b; L="L" if b.j["foot"+leg][0]>0 else "R"; side=np.sign(b.j["foot"+leg][0]); ank=b.j["foot"+leg][1]; on=(np.sign(b.p[:,0])==side)&np.isin(np.arange(len(b.p)),b.used)
        q=b.p[on&(b.y<ank+0.012)]; bm=bmesh.new(); [bm.verts.new(x) for x in q]; h=bmesh.ops.convex_hull(bm,input=bm.verts); bmesh.ops.delete(bm,geom=[g for g in h["geom_interior"] if isinstance(g,bmesh.types.BMVert)],context="VERTS"); m=bpy.data.meshes.new("f"); bm.to_mesh(m); bm.free(); o=bpy.data.objects.new("f",m); bpy.context.collection.objects.link(o)
        r=o.modifiers.new("r","REMESH"); r.mode="VOXEL"; r.voxel_size=0.006; k=o.modifiers.new("k","SMOOTH"); k.iterations=14; k.factor=0.6; d=o.modifiers.new("d","DISPLACE"); d.strength=off+0.004; d.mid_level=0; v,t,n=arrays(o); 
        v=v.copy(); floor=v[:,1].min(); s.put(v,t,n,material); 
        # The sole follows the outline of the foot.
        c=v.mean(0); a=np.arctan2(v[:,0]-c[0],v[:,2]-c[2]); N=72; th=np.arange(N)/N*2*math.pi; low=v[:,1]<floor+0.035; R=np.array([ (np.hypot(v[low,0]-c[0],v[low,2]-c[2])*np.cos(np.clip(np.abs((a[low]-t_+math.pi)%(2*math.pi)-math.pi),0,1.5))).max() for t_ in th])+0.005
        rows=[np.stack([c[0]+np.sin(th)*(R*f_),np.full(N,floor+h_),c[2]+np.cos(th)*(R*f_)],1) for f_,h_ in ((0.02,-0.018),(0.97,-0.018),(1,-0.014),(1,0.008),(0.95,0.012))]; s.add(s.grid("sole",np.array(rows)[::-1],True),sole)
        b.hide.add("shoes")
    def save(s):
        # How much sky each point sees: folds and undersides get darker.
        dec=lambda a,ty:np.frombuffer(base64.b64decode(a),ty); V=[];T=[];n0=0
        for q in s.b.parts: v=dec(q["p"],np.float32).reshape(-1,3); V.append(v); T.append(dec(q["t"],np.uint32).reshape(-1,3).astype(int)+n0); n0+=len(v)
        V.append(s.b.cp); T.append(s.b.ct+n0); V=np.concatenate(V); T=np.concatenate(T); tree=BVHTree.FromPolygons(V.tolist(),T.tolist()); g=(1+5**.5)/2; K=12; dirs=np.array([[math.cos(2*math.pi*i/g)*math.sqrt(1-((i+.5)/K)),math.sin(2*math.pi*i/g)*math.sqrt(1-((i+.5)/K)),math.sqrt((i+.5)/K)] for i in range(K)])
        for q in s.b.parts:
            v=dec(q["p"],np.float32).reshape(-1,3); nn=dec(q["n"],np.float32).reshape(-1,3); u=np.cross(nn,[0.31,0.2,0.93]); u/=np.maximum(1e-6,np.linalg.norm(u,axis=1))[:,None]; z=np.cross(nn,u); Dr=u[:,None]*dirs[None,:,0:1]+z[:,None]*dirs[None,:,1:2]+nn[:,None]*dirs[None,:,2:3]; O=v+nn*0.0025; c=np.zeros(len(v)); rc=tree.ray_cast
            for i in range(len(v)):
                o=Vector(O[i]); h=0
                for k in range(K):
                    x=rc(o,Vector(Dr[i,k]),0.22)
                    h+=1 if x[0] is None else (x[3]/0.22)**0.7
                c[i]=h/K
            # Even out the grain of so few rays.
            t=dec(q["t"],np.uint32).reshape(-1,3).astype(int); e=np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]])
            for _ in range(3):
                a=c.copy(); k=np.ones(len(c)); np.add.at(a,e[:,0],c[e[:,1]]); np.add.at(k,e[:,0],1); np.add.at(a,e[:,1],c[e[:,0]]); np.add.at(k,e[:,1],1); c=a/k
            # Edges rub pale, hems and boots gather dust.
            lap=np.zeros_like(v); k=np.zeros(len(v))
            for a_,b_ in ((0,1),(1,0)): np.add.at(lap,e[:,a_],v[e[:,b_]]); np.add.at(k,e[:,a_],1)
            bend=np.einsum("ij,ij->i",v-lap/np.maximum(1,k)[:,None],nn); size=np.median(np.linalg.norm(v[e[:,0]]-v[e[:,1]],axis=1))+1e-6; q["wear"]=base64.b64encode(np.ascontiguousarray(np.clip(bend/size*1.6-0.12,0,1),np.float32).tobytes()).decode()
            q["sky"]=base64.b64encode(np.ascontiguousarray(c,np.float32).tobytes()).decode()
        json.dump(dict(parts=s.b.parts,hide=sorted(s.b.hide),cut=getattr(s.b,'cut',0),sleeves=getattr(s.b,'sleeves',False)),open(f"{D}{s.b.d['id']}.wear.json","w")); print("saved",len(s.b.parts),"parts",round(time.time()-T0,1),"s",flush=True)
def scarf(m,material,neck,fat=0.052,reach=0.098,drop=0.03,rise=0.03,ridges=5,seed=0.0):
    b=m.b; U,V=140,60; u=np.arange(U)/U*2*math.pi; v=np.arange(V)/V*2*math.pi; P=np.zeros((V,U,3)); z=b.j["neck"][2]+0.004
    for i,q in enumerate(v):
        fold=0.013*np.sin(ridges*q+1.6*np.sin(u+seed)+1.0*u)+0.006*np.sin(9*q-2*u+seed*2); r=fat*(1+0.18*np.sin(2*u+seed))+fold
        R=reach+0.012*np.cos(2*u+seed)+r*math.cos(q)*0.9; P[i]=np.stack([np.sin(u)*R,neck+rise-drop*np.cos(u)+r*math.sin(q)*0.95,z+np.cos(u)*R],1)
    v_,f=P.reshape(-1,3),[(i*U+c,((i+1)%V)*U+c,((i+1)%V)*U+(c+1)%U,i*U+(c+1)%U) for i in range(V) for c in range(U)]
    m.on="chest"; o=new("scarf",v_,f); m.add(o,material); m.on="all"
def locks(m,material,list_,gap=0.012):
    """Hair in locks: each from the crown, over the skull, then falling. (angle, layer, length, width, curl)"""
    b=m.b; h=b.p[np.isin(np.arange(len(b.p)),b.used)&(b.y>b.j["head"][1]+0.02)]; top=h[:,1].max(); hs=h[h[:,1]>top-0.13]; C=np.array([0,top-0.095,(hs[:,2].max()+hs[:,2].min())/2]); m.on="head"
    def skull(d):
        d=np.array(d)/np.linalg.norm(d); x=m.bvh.ray_cast(Vector(C+d*0.3),Vector(-d),0.3); return (0.3-x[3]) if x[0] else 0.1
    for (az,lay,long,wide,curl) in list_:
        fringe=b.j['eyeL'][1]+long if long<0.1 else 0; long=0.4 if fringe else long; part=np.array([0.012*math.copysign(1,math.sin(az) or 1),0,-0.015]); d=np.array([math.sin(az),0,math.cos(az)]); P=[]; U=[]; s=0; e=0.10+0.22*lay; last=None; stop=1.62 if math.cos(az)<0.4 else 1.15+0.1*(1-math.cos(az))
        while e<stop and not (fringe and P and P[-1][1]<fringe): n=np.array([d[0]*math.sin(e),math.cos(e),d[2]*math.sin(e)]); r=skull(n)+gap+0.006*lay+0.010*math.sin(min(1,e/1.2)*math.pi); P.append(C+n*r+part*(1-e/1.6)); U.append(n); e+=0.09
        p=P[-1].copy(); g=np.array([d[0]*0.30,-1.0,d[2]*0.30]); g/=np.linalg.norm(g); done=sum(np.linalg.norm(np.diff(np.array(P),axis=0),axis=1)); k=0
        while done<long and not (fringe and p[1]<fringe):
            t=k*0.014/max(0.02,long-0.2); g=np.array([d[0]*(0.42-curl*t),-1.0,d[2]*(0.42-curl*t)]); g/=np.linalg.norm(g); p=p+g*0.014; P.append(p.copy()); U.append(d); done+=0.014; k+=1
        P=np.array(P); n=len(P); x=np.linspace(0,1,n); ta=np.minimum(1,0.45+2.2*x)*np.clip((1-x)/0.42,0.03,1)**0.75; m.tube(P,wide,material,up=np.array(U),flat=0.36,taper=ta,N=10,uvk=6)
    m.on="all"
def soften(o,n,z=-9):
    bm=bmesh.new(); bm.from_mesh(o.data); vs=[v for v in bm.verts if not v.is_boundary and v.co.z>z and abs(v.co.x)<0.18]
    for _ in range(n): bmesh.ops.smooth_vert(bm,verts=vs,factor=0.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.to_mesh(o.data); bm.free()
def soft(o,n):
    bm=bmesh.new(); bm.from_mesh(o.data); vs=[v for v in bm.verts if not v.is_boundary]; rim=[v for v in bm.verts if v.is_boundary]
    for _ in range(n):
        bmesh.ops.smooth_vert(bm,verts=vs,factor=0.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
        q={v:sum((e.other_vert(v).co for e in v.link_edges if e.is_boundary),Vector())/max(1,sum(e.is_boundary for e in v.link_edges)) for v in rim}
        for v,c in q.items(): v.co=v.co*0.6+c*0.4
    bm.to_mesh(o.data); bm.free()
def bodice(m,material,trim,W,neck,sleeve=0.93,off=0.016,flare=0.012,front=None,rim=0.004,thick=0.004,extra=None,folds=0.0,frames=22,bend=0.35):
    b=m.b; used=np.isin(np.arange(len(b.p)),b.used); y=b.y
    pick=used&(y>W-0.02)&(((y<neck+0.005)&(b.arm<0))|((b.arm>=0)&(b.arm<sleeve)))
    if front is not None: pick&=~((b.arm<0)&(b.p[:,2]>b.j["spine"][2]+0.02)&(np.abs(b.p[:,0])<front(y)))
    if extra is not None: pick&=extra
    o_=np.full(len(b.p),off); o_+=flare*smooth(max(0,sleeve-0.2),sleeve,b.arm)+0.004*smooth(0.05,0.3,b.arm)*(b.arm>0)+0.004*(b.arm>=0)
    o_*=1-(1-getattr(m,'slim',1))*smooth(0.0,0.2,b.arm)*(b.arm>0)
    o=m.shell("bodice",pick,o_,relax=10); bm=bmesh.new(); bm.from_mesh(o.data); J=b.j; ch=[v for v in bm.verts if not v.is_boundary and v.co.z>J["spine"][2]+0.02 and abs(v.co.x)<0.2 and J["chest"][1]-0.08<v.co.y<neck-0.05]
    for _ in range(12): bmesh.ops.smooth_vert(bm,verts=ch,factor=0.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.to_mesh(o.data); bm.free(); m.push(o,0.003); soften(o,3,J['spine'][2]+0.03)
    if folds:
        bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm,verts=[x for x in bm.verts if not x.is_boundary],dist=0.013); bm.to_mesh(o.data); bm.free(); o.data.update()
        # Cut a little too large, then left to settle: that is where real folds come from.
        q=o.modifiers.new("s","SUBSURF"); q.levels=q.render_levels=1; v,t,_=arrays(o); dg=bpy.context.evaluated_depsgraph_get(); me=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o2=bpy.data.objects.new("bodice",me); bpy.context.collection.objects.link(o2); bpy.data.objects.remove(o); o=o2
        bm=bmesh.new(); bm.from_mesh(o.data); d={x.index:0 for x in bm.verts if x.is_boundary}; ring=[x for x in bm.verts if x.is_boundary]; pin=np.zeros(len(bm.verts)); pin[list(d)]=1
        for k in range(4):
            nx=[]
            for x in ring:
                for e in x.link_edges:
                    y_=e.other_vert(x)
                    if y_.index not in d: d[y_.index]=k+1; pin[y_.index]=0.75-0.18*k; nx.append(y_)
            ring=nx
        bm.free(); keep=smooth(J["neck"][1]-0.10,J["neck"][1]-0.02,np.array([x.co.y for x in o.data.vertices])); pin=np.maximum(pin,keep); o=m.cloth(o,pin,frames=frames,shrink=-folds,stiff=20,bend=bend,mass=0.2); m.lift(o,0.004,0.03)
        m.add(o,material,thick=thick)
    else: m.add(o,material,thick=thick,sub=1)
    if trim: m.rims(o,rim,trim)
    return o
def skirt(m,material,trim,W,low,a0,a1,flare=0.2,folds=13,depth=0.035,off=0.02,N=150,R=44,frames=46,stiff=18,bend=3.0,rim=0.0045,back=0.0,hip=0.05,closed=False,phase=0.0,pleat=False,seams=()):
    b=m.b; th,rad,c,_=b.ring(W,off,144); a=np.linspace(a0,a1,N,endpoint=not closed); rr=np.interp(a%(2*math.pi),th,rad,period=2*math.pi); m.on='trunk'; P=np.zeros((R,N,3)); d=np.abs((a+math.pi)%(2*math.pi)-math.pi)
    for i in range(R):
        t=i/(R-1); lo=low-back*smooth(1.2,3.1,d); yy=W*(1-t)+lo*t; w=a*folds+phase+(0 if pleat else 1.3*np.sin(a*3)); q=(rr+hip*smooth(0,0.25,t)+flare*t)*(1+depth*smooth(0,0.3,t)*(np.arcsin(np.sin(w))*0.9 if pleat else np.sin(w)*t))
        P[i]=np.stack([c[0]+np.sin(a)*q,yy,c[1]+np.cos(a)*q],1)
    o=m.grid("skirt",P,closed); m.lift(o,0.012); pin=np.zeros(R*N); pin[:N*2]=1
    m.body.collision.use=False; m.legs.collision.use=True
    o=m.cloth(o,pin,frames=frames,stiff=stiff,bend=bend,mass=0.35)
    m.body.collision.use=True; m.legs.collision.use=False; m.lift(o,0.007)
    for k in seams: seam(m,np.array([o.data.vertices[i*N+k].co for i in range(R)]),material,np.array([o.data.vertices[i*N+k].normal for i in range(R)]),0.0062)
    th=m.thin; m.thin=th*0.55 if th<1 else 1; m.add(o,material,thick=0.005,sub=1); m.thin=th
    if trim: m.rims(o,rim,trim,pick=lambda q:q[1]<W-0.05)
    m.on='all'; return o
def calm(o,rest,most=1.7):
    """Points a simulation threw away go back between their neighbours."""
    me=o.data; n=len(me.vertices); e=np.empty(len(me.edges)*2,int); me.edges.foreach_get("vertices",e); e=e.reshape(-1,2); p=np.empty(n*3); me.vertices.foreach_get("co",p); p=p.reshape(-1,3)
    for _ in range(300):
        l=np.linalg.norm(p[e[:,0]]-p[e[:,1]],axis=1); bad=l>rest*most
        if not bad.any(): break
        t=np.zeros(n,bool); t[e[bad].ravel()]=True; s_=np.zeros((n,3)); c=np.zeros(n)
        for a,b in ((0,1),(1,0)): np.add.at(s_,e[:,a],p[e[:,b]]); np.add.at(c,e[:,a],1)
        p[t]=p[t]*0.3+0.7*(s_/np.maximum(1,c)[:,None])[t]
    me.vertices.foreach_set("co",p.ravel()); me.update()
def lift(m,o,gap,most=0.05):
    for v in o.data.vertices:
        hit,n,i,d=m.bvh.find_nearest(v.co,most)
        if hit is not None:
            s=(v.co-hit).dot(n)
            if s<gap and d<most: v.co=hit+n*gap
Maker.lift=lift
def drape(m,material,trim,neck,a0,a1,long,inner=0.095,N=90,R=34,frames=60,stiff=14,bend=1.0,rim=0.0042,gap=0.03,folds=9,depth=0.05,jag=None):
    """A cape: lies on the shoulders, then falls."""
    b=m.b; a=np.linspace(a0,a1,N); C=(0.0,b.j["neck"][2]-0.005); P=np.zeros((R,N,3))
    for k,t_ in enumerate(a):
        prev=neck+0.02; d=Vector((math.sin(t_),0,math.cos(t_))); s=0.0; pts=[]; L=long(t_) if callable(long) else long
        r=inner; h=None; fine=60; line=[]
        for i in range(fine):
            r=inner+i*0.006; hit=m.bvh.ray_cast(Vector((C[0]+d.x*r,neck+0.02,C[1]+d.z*r)),Vector((0,-1,0)),0.32)
            if hit[0] is None: break
            line.append((r,hit[0].y+gap))
            if len(line)>2 and line[-2][1]-line[-1][1]>0.012: break
        if not line: line=[(inner,neck)]
        line=[(q[0],max(q[1],line[-1][1])) for q in line]; end=line[-1][0]+0.012; h=line[-1][1]-0.01; line.append((end,h)); done=np.hypot(np.diff([q[0] for q in line]),np.diff([q[1] for q in line])).sum()
        n=max(4,int((L-done)/0.02)); line+=[(end+0.02+0.10*j/n+depth*math.sin(t_*folds)*j/n,h-(L-done)*j/n) for j in range(1,n+1)]
        q=np.array(line); s=np.concatenate([[0],np.cumsum(np.hypot(*np.diff(q,axis=0).T))]); u=np.linspace(0,s[-1],R); rr=np.interp(u,s,q[:,0]); yy=np.interp(u,s,q[:,1]); P[:,k]=np.stack([C[0]+d.x*rr,yy,C[1]+d.z*rr],1)
    o=m.grid("cape",P,False); pin=np.zeros(R*N); pin[:N*3]=1
    o=m.cloth(o,pin,frames=frames,stiff=stiff,bend=bend,mass=0.3); m.lift(o,0.022); soft(o,10); m.lift(o,0.012); soft(o,2); m.on='upper'; m.add(o,material,thick=0.004,sub=1)
    if trim: m.rims(o,rim,trim)
    m.on='all'; return o
def onto(m,pts,gap,dir=(0,0,-1),start=0.6):
    out=[]
    for x,q in pts:
        h=m.bvh.ray_cast(Vector((x,q,start)),Vector(dir))
        if h[0]: out.append(h[0]+h[1]*gap)
    return np.array(out)
def decal(m,x0,y0,wide,high,picture,mirror=False,out=0.0025,nx=26,ny=22,rim=1.0,push=0.0):
    """A drawn feature on the face: a smooth patch that keeps the big shape and none of the small."""
    U,V=np.meshgrid(np.linspace(-1,1,nx),np.linspace(1,-1,ny)); X=x0+U*wide/2; Y=y0+V*high/2; Z=np.full(X.shape,np.nan)
    for i in range(ny):
        for k in range(nx):
            h=m.bvh.ray_cast(Vector((X[i,k],Y[i,k],0.6)),Vector((0,0,-1)))
            if h[0]: Z[i,k]=h[0].z
    edge=(np.abs(U)>0.8*rim)|(np.abs(V)>0.75*rim); ok=~np.isnan(Z); A=lambda u,v:np.stack([np.ones_like(u),u,v,u*u,v*v,u*v],-1); g,*_=np.linalg.lstsq(A(U,V)[edge&ok],Z[edge&ok],rcond=None); F=A(U,V)@g
    q=np.nanmax(np.where(ok&edge,Z-F,-1)); F=F+max(0,min(q,0.004))+out+push; P=np.stack([X,Y,F],-1); f=[(i*nx+k,(i+1)*nx+k,(i+1)*nx+k+1,i*nx+k+1) for i in range(ny-1) for k in range(nx-1)]
    o=new("decal",P.reshape(-1,3),f); v,t,n=arrays(o); m.on="head"; m.rigid=np.array([0,m.b.j["eyeL"][1]+0.02,m.b.j["eyeL"][2]]); uv=np.stack([(-U if mirror else U)*0.5+0.5,V*0.5+0.5],-1).reshape(-1,2); m.put(v,t,n,dict(kind="decal",picture=picture,color="#ffffff"),uv); m.rigid=False; m.on="all"
def seam(m,P,material,up,out=0.0015):
    """Two pieces of cloth sewn together: a narrow welt with a stitched line beside it."""
    P=np.array(P,float); up=np.array(up,float); d=np.gradient(P,axis=0); side=np.cross(up,d); side/=np.maximum(1e-9,np.linalg.norm(side,axis=1))[:,None]; dark=dict(material); c=[int(material["color"][i:i+2],16) for i in (1,3,5)]; dark["color"]="#%02x%02x%02x"%tuple(int(x*0.62) for x in c); light=dict(kind="cloth",color="#%02x%02x%02x"%tuple(min(255,int(x*1.5+22)) for x in c))
    m.tube(P+up*out,0.0024,dark,up=up,flat=0.5,N=6)
    L=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]); at=lambda x,Q:np.stack([np.interp(x,L,Q[:,k]) for k in range(3)],-1); pts=P+side*0.0065+up*(out+0.0004); V=[];F=[]
    for a in np.arange(0.01,L[-1]-0.01,0.011):
        p,q,u,s_=at(a,pts),at(a+0.0065,pts),at(a,up),at(a,side); n=len(V); V+=[p-s_*0.0008+u*0.0006,p+s_*0.0008+u*0.0006,q+s_*0.0008+u*0.0006,q-s_*0.0008+u*0.0006]; F+=[(n,n+1,n+2),(n,n+2,n+3)]
    if V: V=np.array(V); nn=np.repeat([at(a,up) for a in np.arange(0.01,L[-1]-0.01,0.011)],4,axis=0); m.put(V.astype(np.float32),np.array(F),nn,light)
def front(m,pts,material,gap,back=False,out=0.0012):
    P=[];U=[]
    for x,q in pts:
        h=m.bvh.ray_cast(Vector((x,q,-0.6 if back else 0.6)),Vector((0,0,1 if back else -1)))
        if h[0]: P.append(h[0]+h[1]*gap); U.append(h[1])
    if len(P)>6: P=even(P) if not back else np.array(P); seam(m,P,material,np.array(U),out)
def even(P,n=8):
    P=np.array(P,float)
    for _ in range(n): Q=P.copy(); Q[1:-1]=P[1:-1]*0.4+0.3*(P[:-2]+P[2:]); Q[1:-1,2]=np.maximum(Q[1:-1,2],P[1:-1,2]-0.002); P=Q
    return P
def wrap(m,A,B,rad,turns,material,wide=0.02,gap=0.004,flat=0.25):
    """A strip wound round a limb from A to B."""
    A,B=np.array(A,float),np.array(B,float); u=(B-A)/np.linalg.norm(B-A); s=np.cross(u,[0,0,1.0]); s/=np.linalg.norm(s); t=np.cross(u,s); n=int(turns*26); P=[];U=[]
    for i in range(n):
        f=i/(n-1); w=f*turns*2*math.pi; d=s*math.cos(w)+t*math.sin(w); c=A+(B-A)*f; h=m.bvh.ray_cast(Vector(c+d*0.16),Vector(-d),0.16); r=(Vector(c+d*0.16)-h[0]).length if h[0] else 0.16-rad; r=min(max(0.16-r,rad*0.7),rad*1.6); P.append(c+d*(r+gap)); U.append(d)
    P=np.array(P); k=np.ones(5)/5; pad=np.concatenate([P[:1]]*2+[P]+[P[-1:]]*2); P=np.stack([np.convolve(pad[:,q],k,"valid") for q in range(3)],1); m.tube(P,wide,material,up=np.array(U),flat=flat,uvk=8)
def collar(m,material,trim,neck,rows,open_,cap=0.085,tip=0.0,rim=0.0038):
    b=m.b; cy=neck+0.012; th,rad,c,_=b.ring(cy,0.0,96,only=(b.arm<0)&(b.y<b.j["head"][1])); a=np.linspace(open_,2*math.pi-open_,70); rr=np.minimum(np.interp(a,th,rad,period=2*math.pi),cap); P=[]
    for h,o_ in rows: P.append(np.stack([c[0]+np.sin(a)*(rr+o_),cy+h-0.012*np.cos(a)-tip*np.cos(a)*max(0,h)/0.08,c[1]+np.cos(a)*(rr+o_)],1))
    o=m.grid("collar",np.array(P)[::-1],False); m.add(o,material,thick=0.005,sub=1); 
    if trim: m.rims(o,rim,trim)
def boots(m,material,sole,trim,top=None,off=0.02,rim=0.005,extra=0.012):
    b=m.b; used=np.isin(np.arange(len(b.p)),b.used)
    for L in "LR":
        s=np.sign(b.j["foot"+L][0]); on=used&(np.sign(b.p[:,0])==s); m.boot(L,0,0.010,material,sole); t=(top or b.j["shin"+L][1]-0.03); f=b.j["foot"+L][1]
        # The shaft is wide enough for the trouser leg inside it.
        rows=[]; 
        for i,h in enumerate(np.linspace(f-0.01,t,12)):
            q=b.cp[(np.abs(b.cp[:,1]-h)<0.02)&(np.sign(b.cp[:,0])==s)&(np.abs(b.cp[:,0])<0.4)][:,[0,2]]; q0=b.p[on&(np.abs(b.y-h)<0.02)&(b.arm<0)][:,[0,2]]; c=(q0.max(0)+q0.min(0))/2; a=np.arctan2(q0[:,0]-c[0],q0[:,1]-c[1]); r0=np.hypot(*(q0-c).T); th=np.arange(48)/48*2*math.pi; a2=np.arctan2(q[:,0]-c[0],q[:,1]-c[1]); r2=np.hypot(*(q-c).T); r2,a2=r0,a; R=np.array([ (r2*np.cos(np.minimum(1.5,np.abs((a2-x+math.pi)%(2*math.pi)-math.pi)))).max() for x in th]); w=extra+0.006+off*(0.6+0.4*math.sin(h*70)*0.25+0.5*(i/11)**2); rows.append(np.stack([c[0]+np.sin(th)*(R+w),np.full(48,h)+0.012*np.cos(th)*(i/11)**3,c[1]+np.cos(th)*(R+w)],1))
        o=m.grid("shaft",np.array(rows)[::-1],True); m.add(o,material,thick=0.003,sub=1)
        if trim: m.rims(o,rim,trim,pick=lambda q:q[1]>f+0.1)
        b.cut=t-0.03
def gloves(m,material,at=0.82):
    b=m.b; used=np.isin(np.arange(len(b.p)),b.used)
    for L in "LR":
        s=np.sign(b.j["foot"+L][0]); on=used&(np.sign(b.p[:,0])==s); g=m.shell("glove"+L,on&((b.arm>at)|((np.linalg.norm(b.p-b.j["middle1"+L],axis=1)<0.14)&(np.abs(b.p[:,0])>abs(b.j["hand"+L][0])-0.03))),0.0035,relax=0); m.add(g,material,thick=0.0015)
