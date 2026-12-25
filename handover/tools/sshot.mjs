// node bshot.mjs <bundle> <out prefix> <scene> <building index[,index]> [angles] [WxH] : close-ups of buildings
import fs from 'node:fs';
let s=fs.readFileSync('shot.mjs','utf8');
const [,,b,p,scene,ids,angles='25',dim='960x640',dist='1.5',tag='']=process.argv;
s=s.replace("else if(m.startsWith('rim'))",`else if(m.startsWith('cam')){if(process.env.HOUR){view.rig.apply({...view.rig.settings,hour:+process.env.HOUR});view.air?.apply(view.rig.state,view.rig.settings);view.buildings.light(view.rig.state,false);view.lampLight.shine(view.rig.state.lamps);if(view.bounce){const q=view.rig.state,bo=Math.max(.05,q.lightDirection[1])*q.lightIntensity*.055;view.bounce.apply(q,[0,1,2].map(i=>q.haze[i]*.13*[1,1.05,.8][i]+q.light[i]*bo*[1,1.02,.66][i]),false)}if(view.lampHalos)view.lampHalos.opacity=view.rig.state.lamps*.4;view.rig.invalidate()}const [,x,z,h,tx,tz,th]=m.split('_').map(Number);const gy=(a,b)=>view.roadHeights?.at(a,b)?.y??view.ground(a,b);view.controls.minDistance=0.5;view.controls.maxPolarAngle=3;view.camera.position.set(x,gy(x,z)+h,z);view.controls.target.set(tx,gy(tx,tz)+th,tz);view.controls.update();step(1)}
  else if(m.startsWith('bld')){const [,i,a,k]=m.split('_');const o=view.preview.objects.filter(o=>o.kind===(process.env.KIND||'building')||o.prop_kind===process.env.KIND)[Number(i)];if(!o){continue}const an=Number(a)*Math.PI/180+o.rotation_y,r=Math.max(...o.size)*Number(k);const[x,y,z]=o.position;view.controls.minDistance=1;view.controls.maxPolarAngle=3;const ey=Number(process.env.EYE||0.55);view.camera.position.set(x+Math.sin(an)*r,Math.max(y+o.size[1]*ey,view.heightAt?0:-1e9),z+Math.cos(an)*r);view.controls.target.set(x,y+o.size[1]*Number(process.env.AIM||0.42),z);view.controls.update();step(1)}
  else if(m.startsWith('rim'))`);
fs.writeFileSync(`_ss_${tag}.mjs`,s);
const modes=process.env.KIND==='cam'?`cam_${angles}`:ids.split(',').flatMap(i=>angles.split(',').map(a=>`bld_${i}_${a}_${dist}`)).join(',');
process.argv=[process.argv[0],process.argv[1],b,p,scene,modes,dim,process.env.HOUR||''];
await import(`./_ss_${tag}.mjs`);
