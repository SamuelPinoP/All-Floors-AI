// per-frame cost after loading: node perf.mjs bundle scene quality
import fs from 'node:fs';
const [b,s,q]=process.argv.slice(2);
let src=fs.readFileSync('shot.mjs','utf8'); src=src.slice(0,src.indexOf("for(const s of scenes.split"));
src+=`
{const pv=JSON.parse(fs.readFileSync('previews/${s}.json'));const T=(n,f)=>{const t=Date.now();f();const px=new Uint8Array(4);glctx.readPixels(0,0,1,1,glctx.RGBA,glctx.UNSIGNED_BYTE,px);console.log(n,Date.now()-t,'ms')};
T('load',()=>view.load(pv));T('frame1',()=>step(1));T('frame2',()=>step(1));T('frame3',()=>step(1));view.startPlay();now+=1100;T('frame4',()=>step(1));T('play1',()=>step(1));T('play2',()=>step(1));T('play3',()=>step(1));process.exit(0)}`;
fs.writeFileSync('_perf.mjs',src);
