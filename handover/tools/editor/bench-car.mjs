export default async ({mod,draft,b,poses,shapes,shoot,keep,c})=>{
  const V=mod.THREE.Vector3,view={turn:0.75,tilt:0.3,near:1,at:new V()};
  let d=draft; const part=(n)=>d.find(p=>p.name===n);
  b.show(d,null,'move'); shoot(view);
  // what the middle of the picture hits
  for(const [x,y] of [[0,0],[-0.3,0],[0.2,0.05],[-0.5,-0.2],[0.9,0.9]]){const h=b.pick(x,y);console.log('  pick',x,y,h&&d.find(p=>p.id===h.id).name,h?.skin)}
  // open the left door and paint it
  const Q=mod.THREE.Quaternion;
  d=mod.painted(d,part('Door FL').id,0,{color:'#b3261e'},false);
  d=mod.posed(d,part('Door FL').id,{turn:new Q().setFromAxisAngle(new V(0,1,0),-0.9).toArray()});
  b.show(d,part('Door FL').id,'turn'); shoot(view);
  // sculpt a scoop into the bonnet
  b.show(d,part('Bonnet').id,'sculpt'); b.draw(view,1100,700);
  let hit=null; for(let y=0.3;y>-0.6&&!hit;y-=0.02)for(let x=-0.8;x<0.5&&!hit;x+=0.02){const h=b.pick(x,y);if(h&&h.id===part('Bonnet').id)hit=[x+0.1,y-0.06]}
  console.log('  bonnet at',hit); let t=Date.now(); const br={brush:'pull',reach:0.16,strength:1};
  console.log('  hover',b.hover(...hit,0.16),'first touch',b.touch(...hit,br,true),Date.now()-t,'ms'); t=Date.now();
  for(let i=0;i<14;i++)b.touch(hit[0]+0.004*i,hit[1]-0.002*i,br,false); console.log('  14 touches',Date.now()-t,'ms'); shoot(view); b.lift();
  console.log('  lifted',shapes.length); d=mod.reshaped(d,shapes[0][0],shapes[0][1]);
  // the body, which is the largest part
  t=Date.now(); const body=part('Body'); const f=mod.formed(body.skins.map(s=>s.geometry),{swell:0,taper:0,twist:0,bend:0,smooth:0}); console.log('  body kneaded in',Date.now()-t,'ms');
  // a spoiler made of a plate, two boxes, mirrored
  let r=mod.added(d,'plate'); d=r.draft; d=mod.posed(d,r.id,{position:[0,1.42,-2.0],scale:[1.5,0.5,0.28]}); d=mod.painted(d,r.id,0,{color:'#b3261e',roughness:0.35},false); d=mod.renamed(d,r.id,'Spoiler');
  let q=mod.added(d,'box'); d=q.draft; d=mod.posed(d,q.id,{position:[0.5,1.33,-2.0],scale:[0.05,0.18,0.16]}); d=mod.painted(d,q.id,0,{color:'#1b1c1f'},false); d=mod.mirrored(d,q.id).draft;
  b.show(d,r.id,'move'); shoot({...view,turn:2.6,tilt:0.35}); b.show(d,null,'move'); shoot({...view,turn:2.6,tilt:0.35}); shoot(view); keep(d);
};
