import { createRequire } from 'node:module'; import fs from 'node:fs'; import zlib from 'node:zlib';
const require=createRequire(import.meta.url);
const createGL=require('gl'); const {createCanvas,ImageData,Image}=require('@napi-rs/canvas'); const {PNG}=require('pngjs');
const [out,...views]=process.argv.slice(2); const [W,H]=(process.env.WH||'640x360').split('x').map(Number); const L={};
const listeners=(o)=>Object.assign(o,{_l:{},addEventListener(t,f){(this._l[t]??=[]).push(f)},removeEventListener(t,f){this._l[t]=(this._l[t]??[]).filter(x=>x!==f)},dispatchEvent(e){(this._l[e.type]??[]).forEach(f=>f(e))}});
let glctx=null;
function glCanvas(){const c=listeners({width:W,height:H,style:{},className:'',nodeName:'CANVAS',clientWidth:W,clientHeight:H,setAttribute(){},remove(){},getRootNode(){return globalThis.document},ownerDocument:null,setPointerCapture(){},releasePointerCapture(){},getBoundingClientRect(){return{left:0,top:0,width:W,height:H}},
 getContext(t,a){ if(!t.startsWith('webgl')) {this._2d??=createCanvas(this.width,this.height); if(this._2d.width!==this.width||this._2d.height!==this.height){this._2d.width=this.width;this._2d.height=this.height} return this._2d.getContext(t)}
  if(t!=='webgl2')return null; if(!glctx){glctx=createGL(W,H,{...a,preserveDrawingBuffer:true},{contextType:'webgl2',backend:process.env.GLB||'swiftshader'});
   const ti=glctx.texImage2D.bind(glctx),ts=glctx.texSubImage2D.bind(glctx);
   const px=(s)=>{const c=s._2d??s;const d=c.getContext('2d').getImageData(0,0,c.width,c.height);return [c.width,c.height,new Uint8Array(d.data.buffer)]};
   glctx.texImage2D=(...a)=>{const s=a[a.length-1]; if(a.length===6&&s&&typeof s==='object'&&!ArrayBuffer.isView(s)){const[w,h,d]=px(s);const flip=glctx.getParameter(glctx.UNPACK_FLIP_Y_WEBGL);return ti(a[0],a[1],a[2],w,h,0,a[3],a[4],d)}return ti(...a)};
   glctx.texSubImage2D=(...a)=>{const s=a[a.length-1]; if(a.length===7&&s&&typeof s==='object'&&!ArrayBuffer.isView(s)){const[w,h,d]=px(s);return ts(a[0],a[1],a[2],a[3],w,h,a[4],a[5],d)}return ts(...a)};
   glctx.canvas=c}
  return glctx}});return c}
const doc=listeners({querySelector:()=>null,getElementById:()=>null,createElementNS:(n,t)=>doc.createElement(t),createElement:(t)=>t==='canvas'?glCanvas():listeners({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},documentElement:{style:{}},hidden:false,visibilityState:'visible'});
globalThis.localStorage={getItem:(k)=>k==='p2w-quality'?(process.env.Q||'high'):null,setItem(){}};
let raf=null; const win=listeners({devicePixelRatio:1,innerWidth:W,innerHeight:H});
Object.assign(globalThis,{document:doc,window:Object.assign(win,{document:doc}),self:globalThis,ImageData,ResizeObserver:class{observe(){}disconnect(){}unobserve(){}},requestAnimationFrame:(f)=>{raf=f;return 1},cancelAnimationFrame(){raf=null},atob:(s)=>Buffer.from(s,'base64').toString('latin1')});
let now=1000; performance.now=()=>now; 
const {THREE,drawSprigs,sprigShape}=require('./sprig.cjs');
const canvas=glCanvas(); const renderer=new THREE.WebGLRenderer({canvas,context:canvas.getContext('webgl2',{})}); renderer.setSize(W,H,false);
const side=+(process.env.SIDE||1024); let t=Date.now(); console.log('triangles',sprigShape(0).index.count/3,'made',Date.now()-t); const D=globalThis.Date; t=D.now();
const s=drawSprigs(renderer,side,1); console.log('drawn',D.now()-t);
for(const k of [0,1]){const b=new Uint8Array(side*side*4);renderer.readRenderTargetPixels(s,0,0,side,side,b,undefined,k);const g=glctx;console.log('error',g.getError());
 let cover=0;for(let i=3;i<b.length;i+=4)cover+=b[i]/255;console.log('cover',(cover/side/side).toFixed(2));
 const p=new PNG({width:side,height:side});for(let y=0;y<side;y++)for(let x=0;x<side;x++){const i=((side-1-y)*side+x)*4,o=(y*side+x)*4,a=b[i+3]/255;for(let c=0;c<3;c++){let v=b[i+c];if(!k&&!process.env.RAW)v=Math.round(255*Math.pow(Math.min(1,(v/255)**2*2*[0.22,0.34,0.10][c]*2.2),1/2.2));p.data[o+c]=v*a+(1-a)*(k?0:225)}p.data[o+3]=255}
 fs.writeFileSync(`out/f/${out}-${k}.png`,PNG.sync.write(p));}
