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
const netFetch=globalThis.fetch;globalThis.ProgressEvent??=class{};globalThis.Request=class{constructor(u){this.url=String(u?.url??u)}};globalThis.fetch=async(r)=>{const u=String(r?.url??r);if(u.startsWith('blob:'))return netFetch(u);return new Response(fs.readFileSync(PUBLIC+u.replace(/^https?:..[^/]+/,'')),{status:200})};globalThis.createImageBitmap=async(b)=>{const i=await loadImage(Buffer.from(await b.arrayBuffer()));const c=createCanvas(i.width,i.height);c.getContext('2d').drawImage(i,0,0);c.close=()=>{};return c};
const {loadImage}=require('@napi-rs/canvas');
function picture(){const o=listeners({style:{},width:0,height:0,complete:false});let at='';Object.defineProperty(o,'src',{get:()=>at,set(v){at=v;loadImage(v.startsWith('data:')?v:PUBLIC+v).then(i=>{const c=createCanvas(i.width,i.height);c.getContext('2d').drawImage(i,0,0);o._2d=c;o.width=o.naturalWidth=i.width;o.height=o.naturalHeight=i.height;o.complete=true;(o._l.load??[]).slice().forEach(f=>f.call(o,{type:'load'}))},e=>{console.log('img',v,e.message);o.dispatchEvent({type:'error'})})}});return o}
const dressed=async()=>{if(!view.crowd||process.env.ALONE)return;for(let i=0;i<4;i++){await view.crowd.ready();await view.tailor.pictures.ready();await new Promise(r=>setTimeout(r,30))}step(1)};
function glCanvas(){const c=listeners({width:W,height:H,style:{},className:'',nodeName:'CANVAS',clientWidth:W,clientHeight:H,setAttribute(){},remove(){},getRootNode(){return globalThis.document},ownerDocument:null,setPointerCapture(){},releasePointerCapture(){},getBoundingClientRect(){return{left:0,top:0,width:W,height:H}},
 getContext(t,a){ if(!t.startsWith('webgl')) {this._2d??=createCanvas(this.width,this.height); if(this._2d.width!==this.width||this._2d.height!==this.height){this._2d.width=this.width;this._2d.height=this.height} return this._2d.getContext(t)}
  if(t!=='webgl2')return null; if(this._gl)return this._gl; {const [CW,CH]=globalThis.__size??[W,H];glctx=createGL(CW,CH,{...a,preserveDrawingBuffer:true},{contextType:'webgl2',backend:process.env.GLB||'swiftshader'});
   const ti=glctx.texImage2D.bind(glctx),ts=glctx.texSubImage2D.bind(glctx);
   const px=(s)=>{const c=s._2d??s;const d=c.getContext('2d').getImageData(0,0,c.width,c.height);return [c.width,c.height,new Uint8Array(d.data.buffer)]};
   glctx.texImage2D=(...a)=>{const s=a[a.length-1]; if(a.length===6&&s&&typeof s==='object'&&!ArrayBuffer.isView(s)){const[w,h,d]=px(s);const flip=glctx.getParameter(glctx.UNPACK_FLIP_Y_WEBGL);return ti(a[0],a[1],a[2],w,h,0,a[3],a[4],d)}return ti(...a)};
   glctx.texSubImage2D=(...a)=>{const s=a[a.length-1]; if(a.length===7&&s&&typeof s==='object'&&!ArrayBuffer.isView(s)){const[w,h,d]=px(s);return ts(a[0],a[1],a[2],a[3],w,h,a[4],a[5],d)}return ts(...a)};
   glctx.canvas=c}
  this._gl=glctx;return glctx}});c.toBlob=(cb)=>{const g=c._gl,[w,h]=globalThis.__size;const b=new Uint8Array(w*h*4);g.bindFramebuffer(g.FRAMEBUFFER,null);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:w,height:h});for(let y=0;y<h;y++)for(let x=0;x<w*4;x++)p.data[y*w*4+x]=x%4===3?255:b[(h-1-y)*w*4+x];fs.writeFileSync(globalThis.__photo,PNG.sync.write(p));cb({size:1})};return c}
const doc=listeners({querySelector:()=>null,getElementById:()=>null,createElementNS:(n,t)=>doc.createElement(t),createElement:(t)=>t==='canvas'?glCanvas():t==='img'?picture():listeners({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},documentElement:{style:{}},hidden:false,visibilityState:'visible'});
globalThis.localStorage={getItem:(k)=>k==='p2w-quality'?(process.env.Q||'high'):null,setItem(){}};
let raf=null; const win=listeners({devicePixelRatio:1,innerWidth:W,innerHeight:H});
Object.assign(globalThis,{document:doc,window:Object.assign(win,{document:doc}),self:globalThis,ImageData,ResizeObserver:class{observe(){}disconnect(){}unobserve(){}},requestAnimationFrame:(f)=>{raf=f;return 1},cancelAnimationFrame(){raf=null},atob:(s)=>Buffer.from(s,'base64').toString('latin1')});
let now=1000; performance.now=()=>now; 
const {SceneView}=require(bundle);
const host=listeners({clientWidth:W,clientHeight:H,appendChild(){},getBoundingClientRect(){return{left:0,top:0,width:W,height:H}},style:{}});
const save=(name)=>{const g=glctx;g.bindFramebuffer(g.FRAMEBUFFER,null);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)p.data[y*W*4+x]=x%4===3?255:b[(H-1-y)*W*4+x];fs.writeFileSync(name,PNG.sync.write(p))};
let stats=null; const view=new SceneView(host,{onSelect(){},onStats(s){stats=s}});
globalThis.HTMLInputElement=class{};const quiet=(n,dt)=>{const o=view.finish??view.renderer,r=o.render;o.render=view.finish?()=>{}:function(sc,...a){if(sc!==view.scene)r.call(o,sc,...a)};step(n,dt);o.render=r};
const step=(n,dt=33)=>{view.rig?.clouds?.finish?.();view.bounce?.finish?.();for(let i=0;i<n;i++){now+=dt;const f=raf;raf=null;f&&f(now)}};
const {Date:D}=globalThis;

const pv=JSON.parse(fs.readFileSync(`previews/${scenes}.json`));view.load(pv);await view.rocks?.ready;step(1);
view.startPlay();await new Promise(r=>setTimeout(r,50));await dressed();now+=1000;step(3,50);
const first=view.startPhoto((s)=>console.log('changed',JSON.stringify(s)));console.log('photo',JSON.stringify(first));
view.setPhoto({...first,...JSON.parse(process.env.SET||'{}')});
if(process.env.FLY){const [dx,dy,dz,yaw,pitch]=process.env.FLY.split(',').map(Number);view.camera.position.x+=dx;view.camera.position.y+=dy;view.camera.position.z+=dz;view.flight.yaw+=yaw;view.flight.pitch+=pitch}
step(2,16);save(prefix+'-live.png');
const [sw,sh]=(process.env.SIZE||'960x540').split('x').map(Number);globalThis.__size=[sw,sh];globalThis.__photo=prefix+'-photo.png';
const SV=require(bundle).SceneView,main=glctx;
const t0=Date.now();try{await view.takePhoto();console.log('took',Date.now()-t0)}catch(e){console.log('failed',e.stack.slice(0,800))}
glctx=main;view.stopPhoto();now+=50;step(2);save(prefix+'-after.png');process.exit(0)
