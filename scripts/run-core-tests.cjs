const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');fs.mkdirSync(path.join(root,'.artifacts/core'),{recursive:true});
fs.writeFileSync(path.join(root,'.artifacts/core/package.json'),'{"type":"commonjs"}\n');
const result=spawnSync(process.execPath,['--test','tests/core.test.cjs'],{cwd:root,stdio:'inherit'});
if(result.error){console.error(result.error.message);process.exit(1);}process.exit(result.status??1);
