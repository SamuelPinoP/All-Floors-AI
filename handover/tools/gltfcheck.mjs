import fs from "node:fs"; import path from "node:path"; import v from "gltf-validator";
const seen=new Map(); let files=0,errors=0,warnings=0;
for(const f of process.argv.slice(2)){ files++;
  const r=await v.validateBytes(new Uint8Array(fs.readFileSync(f)),{uri:path.basename(f),maxIssues:500,externalResourceFunction:(u)=>Promise.resolve(new Uint8Array(fs.readFileSync(path.join(path.dirname(f),decodeURIComponent(u)))))});
  errors+=r.issues.numErrors; warnings+=r.issues.numWarnings;
  for(const m of r.issues.messages){const k=m.severity+' '+m.code; const e=seen.get(k)??{n:0,ex:''}; e.n++; e.ex||=path.basename(f)+' '+m.pointer+' '+m.message; seen.set(k,e)} }
console.log({files,errors,warnings}); for(const [k,e] of [...seen].sort()) console.log(k,e.n,e.ex.slice(0,220));
