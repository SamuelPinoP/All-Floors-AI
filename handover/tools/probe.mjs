// node shot.mjs <bundle.cjs> <outPrefix> <scene,scene> [mode,mode] [WxH]
import { createRequire } from 'node:module'; import fs from 'node:fs'; import zlib from 'node:zlib';
const require=createRequire(import.meta.url);
const createGL=require('gl'); const {createCanvas,ImageData,Image}=require('@napi-rs/canvas'); const {PNG}=require('pngjs');
const [bundle,prefix,scenes,modes='edit,play',dim='1280x720',hour='']=process.argv.slice(2);
const [W,H]=dim.split('x').map(Number); const L={};
const listeners=(o)=>Object.assign(o,{_l:{},addEventListener(t,f){(this._l[t]??=[]).push(f)},removeEventListener(t,f){this._l[t]=(this._l[t]??[]).filter(x=>x!==f)},dispatchEvent(e){(this._l[e.type]??[]).forEach(f=>f(e))}});
let glctx=null;
// The app's own files, read from the newest checkout.
const PUBLIC=process.env.PUBLIC||'/work/all-floors-ai/frontend/public';
globalThis.fetch=async(u)=>{const b=fs.readFileSync(PUBLIC+u);return{ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)}};
const {loadImage}=require('@napi-rs/canvas');
function picture(){const o=listeners({style:{},width:0,height:0,complete:false});let at='';Object.defineProperty(o,'src',{get:()=>at,set(v){at=v;loadImage(v.startsWith('data:')?v:PUBLIC+v).then(i=>{const c=createCanvas(i.width,i.height);c.getContext('2d').drawImage(i,0,0);o._2d=c;o.width=o.naturalWidth=i.width;o.height=o.naturalHeight=i.height;o.complete=true;(o._l.load??[]).slice().forEach(f=>f.call(o,{type:'load'}))},e=>{console.log('img',v,e.message);o.dispatchEvent({type:'error'})})}});return o}
const dressed=async()=>{if(!view.crowd)return;for(let i=0;i<4;i++){await view.crowd.ready();await view.tailor.pictures.ready();await new Promise(r=>setTimeout(r,30))}step(1)};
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
const {SceneView}=require(bundle);
const host=listeners({clientWidth:W,clientHeight:H,appendChild(){},getBoundingClientRect(){return{left:0,top:0,width:W,height:H}},style:{}});
const save=(name)=>{const g=glctx;g.bindFramebuffer(g.FRAMEBUFFER,null);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)p.data[y*W*4+x]=x%4===3?255:b[(H-1-y)*W*4+x];fs.writeFileSync(name,PNG.sync.write(p))};
let stats=null; const view=new SceneView(host,{onSelect(){},onStats(s){stats=s}});
const quiet=(n,dt)=>{const o=view.finish??view.renderer,r=o.render;o.render=view.finish?()=>{}:function(sc,...a){if(sc!==view.scene)r.call(o,sc,...a)};step(n,dt);o.render=r};
const step=(n,dt=33)=>{view.rig?.clouds?.finish?.();view.bounce?.finish?.();for(let i=0;i<n;i++){now+=dt;const f=raf;raf=null;f&&f(now)}};
const {Date:D}=globalThis;
for(const s of scenes.split(',')){const t0=Date.now();const pv=JSON.parse(fs.readFileSync(`previews/${s}.json`));if(process.env.FLASH)view.weather.thunder=()=>Number(process.env.FLASH);if(process.env.WX){pv.lighting.weather=process.env.WX;pv.lighting.rain=process.env.WX!=='snow';if(process.env.WX==='storm')pv.wind={...(pv.wind??{direction:35,speed:1,time:0}),strength:.95}} if(process.env.ONLY)pv.objects=pv.objects.filter(o=>process.env.ONLY.split(',').includes(o.kind));view.load(pv);const t1=Date.now();step(1);console.log(' load',t1-t0,'first',Date.now()-t1);

const B=view.bounce,R=view.renderer,T3=require(bundle);
const [px,pz]=(process.env.P||'0,0').split(',').map(Number);view.controls.target.set(px,view.ground(px,pz),pz);view.camera.position.set(px+10,view.ground(px,pz)+8,pz+10);view.controls.update();step(1);if(process.env.HOUR){view.rig.apply({...view.rig.settings,hour:+process.env.HOUR});const q=view.rig.state,bo=Math.max(.05,q.lightDirection[1])*q.lightIntensity*.055;B.apply(q,[0,1,2].map(i=>q.haze[i]*.13*[1,1.05,.8][i]+q.light[i]*bo*[1,1.02,.66][i]),false);view.rig.invalidate()}step(1);step(1);
const at=B.atlases[B.front],w=at.width,h=at.height,buf=new Float32Array(w*h*4);R.readRenderTargetPixels&&0;
const g=glctx;R.setRenderTarget(at);g.readPixels(0,0,w,h,g.RGBA,g.FLOAT,buf);
const c=B.space.corner.value,e=B.space.extent.value,across=w/8,rows=h/across/4;console.log('box',c.toArray(),e.toArray(),'atlas',w,h,'sun',view.rig.state.lightDirection.map(v=>+v.toFixed(2)),'intensity',view.rig.state.lightIntensity,view.rig.state.skyIntensity);
const get=(x,y,z)=>{const i=Math.floor((x-c.x)/e.x*across),j=Math.floor((z-c.z)/e.z*across),k=Math.floor((y-c.y)/e.y*rows*8);const r=[];for(let q=0;q<4;q++){const X=(k%8)*across+i,Y=q*rows*across+Math.floor(k/8)*across+j;r.push([...buf.slice((Y*w+X)*4,(Y*w+X)*4+4)].map(v=>+v.toFixed(3)))}return r};
for(const dy of [2,4,8,16,28]){const y=view.ground(px,pz)+dy;const [m,E,U,S]=get(px,y,pz);const f=(n)=>[0,1,2].map(i=>((m[i]+(E[i]*n[0]+U[i]*n[1]+S[i]*n[2])*.6667)/Math.max(m[3],.01)).toFixed(2)).join(' ');console.log('+'+dy,'valid',m[3],'mean',m.slice(0,3).join(' '),'| up',f([0,1,0]),'| down',f([0,-1,0]),'| east',f([1,0,0]),'| west',f([-1,0,0]))}
// what the plain sky gives
const st=view.rig.state;const sky=(r)=>{const up=Math.max(0,r[1]),mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t),d=st.sunDirection,ts=r[0]*d[0]+r[1]*d[1]+r[2]*d[2],fl=Math.hypot(r[0],r[2])*Math.hypot(d[0],d[2])||1,sd=(r[0]*d[0]+r[2]*d[2])/fl*.5+.5,b=mix(st.horizon,st.zenith,1-Math.exp(-up*3.6)),band=Math.exp(-up*4.5)*sd*sd*.6+Math.max(0,ts)**10*.35;const bo=Math.max(.05,st.lightDirection[1])*st.lightIntensity*.055,gr=[0,1,2].map(i=>st.haze[i]*.13*[1,1.05,.8][i]+st.light[i]*bo*[1,1.02,.66][i]);const t=Math.min(1,Math.max(0,(-r[1]+.02)/.14)),be=t*t*(3-2*t);return mix(b.map((v,i)=>v+st.glow[i]*band),gr,be).map(v=>v*st.skyIntensity)};
for(const [nm,n] of [['up',[0,1,0]],['down',[0,-1,0]],['east',[1,0,0]],['west',[-1,0,0]]]){let q=[0,0,0],N=20000;for(let i=0;i<N;i++){const y=1-(i+.5)*2/N,t=i*2.39996323,f=Math.sqrt(1-y*y),r=[Math.cos(t)*f,y,Math.sin(t)*f],co=Math.max(0,r[0]*n[0]+r[1]*n[1]+r[2]*n[2]);const l=sky(r);for(let k=0;k<3;k++)q[k]+=l[k]*co*4/N}console.log('sky',nm,q.map(v=>v.toFixed(2)).join(' '))}
process.exit(0)}
