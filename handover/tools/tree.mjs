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
const {THREE,Forest,quality,exportTrees,TreeLooks}=require('./tree.cjs'); const D=globalThis.Date;
const save=(name)=>{const g=glctx;g.bindFramebuffer(g.FRAMEBUFFER,null);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)p.data[y*W*4+x]=b[(H-1-y)*W*4+x];for(let i=3;i<p.data.length;i+=4)p.data[i]=255;fs.writeFileSync(name,PNG.sync.write(p))};
const canvas=glCanvas(); const renderer=new THREE.WebGLRenderer({canvas,context:canvas.getContext('webgl2',{}),antialias:true}); renderer.setSize(W,H,false); renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.05; renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
const scene=new THREE.Scene(); scene.background=new THREE.Color('#9cc3e6').multiplyScalar(0.9);
const sun=new THREE.DirectionalLight('#fff0d8',4.2); sun.position.set(30,42,24); sun.castShadow=true; sun.shadow.mapSize.set(2048,2048); Object.assign(sun.shadow.camera,{left:-26,right:26,top:26,bottom:-26,near:1,far:140}); sun.shadow.bias=-0.0006; scene.add(sun,new THREE.HemisphereLight('#a9c8f0','#5f6a3a',1.5));
const ground=new THREE.Mesh(new THREE.PlaneGeometry(400,400).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({color:'#5b7a3a',roughness:1})); ground.receiveShadow=true; scene.add(ground);
const wind={time:{value:3},strength:{value:0.3},direction:{value:new THREE.Vector2(1,0)}};
const forest=new Forest(quality(process.env.Q||'high'),wind,renderer); scene.add(forest);
// out kind detail shape,shape camera: angle_dist_eye_aim
const [kind='broadleaf',shapes='0,1,2',view='20_20_1.7_5.5',detail='0',gap='9']=views;
const size={broadleaf:[11,7.8],pine:[17,5.4],palm:[13,4.9],bush:[1.5,1.9],scrub:[0.8,1.1]}[kind], list=shapes.split(',').map(Number);
const at=list.map((s,i)=>({kind,shape:s,at:new THREE.Vector3((i-(list.length-1)/2)*+gap,0,0),height:size[0],width:size[1],turn:0,leaf:new THREE.Color(process.env.LEAF||'#5d7f3a'),bark:new THREE.Color('#4a3628')}));
const [a,d,eye,aim]=view.split('_').map(Number), camera=new THREE.PerspectiveCamera(50,W/H,0.05,600); camera.position.set(Math.sin(a*Math.PI/180)*d,eye,Math.cos(a*Math.PI/180)*d); camera.lookAt(0,aim,0);
if(process.env.EXPORT){const looks=new TreeLooks(null,renderer);const objs=['broadleaf_tree','pine_tree'].map((archetype,i)=>({id:'t'+i,label:'t',kind:'tree',category:'Vegetation',position:[i*9-4.5,0,0],size:i?[5.4,17,5.4]:[7.8,11,7.8],rotation_y:0,color:'#487449',accent:'#487449',emissive:0,asset:{archetype,materials:{body:'#4a3628',trim:'#4f7a3a'}}}));scene.add(...exportTrees(objs,looks,+detail));}else{
const far=[0,100,400][+detail]; forest.update(new THREE.Vector3(0,0,far)); forest.plant([],{terrain:{size_m:100}},null,at); forest.seenFrom.set(0,0,far); forest.fill();
}
let t=D.now(); wind.strength.value=+(process.env.WIND||0.3); const N=+(process.env.N||1);
for(let i=0;i<N;i++){wind.time.value=3+i/12; renderer.render(scene,camera); save(N>1?`out/f/${out}-${String(i).padStart(3,'0')}.png`:`out/f/${out}.png`)} console.log('ms',D.now()-t,'triangles',renderer.info.render.triangles);
