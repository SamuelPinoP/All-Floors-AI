// node bshot.mjs <bundle> <out prefix> <scene> <building index[,index]> [angles] [WxH] : close-ups of buildings
import fs from 'node:fs';
let s=fs.readFileSync('shot.mjs','utf8');
const [,,b,p,scene,ids,angles='25',dim='960x640',dist='1.5',hour='']=process.argv;
s=s.replace("else if(m.startsWith('rim'))",`else if(m.startsWith('bld')){const [,i,a,k]=m.split('_');const o=view.preview.objects.filter(o=>o.kind==='building')[Number(i)];if(!o){continue}const an=Number(a)*Math.PI/180+o.rotation_y,r=Math.max(...o.size)*Number(k);const[x,y,z]=o.position;view.controls.minDistance=1;view.controls.maxPolarAngle=3;const ey=Number(process.env.EYE||0.55);view.camera.position.set(x+Math.sin(an)*r,Math.max(y+o.size[1]*ey,view.heightAt?0:-1e9),z+Math.cos(an)*r);view.controls.target.set(x,y+o.size[1]*Number(process.env.AIM||0.42),z);view.controls.update();step(1)}
  else if(m.startsWith('rim'))`);
fs.writeFileSync('_bshot.mjs',s);
const modes=ids.split(',').flatMap(i=>angles.split(',').map(a=>`bld_${i}_${a}_${dist}`)).join(',');
process.argv=[process.argv[0],process.argv[1],b,p,scene,modes,dim];
await import('./_bshot.mjs');
