// node shot.mjs <bundle.cjs> <outPrefix> <scene,scene> [mode,mode] [WxH]
let seeded=7;Math.random=()=>{seeded=(seeded*16807)%2147483647;return (seeded-1)/2147483646};
import { createRequire } from 'node:module'; import fs from 'node:fs'; import zlib from 'node:zlib';
const require=createRequire(import.meta.url);
const createGL=require('gl'); const {createCanvas,ImageData,Image}=require('@napi-rs/canvas'); const {PNG}=require('pngjs');
const [bundle,prefix,scenes,modes='edit,play',dim='1280x720',hour='']=process.argv.slice(2);
const [W,H]=dim.split('x').map(Number); const L={};
const listeners=(o)=>Object.assign(o,{_l:{},addEventListener(t,f){(this._l[t]??=[]).push(f)},removeEventListener(t,f){this._l[t]=(this._l[t]??[]).filter(x=>x!==f)},dispatchEvent(e){(this._l[e.type]??[]).forEach(f=>f(e))}});
let glctx=null;
// The app's own files, read from the newest checkout.
const PUBLIC=process.env.PUBLIC||(process.env.REPO||'.')+'/frontend/public';
const netFetch=globalThis.fetch;globalThis.ProgressEvent??=class{};globalThis.Request=class{constructor(u){this.url=String(u?.url??u)}};globalThis.fetch=async(r)=>{const u=String(r?.url??r);if(u.startsWith('blob:'))return netFetch(u);return new Response(fs.readFileSync(PUBLIC+u.replace(/^https?:..[^/]+/,'')),{status:200})};globalThis.createImageBitmap=async(b)=>{const i=await loadImage(Buffer.from(await b.arrayBuffer()));const c=createCanvas(i.width,i.height);c.getContext('2d').drawImage(i,0,0);c.close=()=>{};return c};
const {loadImage}=require('@napi-rs/canvas');
function picture(){const o=listeners({style:{},width:0,height:0,complete:false});let at='';Object.defineProperty(o,'src',{get:()=>at,set(v){at=v;loadImage(v.startsWith('data:')?v:PUBLIC+v).then(i=>{const c=createCanvas(i.width,i.height);c.getContext('2d').drawImage(i,0,0);o._2d=c;o.width=o.naturalWidth=i.width;o.height=o.naturalHeight=i.height;o.complete=true;(o._l.load??[]).slice().forEach(f=>f.call(o,{type:'load'}))},e=>{console.log('img',v,e.message);o.dispatchEvent({type:'error'})})}});return o}

function glCanvas(){const c=listeners({width:W,height:H,style:{},className:'',nodeName:'CANVAS',clientWidth:W,clientHeight:H,setAttribute(){},remove(){},getRootNode(){return globalThis.document},ownerDocument:null,setPointerCapture(){},releasePointerCapture(){},getBoundingClientRect(){return{left:0,top:0,width:W,height:H}},
 getContext(t,a){ if(!t.startsWith('webgl')) {this._2d??=createCanvas(this.width,this.height); if(this._2d.width!==this.width||this._2d.height!==this.height){this._2d.width=this.width;this._2d.height=this.height} return this._2d.getContext(t)}
  if(t!=='webgl2')return null; if(!glctx){glctx=createGL(W,H,{...a,preserveDrawingBuffer:true},{contextType:'webgl2',backend:process.env.GLB||'swiftshader'});
   const ti=glctx.texImage2D.bind(glctx),ts=glctx.texSubImage2D.bind(glctx);
   const px=(s)=>{const c=s._2d??s;const d=c.getContext('2d').getImageData(0,0,c.width,c.height);return [c.width,c.height,new Uint8Array(d.data.buffer)]};
   glctx.texImage2D=(...a)=>{const s=a[a.length-1]; if(a.length===6&&s&&typeof s==='object'&&!ArrayBuffer.isView(s)){const[w,h,d]=px(s);const flip=glctx.getParameter(glctx.UNPACK_FLIP_Y_WEBGL);return ti(a[0],a[1],a[2],w,h,0,a[3],a[4],d)}return ti(...a)};
   glctx.texSubImage2D=(...a)=>{const s=a[a.length-1]; if(a.length===7&&s&&typeof s==='object'&&!ArrayBuffer.isView(s)){const[w,h,d]=px(s);return ts(a[0],a[1],a[2],a[3],w,h,a[4],a[5],d)}return ts(...a)};
   glctx.canvas=c}
  return glctx}});return c}
