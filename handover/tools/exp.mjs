import { createRequire } from 'node:module'; import fs from 'node:fs';
const require=createRequire(import.meta.url); const {createCanvas,loadImage}=require('@napi-rs/canvas');
const PEOPLE='/work/all-floors-ai/frontend/public/people'; let pending=0;
const listeners=(o)=>Object.assign(o,{_l:{},addEventListener(t,f){(this._l[t]??=[]).push(f)},removeEventListener(){},dispatchEvent(e){(this._l[e.type]??[]).slice().forEach(f=>f.call(this,e))}});
const picture=()=>{const im=listeners({width:0,height:0,style:{}});Object.defineProperty(im,'src',{set(v){pending++;loadImage(PEOPLE+'/'+v.split('people/')[1]).then(i=>{im._img=i;im.width=im.naturalWidth=i.width;im.height=im.naturalHeight=i.height;im.complete=true;im.dispatchEvent({type:'load'});pending--})},get(){return''}});return im};
const canvas=()=>{const c={_c:null,width:300,height:150,style:{},getContext(){const c2=this._c=createCanvas(this.width,this.height);const x=c2.getContext('2d');const d=x.drawImage.bind(x);x.drawImage=(i,...a)=>d(i._img??i._c??i,...a);return x},toBlob(f,m){f(new Blob([this._c.toBuffer(m==='image/webp'?'image/webp':m==='image/jpeg'?'image/jpeg':'image/png')],{type:m}))}};return c};
globalThis.document={createElementNS:(n,t)=>t==='img'?picture():canvas(),createElement:(t)=>t==='img'?picture():canvas()};
globalThis.self=globalThis; globalThis.window=globalThis; globalThis.HTMLImageElement=class{static[Symbol.hasInstance](o){return !!o?._img}}; globalThis.HTMLCanvasElement=class{static[Symbol.hasInstance](o){return !!o?.toBlob}};
globalThis.FileReader=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend?.()})}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result='data:'+b.type+';base64,'+Buffer.from(r).toString('base64');this.onloadend?.()})}};
globalThis.ImageData??=require('@napi-rs/canvas').ImageData;
const {run}=require('./exp.cjs');
const looks=JSON.parse(process.argv[2]||'[{"hat":"straw","beard":"full"}]');
const blobs=await run(async f=>{const b=fs.readFileSync(PEOPLE+'/'+f);return b.buffer.slice(b.byteOffset,b.byteOffset+b.length)},async()=>{while(pending)await new Promise(r=>setTimeout(r,5))},looks);
for(const [i,b] of blobs.entries()){fs.writeFileSync(`out/person${i}.glb`,Buffer.from(await b.arrayBuffer()));console.log(b.size)}
process.exit(0)
