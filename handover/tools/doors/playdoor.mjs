// node look.mjs <bundle> <out.png> <preview.json> <WxH> x_y_z_tx_ty_tz[_firstperson] : one picture from an exact spot. Q quality, HOUR, WAIT_KEEP
import fs from 'node:fs';
let s=fs.readFileSync('shot.mjs','utf8'); const [,,b,out,scene,dim,cam]=process.argv, tag=out.replace(/\W/g,'');
s=s.replace("else if(m.startsWith('rim'))",`else if(m.startsWith('abs')){
 view.startPlay();await new Promise(r=>setTimeout(r,+(process.env.WAIT??2500)));
 // name:x_z_yaw_pitch_first|keys*frames|...;
 const calm=(n,dt=33)=>{const o=view.finish??view.renderer,r=o.render;o.render=view.finish?()=>{}:function(sc,...a){if(sc!==view.scene)r.call(o,sc,...a)};step(n,dt);o.render=r};
 for(const one of process.env.CAM.split(';')){const t9=Date.now();const [nm,...acts]=one.split('|');const [name,cc]=nm.split(':');if(cc){const [x,z,yaw,pitch=0.1,first=0]=cc.split('_').map(Number);const p=view.getPlayPosition();view.restorePlayPosition({...p,x,z,y:undefined,yaw:yaw*Math.PI/180,pitch,firstPerson:!!first})}
  for(const act of acts){const [k,n='10']=act.split('*');if(k==='E'){view.useNearby();continue}if(k.startsWith('yaw')){view.walkYaw=Number(k.slice(3))*Math.PI/180}else if(k!=='-')for(const q of k.split('+'))view.playKeys.add(q);calm(Number(n));view.playKeys.clear()}
  now+=1100;calm(2);step(1);save(process.env.OUTFILE.replace('.png','-'+name+'.png'));console.log(name,Date.now()-t9,JSON.stringify(view.getPlayPosition()),view.nearby,view.walk.on)}
 process.exit(0)}
 else if(m.startsWith('rim'))`).replace("`previews/${s}.json`","s");
fs.writeFileSync(`_lk_${tag}.mjs`,s); process.env.CAM=cam; process.env.OUTFILE=out;
process.on('exit',()=>fs.rmSync(`_lk_${tag}.mjs`,{force:true}));
process.argv=[process.argv[0],process.argv[1],b,out,scene,'abs',dim];
await import(`./_lk_${tag}.mjs`);
