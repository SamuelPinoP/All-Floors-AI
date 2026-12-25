// A car made one's own: another colour, a black roof line, a scoop in the bonnet, a spoiler and an open door.
export default async ({mod,draft,b,shapes,shoot,keep})=>{
  const V=mod.THREE.Vector3,Q=mod.THREE.Quaternion,view={turn:0.8,tilt:0.26,near:1.05,at:new V()};
  let d=draft; const part=(n)=>d.find(p=>p.name===n);
  b.show(d,null,'move'); shoot(view);
  d=mod.painted(d,part('Body').id,0,{color:'#8f1414',roughness:0.32},true);
  d=mod.painted(d,part('Bonnet').id,0,{color:'#121316',roughness:0.45},false);
  d=mod.painted(d,part('Boot').id,0,{color:'#121316',roughness:0.45},false);
  // a wide scoop in the middle of the bonnet
  const bon=part('Bonnet'),c=new mod.Clay(bon.skins.map(s=>s.geometry)); const box=c.box,mid=box.getCenter(new V());
  for(let k=0;k<7;k++)for(const x of [-0.12,-0.04,0.04,0.12])c.touch('pull',new V(mid.x+x,box.max.y-0.03,mid.z-0.12+k*0.05),0.17,0.33);
  c.touch('smooth',new V(mid.x,box.max.y,mid.z),0.5,1); c.touch('smooth',new V(mid.x,box.max.y,mid.z),0.5,1);
  d=mod.reshaped(d,bon.id,c.shaped());
  // a spoiler on the boot
  const boot=mod.boxOf([part('Boot')]),body=mod.boxOf([part('Body')]); console.log('boot',boot.min.toArray(),boot.max.toArray(),'body',body.max.y,body.min.z);
  let r=mod.added(d,'plate'); d=r.draft; const wing=r.id; d=mod.reshaped(d,wing,mod.formed(d.find(p=>p.id===wing).skins.map(s=>s.geometry),{swell:0,taper:0,twist:0,bend:14,smooth:0}));
  const y=body.max.y-0.075,z=body.min.z+0.27; d=mod.posed(d,wing,{position:[0,y,z],scale:[1.36,0.45,0.27],turn:new Q().setFromAxisAngle(new V(1,0,0),0.12).toArray()}); d=mod.painted(d,wing,0,{color:'#121316',roughness:0.4},false); d=mod.renamed(d,wing,'Spoiler');
  let q=mod.added(d,'box'); d=q.draft; d=mod.posed(d,q.id,{position:[0.42,y-0.085,z+0.03],scale:[0.035,0.17,0.15]}); d=mod.painted(d,q.id,0,{color:'#121316',roughness:0.4},false); d=mod.renamed(d,q.id,'Spoiler stand'); d=mod.mirrored(d,q.id).draft;
  d=mod.posed(d,part('Door FL').id,{turn:new Q().setFromAxisAngle(new V(0,1,0),-0.95).toArray()});
  b.show(d,part('Door FL').id,'turn'); shoot(view); b.show(d,null,'move'); shoot(view); shoot({...view,turn:2.5,tilt:0.3}); keep(d);
};
