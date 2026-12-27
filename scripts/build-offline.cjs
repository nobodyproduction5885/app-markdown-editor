/* Build the separately labelled companion from authentic preinstalled distributions.
   No CDN, network acquisition, handwritten React/CodeMirror or substitute native backend. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const ts=require(process.env.TYPESCRIPT_PATH||'typescript');
const vendorDir=process.env.JUPYTERLAB_STATIC||path.join(root,'offline/vendor');
if(!fs.existsSync(path.join(vendorDir,'third-party-licenses.json')))throw new Error('Authentic JupyterLab vendor distribution not found. No dependency is fabricated.');
const expected=JSON.parse(fs.readFileSync(path.join(root,'offline/vendor-lock.json'),'utf8'));
for(const item of expected.files){const bytes=fs.readFileSync(path.join(vendorDir,item.file));if(bytes.length!==item.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==item.sha256)throw new Error('Vendor identity mismatch: '+item.file);}
const globals={self:{},console};vm.createContext(globals);const owners={};let count=0;
for(const name of fs.readdirSync(vendorDir)){
 if(!/^\d+\..+\.js$/.test(name))continue;
 try{vm.runInContext(fs.readFileSync(path.join(vendorDir,name),'utf8'),globals,{timeout:2000});}catch{}
 const chunks=globals.self.webpackChunk_jupyterlab_application_top||[];
 for(const chunk of chunks.slice(count))for(const id of Object.keys(chunk[1]))owners[id]=name;
 count=chunks.length;
}
const factories=Object.assign({},...(globals.self.webpackChunk_jupyterlab_application_top||[]).map(x=>x[1]));
const aliases={44914:96540,22819:49296,71674:56003,66575:91208,4452:48313,45145:57803,23546:74266};
const names={'react':96540,'react-dom/client':40961,'@codemirror/state':56003,'@codemirror/view':49296,'@codemirror/language':48313,'@codemirror/commands':44353,'@codemirror/search':62491,'@codemirror/lang-markdown':79311,'marked':54364};
const seen=new Set(),files=new Set();
function visit(id){id=aliases[id]||id;if(seen.has(id))return;seen.add(id);const f=factories[id];if(!f)throw new Error('Missing genuine vendor factory '+id);files.add(owners[id]);const s=f.toString(),head=s.match(/^\(?([^)=]+)\)?=>/);if(!head)return;const req=head[1].split(',')[2]?.trim();if(req)for(const m of s.matchAll(new RegExp('\\b'+req+'\\((\\d+)\\)','g')))visit(+m[1]);}
Object.values(names).forEach(visit);
const sources=[],inventory=[];
for(const name of [...files].sort()){const bytes=fs.readFileSync(path.join(vendorDir,name));sources.push(bytes.toString());inventory.push({file:name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});}
const vendorLoader=`
const vendorFactories=Object.assign({},...(self.webpackChunk_jupyterlab_application_top||[]).map(c=>c[1]));
const vendorCache={};const aliases=${JSON.stringify(aliases)};
function vendorRequire(id){id=aliases[id]||id;if(vendorCache[id])return vendorCache[id].exports;const factory=vendorFactories[id];if(!factory)throw Error('Vendor module unavailable: '+id);const m={exports:{}};vendorCache[id]=m;factory(m,m.exports,vendorRequire);return m.exports;}
vendorRequire.d=(exports,defs)=>{for(const k in defs)if(!Object.prototype.hasOwnProperty.call(exports,k))Object.defineProperty(exports,k,{enumerable:true,get:defs[k]});};
vendorRequire.r=e=>{Object.defineProperty(e,'__esModule',{value:true});if(typeof Symbol!=='undefined'&&Symbol.toStringTag)Object.defineProperty(e,Symbol.toStringTag,{value:'Module'});};
vendorRequire.n=m=>{const getter=m&&m.__esModule?()=>m.default:()=>m;vendorRequire.d(getter,{a:getter});return getter;};
vendorRequire.o=(o,p)=>Object.prototype.hasOwnProperty.call(o,p);vendorRequire.g=globalThis;
const vendorNames=${JSON.stringify(names)};
`;
const product=[];
function walk(dir){for(const name of fs.readdirSync(dir)){const p=path.join(dir,name);if(fs.statSync(p).isDirectory())walk(p);else if(/\.tsx?$/.test(name)&&!name.endsWith('.d.ts')){
 const id=path.relative(root,p).replaceAll('\\','/');if(id==='src/preview/production-renderer.tsx')continue;
 const result=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:id,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true,sourceMap:false},reportDiagnostics:true});
 const errors=(result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);if(errors.length)throw new Error(ts.formatDiagnosticsWithColorAndContext(errors,{getCurrentDirectory:()=>root,getCanonicalFileName:x=>x,getNewLine:()=> '\n'}));
 product.push(`${JSON.stringify(id)}:function(module,exports,require){\n${result.outputText}\n}`);
}}}
walk(path.join(root,'src'));walk(path.join(root,'offline'));
const appLoader=`
const appFactories={${product.join(',\n')}};const appCache={};
function requireApp(id){if(appCache[id])return appCache[id].exports;const factory=appFactories[id];if(!factory)throw Error('Application module unavailable: '+id);const m={exports:{}};appCache[id]=m;
 factory(m,m.exports,name=>{if(name.endsWith('.css'))return {};if(name in vendorNames)return vendorRequire(vendorNames[name]);if(name==='@app/markdown-engine')return requireApp('offline/markdown-renderer.tsx');
 if(name.startsWith('.')){const parts=id.split('/');parts.pop();for(const item of name.split('/')){if(item==='..')parts.pop();else if(item!=='.')parts.push(item);}const base=parts.join('/');const target=[base,base+'.ts',base+'.tsx',base+'/index.ts'].find(x=>x in appFactories);if(target)return requireApp(target);}
 throw Error('This dependency is not available in the browser companion: '+name);});return m.exports;}
if(vendorRequire(96540).version!=='18.2.0')throw Error('Unexpected companion React identity');
requireApp('offline/main.tsx');
`;
const js=[...sources,vendorLoader,appLoader].join('\n').replace(/<\/script/gi,'<\\/script');
const hash=crypto.createHash('sha256').update(js).digest('base64');
const css=fs.readFileSync(path.join(root,'src/styles.css'),'utf8');
const csp=`default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src blob: data:; font-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
const html=`<!doctype html><html lang="en" data-theme="system"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>Markdown Editor — Browser companion</title><style>${css}</style></head><body><div id="root"></div><noscript>JavaScript is required for this local editor.</noscript><script>${js}</script></body></html>`;
const out=path.join(root,'.artifacts/companion');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'Markdown Editor.html'),html);
fs.writeFileSync(path.join(out,'VENDOR-INVENTORY.json'),JSON.stringify({distribution:'JupyterLab 4.5.3 local installed assets',purpose:'Companion only; no native acceptance implied',modules:[...seen].sort(),files:inventory},null,2)+'\n');
const licenses=JSON.parse(fs.readFileSync(path.join(vendorDir,'third-party-licenses.json'),'utf8'));
fs.writeFileSync(path.join(out,'THIRD-PARTY-LICENSES.json'),JSON.stringify(licenses,null,2)+'\n');
console.log(JSON.stringify({htmlBytes:Buffer.byteLength(html),vendorChunks:files.size,vendorModules:seen.size,applicationModules:product.length,scriptSha256:hash,output:out}));
