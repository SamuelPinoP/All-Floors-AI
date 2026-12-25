// node look.mjs <bundle> <out.png> <preview.json> <WxH> x_y_z_tx_ty_tz[_firstperson] : one picture from an exact spot. Q quality, HOUR, WAIT_KEEP
import fs from 'node:fs';
let s=fs.readFileSync('shot.mjs','utf8'); const [,,b,out,scene,dim,cam]=process.argv, tag=out.replace(/\W/g,'');
s=s.replace("else if(m.startsWith('rim'))",`else if(m.startsWith('abs')){if(process.env.HOUR){const pvv=view.preview;view.rig.apply({...view.rig.settings,hour:+process.env.HOUR});view.air?.apply(view.rig.state,view.rig.settings);view.buildings.light(view.rig.state,false);view.lampLight.shine(view.rig.state.lamps);if(view.bounce){const q=view.rig.state,bo=Math.max(.05,q.lightDirection[1])*q.lightIntensity*.055;view.bounce.apply(q,[0,1,2].map(i=>q.haze[i]*.13*[1,1.05,.8][i]+q.light[i]*bo*[1,1.02,.66][i]),false)}if(view.lampHalos)view.lampHalos.opacity=view.rig.state.lamps*.4;view.rig.invalidate()}
 for(const one of process.env.CAM.split(';')){const t9=Date.now();const [nm,cc]=one.includes(':')?one.split(':'):['',one];const c=cc.split('_').map(Number);view.controls.minDistance=0.02;view.controls.maxPolarAngle=3.1;view.camera.near=0.1;view.camera.updateProjectionMatrix();view.camera.position.set(...c.slice(0,3));view.controls.target.set(...c.slice(3,6));view.controls.update();const keep=view.keepCameraAboveGround;view.keepCameraAboveGround=()=>{};step(1);save(nm?process.env.OUTFILE.replace('.png','-'+nm+'.png'):process.env.OUTFILE);console.log(nm,Date.now()-t9)}process.exit(0)}
 else if(m.startsWith('rim'))`).replace("`previews/${s}.json`","s");
fs.writeFileSync(`_lk_${tag}.mjs`,s); process.env.CAM=cam; process.env.OUTFILE=out;
process.on('exit',()=>fs.rmSync(`_lk_${tag}.mjs`,{force:true}));
process.argv=[process.argv[0],process.argv[1],b,out,scene,'abs',dim];
await import(`./_lk_${tag}.mjs`);
