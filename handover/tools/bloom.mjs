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
const {THREE,BLOOMS,BLOOM_COLOUR}=require('./bloom.cjs');
const save=(name)=>{const g=glctx;g.bindFramebuffer(g.FRAMEBUFFER,null);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)p.data[y*W*4+x]=b[(H-1-y)*W*4+x];for(let i=3;i<p.data.length;i+=4)p.data[i]=255;fs.writeFileSync(name,PNG.sync.write(p))};
const canvas=glCanvas(); const renderer=new THREE.WebGLRenderer({canvas,context:canvas.getContext('webgl2',{}),antialias:true}); renderer.setSize(W,H,false); renderer.toneMapping=THREE.ACESFilmicToneMapping;
const scene=new THREE.Scene(); scene.background=new THREE.Color('#6d8a55'); const sun=new THREE.DirectionalLight('#fff0d8',3.6); sun.position.set(3,5,3); scene.add(sun,new THREE.HemisphereLight('#c9dcf5','#6f7a4a',1.7));
const col=['#fffdf5','#ffd23c','#e8412f','#8f86ee'].map(c=>new THREE.Color(c)); let i=0; const names=Object.keys(BLOOMS), gap=+(process.env.GAP||0.36);
for(const n of names){const g=BLOOMS[n]();const d=g.attributes.dye,c=new Float32Array(d.count*3),p=col[BLOOM_COLOUR[n]];for(let k=0;k<d.count;k++){const a=d.getW(k);[p.r,p.g,p.b].forEach((v,m)=>c[k*3+m]=d.getComponent(k,m)*(1-a+a*v))}g.setAttribute('color',new THREE.BufferAttribute(c,3));g.setAttribute('normal',g.attributes.face);console.log(n,g.index.count/3);
 const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:0.7,onBeforeCompile:undefined}));m.material.onBeforeCompile=(s)=>{s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>','vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;')};m.position.x=(i++-2)*gap;scene.add(m)}
const v=(views[0]||'0_1.35_0.62_0.27_0').split('_').map(Number); const cam=new THREE.PerspectiveCamera(45,W/H,0.01,50); cam.position.set(v[4]+Math.sin(v[0]*Math.PI/180)*v[1],v[2],Math.cos(v[0]*Math.PI/180)*v[1]); cam.lookAt(v[4],v[3],0); renderer.render(scene,cam); save(`out/f/${out}.png`);
