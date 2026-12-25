// wind.mjs <bundle> <out folder> <scene> <mode> <WxH> <from> <to> <fps> : frames of the wind, drawn by the real viewport
import fs from 'node:fs';
let s=fs.readFileSync('shot.mjs','utf8'); const [,,b,out,scene,mode,dim,from,to,fps]=process.argv; fs.mkdirSync(out,{recursive:true});
s=s.replace("  save(`${prefix}-${s}-${m}.png`);coverTris()}",`  {const start=view.foliageWind.time.value;for(let i=${from};i<${to};i++){view.foliageWind.time.value=start+i/${fps};step(1,0.01);save('${out}/f'+String(i).padStart(4,'0')+'.png')}}}`);
if(process.env.WIND)s=s.replace("view.load(pv);","pv.wind={direction:35,speed:1,time:0,...(pv.wind??{}),strength:"+process.env.WIND+"};view.load(pv);");const n='_w'+from+'.mjs';fs.writeFileSync(n,s);process.argv=[process.argv[0],process.argv[1],b,out+'/x',scene,mode,dim];await import('./'+n);
