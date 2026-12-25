// node shot.mjs <bundle.cjs> <outPrefix> <scene,scene> [mode,mode] [WxH]
import { createRequire } from 'node:module'; import fs from 'node:fs'; import zlib from 'node:zlib';
const require=createRequire(import.meta.url);
const createGL=require('gl'); const {createCanvas,ImageData,Image}=require('@napi-rs/canvas'); const {PNG}=require('pngjs');
const [bundle,prefix,scenes,modes='edit,play',dim='1280x720',hour='']=process.argv.slice(2);
const [W,H]=dim.split('x').map(Number); const L={};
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
// Models are served from the studio's own folder; pictures inside them are decoded by the canvas package.
const REPO=process.env.REPO||'/work/all-floors-ai', netFetch=globalThis.fetch;
globalThis.ProgressEvent=class{constructor(t,o){Object.assign(this,{type:t},o)}};
globalThis.Request=class{constructor(u){this.url=String(u?.url??u)}};
globalThis.fetch=async(r)=>{const u=String(r?.url??r);if(u.startsWith('blob:'))return netFetch(u);const q=u.replace(/^https?:..[^/]+/,'');const d=fs.readFileSync(q.startsWith('/api/models/')?'/tmp/own/'+q.slice(12):REPO+'/frontend/public'+q);return new Response(d,{status:200})};
const {loadImage}=require('@napi-rs/canvas');
globalThis.createImageBitmap=async(b)=>{const i=await loadImage(Buffer.from(await b.arrayBuffer()));const c=createCanvas(i.width,i.height);c.getContext('2d').drawImage(i,0,0);c.close=()=>{};c.isBitmap=true;Object.defineProperty(c,'data',{value:undefined});return c};globalThis.ImageBitmap??=class{static [Symbol.hasInstance](o){return !!o?.isBitmap}};
let now=1000; performance.now=()=>now; 
const {SceneView}=require(bundle);
const host=listeners({clientWidth:W,clientHeight:H,appendChild(){},getBoundingClientRect(){return{left:0,top:0,width:W,height:H}},style:{}});
const save=(name)=>{const g=glctx;g.bindFramebuffer(g.FRAMEBUFFER,null);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);const p=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W*4;x++)p.data[y*W*4+x]=x%4===3?255:b[(H-1-y)*W*4+x];fs.writeFileSync(name,PNG.sync.write(p))};
let stats=null; const view=new SceneView(host,{onSelect(){},onStats(s){stats=s}});
const quiet=(n,dt)=>{const o=view.finish??view.renderer,r=o.render;o.render=view.finish?()=>{}:function(sc,...a){if(sc!==view.scene)r.call(o,sc,...a)};step(n,dt);o.render=r};
const step=(n,dt=33)=>{for(let i=0;i<n;i++){now+=dt;const f=raf;raf=null;f&&f(now)}};
const {Date:D}=globalThis;
for(const s of scenes.split(',')){const t0=Date.now();const pv=JSON.parse(fs.readFileSync(`previews/${s}.json`));if(process.env.ONLY)pv.objects=pv.objects.filter(o=>process.env.ONLY.split(',').includes(o.kind));view.load(pv);await view.rocks?.ready;await view.buildings?.props?.ready;await new Promise(r=>setTimeout(r,50));const t1=Date.now();step(1);console.log(' load',t1-t0,'first',Date.now()-t1);
 for(const m of modes.split(',')){
  if(m==='edit'){view.resetView();step(1)} else if(m==='top'){view.topView();step(1)}
  else if(m.startsWith('out')){const a=Number(m.slice(3)||45)*Math.PI/180,b=view.bounds,d=b.size*1.05;view.camera.position.set(Math.cos(a)*d,b.relief+b.size*0.32,Math.sin(a)*d);view.controls.target.set(0,b.relief*0.3,0);view.controls.update();step(1)}
  else if(m.startsWith('tree')){const [,sp,d='13',a0='40']=m.split('_');const o=view.preview.objects.filter(o=>o.kind==='tree'&&o.species===sp)[Number(process.env.N||0)];const a=Number(a0)*Math.PI/180,k=Number(d);const[x,y,z]=o.position;view.controls.minDistance=1;view.camera.position.set(x+Math.cos(a)*k,y+2.4+k*0.12,z+Math.sin(a)*k);view.controls.target.set(x,y+o.size[1]*0.5,z);view.controls.update();step(1)}
  else if(m.startsWith('trunk')){const [,sp,d='2.6',a0='40',up='1.5',aim='1.0']=m.split('_');const o=view.preview.objects.filter(o=>o.kind==='tree'&&(o.species??'pine')===sp)[Number(process.env.N||0)];const a=Number(a0)*Math.PI/180,k=Number(d);const[x,,z]=o.position,y=view.ground(x,z);view.controls.minDistance=0.3;view.controls.maxPolarAngle=3;view.camera.position.set(x+Math.cos(a)*k,view.ground(x+Math.cos(a)*k,z+Math.sin(a)*k)+Number(up),z+Math.sin(a)*k);view.controls.target.set(x,y+Number(aim),z);view.controls.update();step(1);step(1)}
  else if(m.startsWith('bark')){const [,kind]=m.split('_');const pics=mod.barkPictures(view.renderer,kind,640);for(const [k,c] of Object.entries(pics))fs.writeFileSync(`${prefix}-${kind}-${k}.png`,c._2d.toBuffer('image/png'));continue}
  else if(m.startsWith('bench_')){const mod=require(bundle);const [,want,script='look']=m.split('_');
    const blob=(c,t)=>new Blob([t.includes('jpeg')?c.toBuffer('image/jpeg',85):c.toBuffer('image/png')],{type:t});
    const dp=Object.getPrototypeOf(createCanvas(2,2).getContext('2d')),di=dp.drawImage;dp.drawImage=function(i,...a){return di.call(this,i?._2d??i,...a)};
    const ce=doc.createElement;doc.createElement=(t)=>{const c=ce(t);if(t==='canvas')c.toBlob=(f,k='image/png')=>f(blob(c._2d,k));return c};
    for(const n of ['HTMLImageElement','ImageBitmap'])globalThis[n]??=class{};globalThis.HTMLCanvasElement=class{static[Symbol.hasInstance](o){return !!o?.getContext}};
    globalThis.FileReader??=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend?.()})}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result=`data:${b.type};base64,`+Buffer.from(r).toString('base64');this.onloadend?.()})}};
    const o=pv.objects.filter(o=>(o.prop_kind??(o.asset?.archetype==='own_model'?'own':o.kind))===want.replaceAll('-','_'))[Number(process.env.N||0)];
    const t9=Date.now(),raw=await(await view.modelFile(o)).arrayBuffer(),t8=Date.now();fs.writeFileSync(`${prefix}-${want}-before.glb`,Buffer.from(raw));
    const {draft,source}=await mod.openDraft(raw.slice(0));console.log(want,o.label,'file',raw.byteLength,t8-t9,'ms, opened in',Date.now()-t8,'ms');
    for(const p of draft)console.log('  ',p.name,p.position.map(v=>v.toFixed(2)).join(' '),p.skins.map(k=>k.surface.name+':'+(k.geometry.index?.count??k.geometry.attributes.position.count)/3).join(', '));
    const poses=[],shapes=[],c=glCanvas(),b=view.workbench(c,{onPose:(...a)=>poses.push(a),onShape:(...a)=>shapes.push(a)});
    const {default:run}=await import(`/work/render/bench-${script}.mjs`);
    let k=0;await run({mod,draft,source,b,o,poses,shapes,shoot:(v)=>{const t=Date.now(),p=b.draw(v,W,H);fs.writeFileSync(`${prefix}-${want}-${script}-${++k}.png`,p._2d.toBuffer('image/png'));console.log('  picture',k,Date.now()-t,'ms')},keep:(d,name='after')=>{const f=mod.writeDraft(source,d,o.label);fs.writeFileSync(`${prefix}-${want}-${name}.glb`,f);console.log('  written',f.length)}});b.dispose();continue}
  else if(m.startsWith('one_')){const blob=(c,t)=>new Blob([t.includes('jpeg')?c.toBuffer('image/jpeg',85):c.toBuffer('image/png')],{type:t});
    const dp=Object.getPrototypeOf(createCanvas(2,2).getContext('2d')),di=dp.drawImage;dp.drawImage=function(i,...a){return di.call(this,i?._2d??i,...a)};
    const ce=doc.createElement;doc.createElement=(t)=>{const c=ce(t);if(t==='canvas')c.toBlob=(f,k='image/png')=>f(blob(c._2d,k));return c};
    for(const n of ['HTMLImageElement','ImageBitmap'])globalThis[n]??=class{};globalThis.HTMLCanvasElement=class{static[Symbol.hasInstance](o){return !!o?.getContext}};
    globalThis.FileReader??=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend?.()})}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result=`data:${b.type};base64,`+Buffer.from(r).toString('base64');this.onloadend?.()})}};
    for(const want of m.slice(4).split('+')){const o=pv.objects.find(o=>(o.prop_kind??(o.asset?.archetype==='own_model'?'own':o.kind))===want.replaceAll('-','_'));if(!o){console.log('no',want);continue}try{const b=await view.exportObject(o.id);fs.writeFileSync(`${prefix}-${want}.glb`,Buffer.from(await b.arrayBuffer()));console.log(want,o.label,b.size)}catch(e){console.log(want,String(e.stack).slice(0,300))}}continue}
  else if(m==='pack'){const blob=(c,t)=>new Blob([t.includes('jpeg')?c.toBuffer('image/jpeg',85):c.toBuffer('image/png')],{type:t});
    const dp=Object.getPrototypeOf(createCanvas(2,2).getContext('2d')),di=dp.drawImage;dp.drawImage=function(i,...a){return di.call(this,i?._2d??i,...a)};
    const ce=doc.createElement;doc.createElement=(t)=>{const c=ce(t);if(t==='canvas')c.toBlob=(f,k='image/png')=>f(blob(c._2d,k));return c};
    for(const n of ['HTMLImageElement','ImageBitmap'])globalThis[n]??=class{};globalThis.HTMLCanvasElement=class{static[Symbol.hasInstance](o){return !!o?.getContext}};
    globalThis.FileReader??=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend?.()})}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result=`data:${b.type};base64,`+Buffer.from(r).toString('base64');this.onloadend?.()})}};
    const t9=Date.now();const z=await view.exportPack(s);fs.writeFileSync(prefix+'-pack.zip',Buffer.from(await z.arrayBuffer()));console.log(' pack',Date.now()-t9,'ms',z.size);continue}
  else if(m==='carinfo'){for(const x of view.buildings.props.children)if(x.count&&x.material.name==='M_Car_Paint'){const pr=view.renderer.properties.get(x.material).currentProgram;const g=glctx,vs=g.getAttachedShaders(pr.program);const src=pr.cacheKey;console.log(x.name,src.slice(0,300).replace(/\n/g,' '),pr.getAttributes().instanceColor,pr.getAttributes().color)}continue}
  else if(m.startsWith('wood_')){const [,name,an='35',k='4',up='1.4']=m.split('_');await view.wild.ready;const g=[...view.wild.fallen.groups.entries()].find(([n])=>n===name.replace('-','_'));const list=g?.[1]??[];const e=list[Number(process.env.N||0)%list.length].matrix.elements,x=e[12],y=e[13],z=e[14],a=Number(an)*Math.PI/180;console.log(name,list.length,x,z);view.controls.minDistance=0.3;view.controls.maxPolarAngle=3;view.camera.position.set(x+Math.sin(a)*Number(k),view.ground(x+Math.sin(a)*Number(k),z+Math.cos(a)*Number(k))+Number(up),z+Math.cos(a)*Number(k));view.controls.target.set(x,y+0.35,z);view.controls.update();step(1);step(1)}
  else if(m.startsWith('ob_')){const [,kind,an='35',k='1.9',eye='0.75',aim='0.45']=m.split('_');const want=kind.replaceAll('-','_');const o=pv.objects.filter(o=>(o.prop_kind??(o.asset?.archetype==='own_model'?'own':o.kind))===want)[Number(process.env.N||0)];const [w,h,d]=o.size,a=Number(an)*Math.PI/180+o.rotation_y,r=Math.hypot(w,d,h)/2*Number(k)*1.6;const [x,,z]=o.position,y=view.ground(x,z);view.controls.minDistance=0.3;view.controls.maxPolarAngle=3;view.camera.position.set(x+Math.sin(a)*r,y+h*Number(eye)+0.2,z+Math.cos(a)*r);view.controls.target.set(x,y+h*Number(aim),z);view.controls.update();step(1);step(1)}
  else if(m.startsWith('rk_')){const [,name,i,an,k,eye='0.5']=m.split('_');const all=[...view.rocks.groups.entries()].filter(([n])=>n.includes(name)).flatMap(([,l])=>l).sort((a,b)=>b.size-a.size);const r=all[Number(i)%all.length],a=Number(an)*Math.PI/180+r.turn,d=r.size*2.2*Number(k);const x=r.x+Math.sin(a)*d,z=r.z+Math.cos(a)*d;view.controls.minDistance=0.5;view.controls.maxPolarAngle=3;view.camera.position.set(x,Math.max(r.y+r.size*Number(eye)*2,view.ground(x,z)+1.5),z);view.controls.target.set(r.x,r.y+r.size*0.6,r.z);view.controls.update();step(1);step(1)}
  else if(m.startsWith('rim')){const t=view.preview.terrain,n=t.resolution,c=t.size_m/(n-1);let k=0;t.heights.forEach((h,i)=>{if(h>t.heights[k])k=i});const a=Number(m.slice(3)||0)*Math.PI/180,x=(k%n)*c-t.size_m/2,z=Math.floor(k/n)*c-t.size_m/2,y=t.heights[k]+4;view.camera.position.set(x,y,z);view.controls.target.set(x+Math.cos(a)*60,y-3,z+Math.sin(a)*60);view.controls.update();step(1)}
  else if(m.startsWith('sun')){ if(!view.isPlaying())view.startPlay(); const p=view.getPlayPosition(); const h=Number(m.slice(3)); view.restorePlayPosition({...p,time:h/24,pitch:0.02,firstPerson:true}); const d=view.rig.state.sunDirection; view.restorePlayPosition({...p,time:h/24,pitch:-0.12,firstPerson:true,yaw:Math.atan2(-d[0],-d[2])}); now+=1100; step(1)}
  else if(m.startsWith('walk')){ // walk<yaw>_<keys>: hold keys for a second and look
    if(!view.isPlaying())view.startPlay(); await new Promise(r=>setTimeout(r,10)); const [a,k='w']=m.slice(4).split('_'); const p=view.getPlayPosition(); if(Number(a))view.restorePlayPosition({...p,yaw:p.yaw+Number(a)*Math.PI/180}); for(const key of k.split('+'))view.playKeys.add(key); const real=view.renderer.render; const q=view.finish?.render; if(view.finish)view.finish.render=()=>{}; else view.renderer.render=()=>{}; step(38); if(view.finish)view.finish.render=q; else view.renderer.render=real; now+=0; step(1); view.playKeys.clear()}
  else if(m.startsWith('play')){ const t2=Date.now(); if(!view.isPlaying()&&!view.startPlay()){console.log(s,'no spawn');continue} console.log(' startPlay',Date.now()-t2,JSON.stringify(view.getPlayPosition()));
    await new Promise(r=>setTimeout(r,10)); const yaw=Number(m.slice(4)||0); const p=view.getPlayPosition(); if(yaw)view.restorePlayPosition({...p,yaw:p.yaw+yaw*Math.PI/180}); now+=1100;quiet(12,60);step(1,60)}
  else if(m==='far'&&view.debugCamera){view.debugCamera();step(3)}
  if(m==='edit'&&view.isPlaying())view.stopPlay();
  save(`${prefix}-${s}-${m.replace(/[^\w.-]/g,'_')}.png`)}
 if(view.isPlaying())view.stopPlay(); now+=2000; step(2); console.log(s,Date.now()-t0,'ms',JSON.stringify(stats))}
process.exit(0)
