const {test}=require('node:test');const assert=require('node:assert/strict');
const {decode,encode,detectEol,normalizeText,sha256,MAX_DOCUMENT_BYTES,validExtension}=require('../.artifacts/core/document/format.js');
const {DEFAULT_SETTINGS,validateSettings}=require('../.artifacts/core/app/settings.js');
const {externalUrl,relativeImage}=require('../.artifacts/core/preview/policy.js');
const {DocumentController}=require('../.artifacts/core/document/controller.js');
const {BrowserBridge}=require('../.artifacts/core/native/browser.js');
const {AppError}=require('../.artifacts/core/document/types.js');
const bytes=s=>new TextEncoder().encode(s);
const meta=(name='Untitled')=>({handle:crypto.randomUUID(),displayName:name,path:name==='Untitled'?null:name,readOnly:false,hadUtf8Bom:false,originalLineEnding:'lf',hadFinalNewline:false,originalByteLength:0,lastSavedSha256:null,lastSavedMtimeMs:null});
class FakeBridge{
 kind='browser';drafts=new Map();saveCalls=[];released=[];failSave=false;candidate=null;committed=true;external='unchanged';
 async newDocument(){return {metadata:meta(),text:''};}async open(){if(this.openError)throw this.openError;return this.candidate||{metadata:meta('sample.md'),text:'# File\n'};}
 async reload(){return this.open();}async release(h){this.released.push(h);}
 async save(handle,text,revision,eol,as){this.saveCalls.push({handle,text,revision,eol,as});if(this.failSave)throw new AppError('SAVE_FAILED','Injected failure.');return {metadata:{...meta('saved.md'),handle},committed:this.committed};}
 async checkExternal(){return this.external;}async asset(){throw new AppError('ASSET_DENIED','No asset');}
 async writeRecovery(s){this.drafts.set(s.snapshotId,s);}async listRecovery(){return [...this.drafts.values()];}async discardRecovery(id){this.drafts.delete(id);}
 async restoreDocument(id){const s=this.drafts.get(id);return {metadata:{...meta(s.displayName),path:null,hadUtf8Bom:s.hadUtf8Bom,originalLineEnding:s.originalLineEnding},text:s.sourceText,recoveryId:id};}
 async readSettings(){return {settings:{...DEFAULT_SETTINGS}};}async writeSettings(){}async openUrl(url){this.url=url;}
}
function fixture(t,choices=[]){const b=new FakeBridge();const c=new DocumentController(b,async()=>choices.shift()||'cancel');t.after(()=>c.dispose());return {b,c,choices};}
for(const [input,eol] of [['a\nb','lf'],['a\r\nb','crlf'],['a','none'],['a\r\nb\nc','mixed'],['a\rb','mixed']]){
 test(`detect ${JSON.stringify(input)} as ${eol}`,()=>assert.equal(detectEol(input),eol));
}
for(const [raw,bom,eol] of [['a\n',false,'lf'],['\ufeffa\r\n',true,'crlf'],['αβ🙂',false,'none'],['no newline',false,'none'],['\ufeff',true,'none']]){
 test(`UTF-8 round-trip ${JSON.stringify(raw)}`,()=>{const original=bytes(raw),d=decode(original);assert.equal(d.bom,bom);assert.equal(d.eol,eol);assert.deepEqual(encode(d.text,bom,eol,null),original);});
}
test('mixed line endings require an explicit save choice',()=>{assert.throws(()=>encode('a\nb',false,'mixed',null));assert.equal(new TextDecoder().decode(encode('a\nb',true,'mixed','crlf')),'a\r\nb');});
test('reject malformed UTF-8',()=>assert.throws(()=>decode(Uint8Array.from([0xc3,0x28]))));
test('reject UTF-16 and NUL',()=>{assert.throws(()=>decode(Uint8Array.from([255,254,97,0])));assert.throws(()=>decode(bytes('abc\0')));});
test('reject read larger than 10 MiB',()=>assert.throws(()=>decode(new Uint8Array(MAX_DOCUMENT_BYTES+1))));
test('encoded CRLF/BOM size is bounded',()=>assert.throws(()=>encode('\n'.repeat(MAX_DOCUMENT_BYTES/2+1),true,'crlf',null)));
test('save rejects non-normalized CR and NUL',()=>{assert.throws(()=>encode('a\rb',false,'lf',null));assert.throws(()=>encode('a\0b',false,'lf',null));});
test('normalization and extension policy',()=>{assert.equal(normalizeText('a\r\nb\rc'),'a\nb\nc');assert.ok(validExtension('README.MD'));assert.ok(!validExtension('note.md.exe'));});
test('known SHA-256',async()=>assert.equal(await sha256(bytes('abc')),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
test('all preferences round-trip',()=>assert.deepEqual(validateSettings({...DEFAULT_SETTINGS}).settings,DEFAULT_SETTINGS));
test('failed preferences write leaves settings unchanged and reports failure',async t=>{
 const{c,b}=fixture(t);await c.initialize();
 b.writeSettings=async()=>{throw new AppError('INVALID_SETTINGS','Injected preferences write failure.');};
 const ok=await c.applySettings({...DEFAULT_SETTINGS,theme:'dark'});
 assert.equal(ok,false);
 assert.equal(c.getSnapshot().settings.theme,'system');
 assert.match(c.getSnapshot().error,/INVALID_SETTINGS/);
});
test('successful preferences write reports confirmed persistence',async t=>{
 const{c,b}=fixture(t);let written=null;
 b.writeSettings=async value=>{written=value;};
 const ok=await c.applySettings({...DEFAULT_SETTINGS,theme:'dark'});
 assert.equal(ok,true);assert.equal(written.theme,'dark');
 assert.equal(c.getSnapshot().settings.theme,'dark');
});
test('unsupported settings schema resets without accepting unknown authority',()=>assert.match(validateSettings({schemaVersion:99}).warning,/Unsupported/));
test('bounds and setting types cannot be bypassed',()=>{const v=validateSettings({...DEFAULT_SETTINGS,editorFontSizePx:100,tabSize:8,wordWrap:'true'});assert.equal(v.settings.editorFontSizePx,14);assert.equal(v.settings.tabSize,2);assert.equal(v.settings.wordWrap,true);assert.ok(v.warning);});
for(const value of ['javascript:alert(1)','data:text/html,x','file:///C:/secret.md','//example.com/a','https://user:pw@example.com','https://example.com/\n','mailto:x@example.com?subject=x%0d%0aBcc:y','https:\\evil.com'])test('deny link '+JSON.stringify(value),()=>assert.equal(externalUrl(value),null));
for(const value of ['https://example.com/docs','http://localhost:8000/test','mailto:someone@example.com'])test('allow explicit outbound '+value,()=>assert.equal(externalUrl(value),value));
for(const value of ['../secret.png','%2e%2e/secret.png','/root/image.png','C:/image.png','https://example.com/a.png','data:image/png;base64,a','image.svg','a\\b.png','x/%2fsecret.png','x.png?secret=1','a%00.png'])test('deny image '+value,()=>assert.equal(relativeImage(value),null));
test('allow bounded relative raster path',()=>assert.equal(relativeImage('images/my%20note.PNG'),'images/my note.PNG'));
test('new document and view swaps do not dirty or change text',async t=>{const{c}=fixture(t);await c.newDocument();for(let i=0;i<50;i++)c.toggleView();assert.equal(c.dirty,false);assert.equal(c.getSnapshot().document.text,'');});
test('undo-equivalent content equality clears dirty',async t=>{const{c}=fixture(t);await c.open();const start=c.getSnapshot().document.text;c.edit('edited');assert.ok(c.dirty);c.edit(start);assert.equal(c.dirty,false);});
test('same-file no-op save never invokes native write',async t=>{const{c,b}=fixture(t);await c.open();await c.save();assert.equal(b.saveCalls.length,0);});
for(const external of ['changed','missing','unreadable']){
 test('no-op Save refuses external file state '+external,async t=>{
  const{c,b}=fixture(t);await c.open();const opened=c.getSnapshot().document;
  b.external=external;await c.save();
  assert.equal(c.getSnapshot().document.metadata.handle,opened.metadata.handle);
  assert.equal(c.getSnapshot().external,external);
  assert.equal(b.saveCalls.length,0);
  assert.match(c.getSnapshot().error,/EXTERNAL_CONFLICT|FILE_MISSING|READ_FAILED/);
 });
}
test('save failure retains dirty buffer and original baseline',async t=>{const{c,b}=fixture(t);await c.open();c.edit('important');b.failSave=true;await c.save();assert.equal(c.getSnapshot().document.text,'important');assert.ok(c.dirty);assert.match(c.getSnapshot().error,/SAVE_FAILED/);});
test('successful save updates baseline and clears recovery only afterward',async t=>{const{c,b}=fixture(t);await c.newDocument();c.edit('draft');await c.flushRecovery();assert.equal(b.drafts.size,1);await c.save();assert.equal(c.dirty,false);assert.equal(b.drafts.size,0);assert.equal(b.saveCalls.length,1);});
test('download initiation is not a verified save',async t=>{const{c,b}=fixture(t);await c.newDocument();c.edit('draft');b.committed=false;await c.save();assert.ok(c.dirty);assert.match(c.getSnapshot().error,/remains unsaved/);});
test('cancel new retains current document and dirty content',async t=>{const{c}=fixture(t,['cancel']);await c.newDocument();c.edit('retain me');const key=c.getSnapshot().document.key;await c.newDocument();assert.equal(c.getSnapshot().document.key,key);assert.equal(c.getSnapshot().document.text,'retain me');});
test('cancel open releases candidate only',async t=>{const{c,b}=fixture(t,['cancel']);await c.newDocument();c.edit('retain');const id=c.getSnapshot().document.metadata.handle;await c.open();assert.equal(c.getSnapshot().document.metadata.handle,id);assert.equal(b.released.length,1);assert.notEqual(b.released[0],id);});
test('invalid candidate is rejected before asking to discard',async t=>{const{c,b,choices}=fixture(t,['discard']);await c.newDocument();c.edit('retain');b.openError=new AppError('INVALID_ENCODING','Invalid');await c.open();assert.equal(c.getSnapshot().document.text,'retain');assert.deepEqual(choices,['discard']);});
test('save error during leave guard cannot open a replacement',async t=>{const{c,b}=fixture(t,['save']);await c.newDocument();c.edit('critical');b.failSave=true;await c.open();assert.equal(c.getSnapshot().document.text,'critical');assert.ok(c.dirty);});
test('mixed EOL cancel keeps file and dirty buffer',async t=>{const{c,b}=fixture(t,['cancel']);b.candidate={metadata:{...meta('mix.md'),originalLineEnding:'mixed'},text:'a\nb'};await c.open();c.edit('a\nb\nc');await c.save();assert.equal(b.saveCalls.length,0);assert.ok(c.dirty);});
test('mixed EOL explicit CRLF reaches the save contract',async t=>{const{c,b}=fixture(t,['crlf']);b.candidate={metadata:{...meta('mix.md'),originalLineEnding:'mixed'},text:'a\nb'};await c.open();c.edit('next\n');await c.save();assert.equal(b.saveCalls[0].eol,'crlf');});
test('external changes are reported without replacing the buffer',async t=>{const{c,b}=fixture(t);await c.open();c.edit('mine');b.external='changed';await c.checkExternal();assert.equal(c.getSnapshot().external,'changed');assert.equal(c.getSnapshot().document.text,'mine');});
test('close cancel does not discard the draft',async t=>{const{c}=fixture(t,['cancel']);await c.newDocument();c.edit('draft');assert.equal(await c.close(),false);assert.ok(c.dirty);});
test('close with failed save is blocked',async t=>{const{c,b}=fixture(t,['save']);await c.newDocument();c.edit('draft');b.failSave=true;assert.equal(await c.close(),false);});
test('recovery is separate from source writes',async t=>{const{c,b}=fixture(t);await c.newDocument();c.edit('draft');await c.flushRecovery();assert.equal(b.saveCalls.length,0);assert.equal([...b.drafts.values()][0].sourceText,'draft');});
test('recovery restoration does not authorize an old source path',async t=>{const{c,b}=fixture(t);const snapshot={schemaVersion:1,snapshotId:crypto.randomUUID(),displayName:'old.md',originalPath:'C:/private/old.md',baselineSha256:null,sourceText:'recover',revision:9,updatedAt:new Date().toISOString(),hadUtf8Bom:true,originalLineEnding:'crlf'};b.drafts.set(snapshot.snapshotId,snapshot);await c.restore(snapshot);assert.equal(c.getSnapshot().document.metadata.path,null);assert.equal(c.getSnapshot().document.metadata.hadUtf8Bom,true);assert.ok(c.dirty);await c.save();assert.equal(b.saveCalls[0].as,true);});
test('rapid save actions serialize without duplicate writers',async t=>{const{c,b}=fixture(t);await c.newDocument();c.edit('one');let release;b.save=async()=>{b.saveCalls.push('save');await new Promise(r=>release=r);return{metadata:meta('saved.md'),committed:true};};const first=c.save();await c.save();assert.equal(b.saveCalls.length,1);release();await first;});
test('recovery pending during save cannot resurrect a clean draft',async t=>{const{c,b}=fixture(t);await c.newDocument();c.edit('safe');let release;b.writeRecovery=async s=>{await new Promise(r=>release=r);b.drafts.set(s.snapshotId,s);};const pending=c.flushRecovery();await new Promise(r=>setImmediate(r));const saving=c.save();release();await pending;await saving;assert.equal(b.drafts.size,0);});
// Real browser-adapter code with an explicitly simulated File System Access host.
class MemoryHandle{
 constructor(name,contents){this.name=name;this.bytes=bytes(contents);this.writes=0;this.fail=false;this.race=false;}
 async getFile(){return new File([this.bytes],this.name,{lastModified:123});}async isSameEntry(other){return other===this;}
 async createWritable(){const self=this;let pending;return{async write(value){if(self.fail)throw new Error('disk full');pending=value;if(self.race)self.bytes=bytes('outside');},async close(){self.bytes=pending;self.writes++;},async abort(){self.aborted=true;}};}
}
function picker(handle){global.window={showOpenFilePicker:async()=>[handle],showSaveFilePicker:async()=>handle};}
test('browser adapter no-op save preserves bytes and does not create writable',async()=>{const h=new MemoryHandle('a.md','\ufeffa\r\n');picker(h);const b=new BrowserBridge(),o=await b.open();await b.save(o.metadata.handle,o.text,0,null,false);assert.equal(h.writes,0);assert.equal(new TextDecoder('utf8',{ignoreBOM:true}).decode(h.bytes),'\ufeffa\r\n');});
test('browser adapter no-op Save detects an externally changed file without writing',async()=>{
 const h=new MemoryHandle('a.md','old');picker(h);const b=new BrowserBridge(),o=await b.open();
 h.bytes=bytes('external');
 await assert.rejects(b.save(o.metadata.handle,o.text,0,null,false),e=>e.code==='EXTERNAL_CONFLICT');
 assert.equal(h.writes,0);assert.equal(new TextDecoder().decode(h.bytes),'external');
});
test('browser adapter ordinary save preserves BOM and CRLF',async()=>{const h=new MemoryHandle('a.md','\ufeffa\r\n');picker(h);const b=new BrowserBridge(),o=await b.open();const result=await b.save(o.metadata.handle,'b\n',1,null,false);assert.ok(result.committed);assert.deepEqual(h.bytes,bytes('\ufeffb\r\n'));});
test('browser adapter refuses a changed disk file',async()=>{const h=new MemoryHandle('a.md','a');picker(h);const b=new BrowserBridge(),o=await b.open();h.bytes=bytes('external');await assert.rejects(b.save(o.metadata.handle,'mine',1,null,false),e=>e.code==='EXTERNAL_CONFLICT');assert.equal(h.writes,0);assert.equal(new TextDecoder().decode(h.bytes),'external');});
test('browser Save As same entry cannot bypass conflicts',async()=>{const h=new MemoryHandle('a.md','a');picker(h);const b=new BrowserBridge(),o=await b.open();h.bytes=bytes('external');await assert.rejects(b.save(o.metadata.handle,'mine',1,null,true),e=>e.code==='EXTERNAL_CONFLICT');});
test('browser adapter aborts a staged write when external change is detected',async()=>{const h=new MemoryHandle('a.md','a');picker(h);const b=new BrowserBridge(),o=await b.open();h.race=true;await assert.rejects(b.save(o.metadata.handle,'mine',1,null,false),e=>e.code==='WRITE_RACE');assert.ok(h.aborted);assert.equal(h.writes,0);});
test('browser adapter write failure does not commit',async()=>{const h=new MemoryHandle('a.md','original');picker(h);const b=new BrowserBridge(),o=await b.open();h.fail=true;await assert.rejects(b.save(o.metadata.handle,'mine',1,null,false));assert.ok(h.aborted);assert.equal(new TextDecoder().decode(h.bytes),'original');});
test('browser adapter rejects a non-Markdown selection',async()=>{const h=new MemoryHandle('a.exe','abc');picker(h);await assert.rejects(new BrowserBridge().open(),e=>e.code==='INVALID_EXTENSION');});

test('undo to saved baseline retires obsolete recovery',async t=>{const{c,b}=fixture(t);await c.open();const original=c.getSnapshot().document.text;c.edit('draft');await c.flushRecovery();assert.equal(b.drafts.size,1);c.edit(original);await new Promise(r=>setImmediate(r));assert.equal(b.drafts.size,0);});
test('new editing is not erased by queued obsolete-recovery cleanup',async t=>{const{c,b}=fixture(t);await c.open();const original=c.getSnapshot().document.text;c.edit('first');await c.flushRecovery();c.edit(original);c.edit('new draft');await c.flushRecovery();assert.equal([...b.drafts.values()][0].sourceText,'new draft');});

// Handle cleanup failures must never invalidate an already-installed document.
test('failed previous-handle release keeps the new active document usable',async t=>{
 const{c,b}=fixture(t);
 await c.newDocument();const original=c.getSnapshot().document.metadata.handle;
 b.release=async id=>{b.released.push(id);if(id===original)throw new AppError('INTERNAL','Injected previous-handle cleanup failure.');};
 await c.open();const active=c.getSnapshot().document;
 assert.notEqual(active.metadata.handle,original);
 assert.equal(active.text,'# File\n');
 assert.deepEqual(b.released,[original]);
 assert.match(c.getSnapshot().error,/previous document handle/);
 c.edit('new content');await c.save();assert.equal(c.dirty,false);
});
test('failed discard on recovery restore releases candidate and retains current draft',async t=>{
 const{c,b}=fixture(t,['discard']);
 await c.newDocument();c.edit('important local draft');
 const old=c.getSnapshot().document.metadata.handle;
 const id=crypto.randomUUID();b.drafts.set(id,{schemaVersion:1,snapshotId:id,displayName:'old.md',originalPath:null,baselineSha256:null,sourceText:'older text',revision:1,updatedAt:new Date().toISOString(),hadUtf8Bom:false,originalLineEnding:'lf'});
 b.discardRecovery=async()=>{throw new AppError('RECOVERY_FAILED','Injected cleanup failure.');};
 await c.restore(b.drafts.get(id));
 assert.equal(c.getSnapshot().document.metadata.handle,old);
 assert.equal(c.getSnapshot().document.text,'important local draft');
 assert.ok(c.dirty);
 assert.equal(b.released.length,1);
 assert.notEqual(b.released[0],old);
 assert.match(c.getSnapshot().error,/RECOVERY_FAILED/);
});

const {tokenizePowerShell}=require('../.artifacts/core/preview/powershellTokens.js');
test('PowerShell syntax tokens remain exactly reversible without executing input',()=>{
 const input='$Repo = "C:\\Temp"\nGet-ChildItem -LiteralPath $Repo\n# no execution\nif ($? -eq $true) { Write-Host "OK" }';
 const fragments=tokenizePowerShell(input);
 assert.ok(fragments);
 assert.equal(fragments.map(item=>item.text).join(''),input);
 assert.ok(fragments.some(item=>item.kind==='variable'&&item.text==='$Repo'));
 assert.ok(fragments.some(item=>item.kind==='command'&&item.text==='Get-ChildItem'));
 assert.ok(fragments.some(item=>item.kind==='parameter'&&item.text==='-LiteralPath'));
 assert.ok(fragments.some(item=>item.kind==='comment'&&item.text==='# no execution'));
 assert.ok(fragments.some(item=>item.kind==='keyword'&&item.text==='if'));
 assert.ok(fragments.some(item=>item.kind==='operator'&&item.text==='-eq'));
});
test('PowerShell source strings and here-strings are never re-tokenized',()=>{
 const lines=['$message = "literal # comment $Repo"', '$a = @'+'"'+
 'value # $notAVariable'+'"@'];
 const source=lines.join('\n');
 const out=tokenizePowerShell(source);
 assert.ok(out);
 assert.equal(out.map(x=>x.text).join(''),source);
 assert.ok(out.some(x=>x.kind==='string'&&x.text.includes('# comment $Repo')));
 assert.ok(out.some(x=>x.kind==='string'&&x.text.includes('# $notAVariable')));
 assert.ok(!out.some(x=>x.kind==='comment'));
});
test('PowerShell oversized preview source safely falls back to plain text',()=>{
 assert.equal(tokenizePowerShell('x'.repeat(100001)),null);
});


// Native X-button coordination tested without granting a browser exit API.
const {guardedClose}=require('../.artifacts/core/native/closeGuard.js');
test('native close prevents OS shutdown synchronously and destroys only after approval',async()=>{
 let permit;
 const decision=new Promise(resolve=>{permit=resolve;});
 let destroys=0,prevented=0,attempts=0;
 const errors=[];
 const handle=guardedClose(()=>{attempts++;return decision;},async()=>{destroys++;},value=>errors.push(value));
 handle({preventDefault:()=>{prevented++;}});
 handle({preventDefault:()=>{prevented++;}});
 assert.equal(prevented,2);
 assert.equal(destroys,0);
 permit(true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(attempts,1);
 assert.equal(destroys,1);
 assert.deepEqual(errors,[]);
});
test('native close cancellation keeps window open and later retry is allowed',async()=>{
 let attempts=0,destroys=0,prevented=0;
 const handle=guardedClose(async()=>++attempts===2,async()=>{destroys++;},()=>{throw Error('unexpected failure');});
 handle({preventDefault:()=>{prevented++;}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(destroys,0);
 handle({preventDefault:()=>{prevented++;}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(destroys,1);
 assert.equal(prevented,2);
});
test('failed native destroy reports an error rather than claiming an exit',async()=>{
 const warnings=[];
 const handle=guardedClose(async()=>true,async()=>{throw Error('native close denied');},msg=>warnings.push(msg));
 handle({preventDefault:()=>{}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(warnings.length,1);
 assert.match(warnings[0],/close operation could not finish/i);
});
test('controller clean close succeeds without Save As',async t=>{
 const{c,b}=fixture(t);
 await c.newDocument();
 assert.equal(await c.close(),true);
 assert.equal(b.saveCalls.length,0);
});
test('controller close cancellation preserves the dirty buffer',async t=>{
 const{c,b}=fixture(t,['cancel']);
 await c.newDocument();c.edit('must not lose');
 assert.equal(await c.close(),false);
 assert.equal(c.dirty,true);
 assert.equal(c.getSnapshot().document.text,'must not lose');
 assert.equal(b.saveCalls.length,0);
});
test('controller refuses to discard if recovery cleanup fails',async t=>{
 const{c,b}=fixture(t,['discard']);
 await c.newDocument();c.edit('retained');
 await c.flushRecovery();
 b.discardRecovery=async()=>{throw new AppError('RECOVERY_FAILED','injected failure');};
 assert.equal(await c.close(),false);
 assert.equal(c.dirty,true);
 assert.match(c.getSnapshot().error,/RECOVERY_FAILED/);
});

test('controller approved Save allows close after verified bridge commit',async t=>{
 const{c,b}=fixture(t,['save']);
 await c.newDocument();c.edit('approved draft');
 assert.equal(await c.close(),true);
 assert.equal(b.saveCalls.length,1);
 assert.equal(c.dirty,false);
});
test('controller refuses close while a document operation is pending',async t=>{
 const{c,b}=fixture(t);
 await c.newDocument();c.edit('busy draft');
 let release;
 const waiting=new Promise(resolve=>{release=resolve;});
 b.save=async()=>{await waiting;return {metadata:meta('saved.md'),committed:true};};
 const ongoing=c.save();
 assert.equal(c.getSnapshot().busy,true);
 assert.equal(await c.close(),false);
 assert.match(c.getSnapshot().error,/Finish or cancel/);
 release();
 await ongoing;
});
test('close destroy error restarts recovery for an unclosed dirty draft',async t=>{
 const{c,b}=fixture(t,['discard']);
 await c.newDocument();c.edit('must survive denied destroy');
 await c.flushRecovery();
 assert.equal(b.drafts.size,1);
 assert.equal(await c.close(),true);
 assert.equal(b.drafts.size,0);
 c.reportError('Native destroy denied');
 await c.flushRecovery();
 assert.equal(b.drafts.size,1);
 assert.equal([...b.drafts.values()][0].sourceText,'must survive denied destroy');
});
