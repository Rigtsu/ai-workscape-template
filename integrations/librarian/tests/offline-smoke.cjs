// Offline integration smoke test of the actual plugin lifecycle; provider & Obsidian UI are stubs.
// Run "node tests/offline-smoke.cjs" on Windows (no installs, network or credentials).
'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const os=require('node:os'),Module=require('node:module');
if(process.platform!=='win32'){console.error('Run on Windows.');process.exit(2);}
const temp=fs.realpathSync(os.tmpdir()), scratch=fs.mkdtempSync(path.join(temp,'librarian-public-smoke-'));
const vault=path.join(scratch,'vault'), runtime=path.join(scratch,'runtime');
const originalLoad=Module._load;
async function smoke(){
  const raw='LLM Wiki/raw/example.md', words='Проект тестирует ручное одобрение карточек.';
  const full=(rel)=>path.join(vault,rel);
  const write=(name,body)=>fs.writeFileSync(name,body,'utf8');
  for(const d of [full('LLM Wiki/raw'),full('LLM Wiki/wiki/concepts'),path.join(runtime,'jobs')])fs.mkdirSync(d,{recursive:true});
  write(full(raw),words+'\n');write(path.join(runtime,'start.ps1'),'# test placeholder; never executed');
  process.env.AI_WORKSCAPE_LIBRARIAN_HOME=runtime;
  process.env.AI_WORKSCAPE_PWSH=process.execPath; // verified to exist; replaced runner is not executed.
  let calls=0;
  let ribbonAction=null;
  class TestPlugin{
    async loadData(){return null} async saveData(){}
    addRibbonIcon(_icon,_label,cb){ribbonAction=cb}
    addCommand(){} registerMarkdownCodeBlockProcessor(){}
  }
  Module._load=function(spec,parent,...rest){
    if(parent?.filename.endsWith(path.join('plugin','main.js'))){
      if(spec==='obsidian')return {Plugin:TestPlugin,Modal:class{},Notice:class{}};
      if(spec==='node:child_process')return {execFile(cmd,args,options,cb){
        ++calls;assert.equal(cmd,process.execPath);assert.equal(options.cwd,runtime);
        const dir=path.join(runtime,'jobs',args.at(-1)),opts=JSON.parse(fs.readFileSync(path.join(dir,'options.json')));
        assert.equal(opts.mode,'local');assert.equal(fs.readFileSync(path.join(dir,'source.txt'),'utf8'),words+'\n');
        assert.equal(fs.readFileSync(path.join(dir,'feedback.txt'),'utf8'),'');
        const result={ok:true,mode:'local',model:opts.model,effort:null,proposal:
          {title:'Проверка',summary:'Чтобы записать карточку, нужно одобрение.',sourceLine:1,quote:words,uncertainty:'Проверен один пример.'}};
        write(path.join(dir,'result.json'),JSON.stringify(result));cb(null,'','');
      }};
    }
    return originalLoad.call(this,spec,parent,...rest);
  }
  const Librarian=require('../plugin/main.js'),p=new Librarian();
  p.app={vault:{adapter:{getBasePath:()=>vault},getAbstractFileByPath:r=>r,trash:async r=>{
    fs.renameSync(full(r),path.join(scratch,'fixture-trash.md'));
  }},workspace:{getActiveFile:()=>null}};
  await p.onload();assert.equal(calls,0);assert.equal(typeof ribbonAction,'function');
  assert.deepEqual(p.sources(),[raw]);await p.prepare(raw);assert.equal(p.error,'');assert.equal(calls,1);
  const row=p.db.rows[0];assert.equal(row.state,'pending');assert.equal(fs.existsSync(full(row.file)),false);
  await assert.rejects(p.apply(row));await p.prepare(raw);assert.equal(calls,1);assert.equal(p.db.rows.length,1);
  await p.decide(row,'approve');write(full(raw),words+' изменился');await assert.rejects(p.apply(row));
  write(full(raw),words+'\n');await p.apply(row);assert.equal(row.state,'applied');
  assert.ok(fs.readFileSync(full(row.file),'utf8').includes('status: draft'));
  await p.undo(row);assert.equal(row.state,'undone');assert.equal(fs.existsSync(full(row.file)),false);
}
smoke().then(()=>console.log('PASS: offline plugin load → prepare → review → write → undo; duplicate and changed source blocked.'))
 .catch(e=>{console.error(e);process.exitCode=1;})
 .finally(()=>{
   Module._load=originalLoad;
   if(path.dirname(fs.realpathSync(scratch))===temp && path.basename(scratch).startsWith('librarian-public-smoke-'))
     fs.rmSync(scratch,{recursive:true,force:true});
 });
