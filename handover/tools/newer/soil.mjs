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

const {createGroundTextures,THREE}=require(bundle);const q=quality('medium');const p=new Practice({...q,pixelRatio:1},(t)=>console.log('trouble',t));const r=p.renderer;r.setSize(W,H,false);
const t=createGroundTextures(r,Number(process.env.SIZE||1024));
for(const job of scenes.split(',')){const [layer,metres,tile,x0='0',y0='0']=job.split('_').map(Number);
const m=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,depthTest:false,uniforms:{c:{value:t.colour},s:{value:t.shape},layer:{value:layer},k:{value:new THREE.Vector4(metres/tile,metres/tile*H/W,x0||0,y0||0)}},vertexShader:'out vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
fragmentShader:`precision highp float;precision highp sampler2DArray;uniform sampler2DArray c,s;uniform int layer;uniform vec4 k;in vec2 at;out vec4 o;void main(){vec3 u=vec3(at*k.xy+k.zw,float(layer));vec4 a=texture(c,u),b=texture(s,u);vec2 n=b.xy*2.-1.;vec3 N=normalize(vec3(n,sqrt(max(.05,1.-dot(n,n)))));float l=max(0.,dot(N,normalize(vec3(-.7,.5,.55))));vec3 col=a.rgb*a.rgb*(vec3(1.0,.86,.68)*3.2*l+vec3(.22,.27,.36)*b.a);o=vec4(pow(col/(1.+col*.4),vec3(1./2.2)),1.);}`});
const sc=new THREE.Scene();const mesh=new THREE.Mesh(new THREE.PlaneGeometry(2,2),m);mesh.frustumCulled=false;sc.add(mesh);r.toneMapping=THREE.NoToneMapping;r.setRenderTarget(null);r.render(sc,new THREE.Camera());save(`${prefix}-${job}.png`);}
process.exit(0);
