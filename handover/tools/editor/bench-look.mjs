export default async ({mod,draft,b,shoot,keep})=>{
  const V=mod.THREE.Vector3,at=new V(),view={turn:0.7,tilt:0.32,near:1,at};
  b.show(draft,null,'move'); shoot(view);
  const first=draft[Math.min(1,draft.length-1)];
  b.show(draft,first.id,'move'); shoot(view);
  let d=mod.painted(draft,first.id,0,{color:'#c01818'},false); b.show(d,first.id,'turn'); shoot(view); keep(d);
};