const doc=listeners({querySelector:()=>null,getElementById:()=>null,createElementNS:(n,t)=>doc.createElement(t),createElement:(t)=>t==='canvas'?glCanvas():t==='img'?picture():listeners({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},documentElement:{style:{}},hidden:false,visibilityState:'visible'});
globalThis.localStorage={getItem:(k)=>k==='p2w-quality'?(process.env.Q||'high'):null,setItem(){}};
let raf=null; const win=listeners({devicePixelRatio:1,innerWidth:W,innerHeight:H});
Object.assign(globalThis,{document:doc,window:Object.assign(win,{document:doc}),self:globalThis,ImageData,ResizeObserver:class{observe(){}disconnect(){}unobserve(){}},requestAnimationFrame:(f)=>{raf=f;return 1},cancelAnimationFrame(){raf=null},atob:(s)=>Buffer.from(s,'base64').toString('latin1')});
let now=1000; performance.now=()=>now; 
const {Practice,quality,allHere:all_here}=require(bundle);
const save=(name)=>{const g=glctx;g.bindFramebuffer(g.FRAMEBUFFER,null);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)p.data[y*W*4+x]=x%4===3?255:b[(H-1-y)*W*4+x];fs.writeFileSync(name,PNG.sync.write(p))};
const all=JSON.parse(fs.readFileSync(process.env.SPECS));
const q=quality(process.env.Q||'medium');const p=new Practice({...q,pixelRatio:1},(t)=>console.log('trouble',t));Object.assign(p.canvas,{clientWidth:W,clientHeight:H});p.fit();
if(process.env.REEL){p.dispose();glctx=null;const {Reel}=require(bundle);const r=new Reel(process.env.REEL==='still',(t)=>console.log('trouble',t));const pages=scenes.split(',').map((i)=>{const c=createCanvas(W,H);Object.assign(c,{clientWidth:W,clientHeight:H,dataset:{}});const real2=c.getContext('2d');c.getContext=()=>({drawImage(){const g=glctx,b=new Uint8Array(W*H*4);g.bindFramebuffer(g.FRAMEBUFFER,null);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const d=real2.createImageData(W,H);for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)d.data[y*W*4+x]=x%4===3?255:b[(H-1-y)*W*4+x];real2.putImageData(d,0,0)}});const sp={id:'s1',name:'x',key:'q',element:'ice',way:'throw',aim:'enemy',count:12,damage:0,reach:45,cooldown:0,...all[Number(i)]};const stop=r.show(sp,c);return {c,i,stop}});
 const tick=async(n)=>{for(let k=0;k<n;k++){const f=raf;raf=null;now+=16.7;f?.(now);if(k%10===0)await new Promise(s=>setTimeout(s,4))}};await new Promise(s=>setTimeout(s,900));const t0=Date.now();await tick(Number(modes));console.log('ms',Date.now()-t0);for(const {c,i} of pages)fs.writeFileSync(`${prefix}-r${i}.png`,c.toBuffer('image/png'));pages[0].stop();await tick(4);r.dispose();process.exit(0)}
if(process.env.FIGHT){const [glb,...secs]=process.env.FIGHT.split(',');const thing=all[Number(scenes)];p.fight(thing,async()=>new Blob([fs.readFileSync(glb)]));for(let k=0;k<60&&!p.booth.doll;k++)await new Promise(r=>setTimeout(r,100));console.log('doll',Boolean(p.booth.doll));const rend=p.finish??p.renderer,real=rend.render;let t=0;for(const sec of secs){rend.render=()=>{};for(;t<Number(sec);t+=1/60)p.draw(1/60);rend.render=real;p.draw(1/60);t+=1/60;save(`${prefix}-f${sec}.png`);const f=p.booth.round.fight.foes[0].foe;console.log(sec,f.doing,f.x.toFixed(2),f.pace.toFixed(2))}p.dispose();process.exit(0)}
const rend=p.finish??p.renderer,real=rend.render;
for(const job of scenes.split(',')){const [i,sec]=job.split('_');const sp={id:'s1',name:'x',key:'q',element:'ice',way:'throw',aim:'enemy',count:12,damage:0,reach:45,cooldown:0,...all[Number(i)]};
 if(process.env.ALL){if(globalThis.bt)p.close(globalThis.bt);globalThis.bt=p.open(all_here(sp));p.booth=null;p.booth=globalThis.bt;p.booth.round.show?.(all_here(sp))}else p.show(sp);await p.ready;p.booth.round.rest=0;const n=Math.round(Number(sec)*60);rend.render=()=>{};for(let k=0;k<n;k++)p.draw(1/60);rend.render=real;p.draw(1/60);save(`${prefix}-${job}.png`);console.log(i,p.booth.round.fight.casts.map(c=>c.bolts.map(b=>b.state).join(' ')).join('|'))}
p.dispose();process.exit(0);
