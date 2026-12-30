const {Plugin,Modal,Notice}=require('obsidian')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createHash,randomUUID}=require('node:crypto')
const {execFile}=require('node:child_process')
const HOME=process.env.AI_WORKSCAPE_LIBRARIAN_HOME || path.join(os.homedir(),'.ai-workscape','librarian')
const PWSH=process.env.AI_WORKSCAPE_PWSH || path.join(process.env.ProgramFiles || 'C:\\Program Files','PowerShell','7','pwsh.exe')
const within=(parent,child)=>{const r=path.relative(parent,child);return r===''||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep))}
function runtimeReady(vault){
  if(process.platform!=='win32')throw Error('Для этой версии нужен Obsidian Desktop на Windows.')
  if(!path.isAbsolute(HOME)||!path.isAbsolute(PWSH)||!fs.existsSync(PWSH))throw Error('Укажите абсолютный путь к PowerShell 7. См. инструкцию Librarian.')
  for(const name of ['jobs','start.ps1'])if(!fs.existsSync(path.join(HOME,name)))throw Error('Установите среду Librarian вне хранилища и создайте папку jobs.')
  const home=fs.realpathSync(HOME),jobs=fs.realpathSync(path.join(HOME,'jobs'))
  if(within(vault,home)||within(home,vault)||jobs!==path.join(home,'jobs'))throw Error('Среда и задания должны находиться отдельно от хранилища.')
}
const RAW='LLM Wiki/raw/', DEST='LLM Wiki/wiki/concepts/'
const sha=v=>createHash('sha256').update(v).digest('hex')
const allowed=s=>s.startsWith(RAW)&&/^[^\.\\/:*?"<>|#\[\]\r\n][^\\/:*?"<>|#\[\]\r\n]*\.md$/i.test(s.slice(RAW.length))
const fail=msg=>{throw Error(msg)}
const day=()=>{const d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}
const target=src=>DEST+'hermes-'+sha(src).slice(0,16)+'.md'
const idOf=r=>sha(JSON.stringify([r.src,r.hash,r.rev,r.file,r.text,r.title,r.line,...(r.route?[r.route]:[])]))
const defaultModels={"gpt-6.3-astra":["low","medium","high","xhigh","max"],"gpt-6.2-astra":["low","medium","high","xhigh","max"],"gpt-6.2-sol":["low","medium","high","xhigh","max"],"gpt-6.1-terra":["low","medium","high","xhigh"],"gpt-6.1-sol":["low","medium","high","xhigh","max"],"gpt-6-astra":["low","medium","high","xhigh","max"],"gpt-6-sol":["low","medium","high","xhigh","max"],"gpt-6-luna":["low","medium","high","xhigh","max"],"gpt-5.6-luna":["low","medium","high","xhigh","max"]}
const efforts={none:'Без рассуждения',low:'Низкий',medium:'Средний',high:'Высокий',xhigh:'Очень высокий',max:'Максимальный'}
const local={mode:'local',model:'qwen/qwen3.5-9b',effort:null}
const describe=o=>o?.mode==='pro'?'Pro · '+o.model+' · '+efforts[o.effort]:'Local · Qwen 3.5 9B'
function modelList(data){
  const rows=Object.entries(data||{}).filter(([name,v])=>/^[a-z0-9][a-z0-9.-]{1,63}$/.test(name)&&Array.isArray(v)&&v.length&&v.every(x=>Object.hasOwn(efforts,x)))
  return Object.fromEntries(rows)
}
function safe(s,n){
  if(typeof s!=='string'|| !s.trim() ||s.length>n || /[\u0000-\u001f<>\x60[\]{}!\\]|https?:|%%|obsidian:/i.test(s))fail('Ответ содержит разметку или слишком длинный текст. Запустите ещё раз.')
  return s.trim()
}
function proposal(src,bytes,obj,rev){
  if(!allowed(src))fail('Нужен Markdown из LLM Wiki/raw.')
  const title=safe(obj.title,140),summary=safe(obj.summary,1700)
  const quote=obj.quote,note=safe(obj.uncertainty,800)
  const line=obj.sourceLine,lines=bytes.toString('utf8').split(/\r?\n/)
  if(!Number.isInteger(line)||typeof quote!=='string'||quote.length<8||quote.length>650||!lines[line-1]?.includes(quote))fail('Цитата не найдена в указанной строке. Запись остановлена.')
  const rendered=quote.replace(/[\\`*_[\]{}<>!#|~%$^]/g,'\\$&')
  const link='[['+src.slice(0,-3)+']]'
  const text=['---','title: '+JSON.stringify(title),'type: concept','status: draft','created: '+day(),'updated: '+day(),
    'tags:','  - ai-workspace','sources:','  - '+JSON.stringify(link),'---','','# '+title,'',summary,'',
    '## Основание','',link+' · строка '+line,'','> '+rendered,'','## Что проверить','',note,''].join('\n')
  const r={src,hash:sha(bytes),file:target(src),title,line,text,rev,state:'pending'}
  r.id=idOf(r)
  return r
}
async function run(bytes,feedback,opts){
  const job=randomUUID().replaceAll('-',''),dir=path.join(HOME,'jobs',job)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir,'options.json'),JSON.stringify(opts),{flag:'wx'})
  if(opts.mode!=='catalog'){
    fs.writeFileSync(path.join(dir,'source.txt'),bytes,{flag:'wx'})
    fs.writeFileSync(path.join(dir,'feedback.txt'),feedback,{flag:'wx'})
  }
  await new Promise((ok,no)=>execFile(PWSH,
    ['-NoLogo','-NoProfile','-NonInteractive','-File',path.join(HOME,'start.ps1'),'-JobId',job],
    {windowsHide:true,timeout:180000,cwd:HOME},(e,out,err)=>{
      if(!e)return ok()
      no(Error(opts.mode==='local'?'Проверьте LM Studio, порт 1234 и контекст Qwen 65 536.':'Проверьте запуск Hermes и подключение Codex.'))
    }))
  const file=path.join(dir,'result.json')
  for(let i=0;i<420;i++){
    if(fs.existsSync(file)){
      const answer=JSON.parse(fs.readFileSync(file,'utf8'))
      if(!answer.ok){
        const reasons={ModelSelection:'Обновите список моделей и выберите доступный уровень.',NoEvidence:'Нужна строка источника длиной хотя бы 8 символов.',Evidence:'Не найдена опорная строка. Повторите запуск.',JSONDecodeError:'Модель не завершила ответ. Попробуйте ещё раз.',AuthError:'Проверьте вход в Codex в Hermes.'}
        fail((reasons[answer.error]||'Hermes не завершил задачу. '+answer.error)+' · '+job)
      }
      if(opts.mode==='catalog')return modelList(answer.models)
      if(answer.mode!==opts.mode||answer.model!==opts.model||answer.effort!==opts.effort)fail('Подключение не совпадает с выбранным. Запись остановлена.')
      return {job,dir,obj:answer.proposal}
    }
    await new Promise(ok=>setTimeout(ok,1000))
  }
  fail('Истекло время ожидания Hermes. Проверьте запуск '+job)
}
function choose(el,label,items,value,change){
  const group=el.createEl('label')
  Object.assign(group.style,{display:'grid',gap:'5px',flex:'1 1 155px',minWidth:'0'})
  group.createEl('small',{text:label})
  const select=group.createEl('select')
  select.style.width='100%'
  for(const [key,text] of items)select.createEl('option',{value:key,text})
  select.value=value
  select.onchange=()=>change(select.value)
  return select
}
function button(el,label,fn,primary=false){
  const b=el.createEl('button',{text:label,cls:primary?'mod-cta':''})
  b.onclick=async ev=>{ev.preventDefault();ev.stopPropagation();if(b.disabled)return
    b.disabled=true
    try{await fn()}catch(err){new Notice('Librarian · '+err.message,12000)}finally{b.disabled=false}}
}
function actions(el){
  const row=el.createDiv()
  Object.assign(row.style,{display:'flex',gap:'8px',flexWrap:'wrap',margin:'12px 0'})
  return row
}
const labels={pending:'На проверке',approve:'Одобрено',revise:'Доработка',reject:'Отклонено',defer:'Отложено',applied:'Записано',undone:'Отменено'}
class Inbox extends Modal {
  constructor(p){super(p.app);this.p=p}
  onOpen(){this.p.dialog=this;this.draw()}
  onClose(){this.p.dialog=null;this.contentEl.empty()}
  draw(){
    const p=this.p,el=this.contentEl;el.empty()
    this.setTitle('Librarian · Hermes')
    if(p.busy)el.createEl('p',{text:p.progress||'Операция выполняется…'})
    if(p.error)el.createEl('p',{text:p.error,cls:'mod-warning'})
    if(!p.busy){
      const modes=actions(el)
      button(modes,'Local · Qwen',()=>{p.mode='local';p.error='';this.draw()},p.mode==='local')
      button(modes,'Pro · Codex',()=>{p.mode='pro';p.error='';this.draw()},p.mode==='pro')
      if(p.mode==='pro'){
        const selects=actions(el)
        const updateEfforts=()=>{
          const levels=p.models[p.model]
          if(!levels.includes(p.effort))p.effort=levels.includes('medium')?'medium':levels[0]
          level.empty()
          for(const k of levels)level.createEl('option',{value:k,text:efforts[k]+' · '+k})
          level.value=p.effort
        }
        choose(selects,'Модель Codex',Object.keys(p.models).map(m=>[m,m]),p.model,value=>{p.model=value;updateEfforts();p.persist()})
        const level=choose(selects,'Уровень рассуждения',[],'',v=>{p.effort=v;p.persist()})
        updateEfforts()
        button(actions(el),'Обновить список моделей',()=>p.updateModels())
        el.createEl('p',{text:'При отправке в Codex выбранный текст и замечание к доработке передаются OpenAI через Hermes. Расходуется лимит Codex.'})
      }else el.createEl('p',{text:'Qwen 3.5 9B · обработка на этом компьютере через LM Studio.'})
      const files=p.sources()
      if(!files.length)el.createEl('p',{text:'Добавьте файл .md в LLM Wiki/raw. Обрабатывается один файл до 5 000 символов.'})
      else {
        if(!files.includes(p.selected))p.selected=files[0]
        const list=choose(actions(el),'Источник',files.map(f=>[f,f]),p.selected,v=>{p.selected=v})
        button(actions(el),p.mode==='pro'?'Отправить в Codex':'Подготовить локально',()=>p.prepare(list.value),true)
      }
    }
    const rows=p.db.rows.slice().reverse()
    if(!rows.length)return
    el.createEl('h3',{text:'Очередь и история'})
    for(const r of rows){
      const detail=el.createEl('details')
      detail.open=p.view===r.id||(!p.view && r===rows[0])
      detail.createEl('summary',{text:labels[r.state]+' · '+r.title+' · ред. '+r.rev})
      detail.createEl('small',{text:describe(r.route)+' · '+r.src})
      const top=actions(detail)
      button(top,'Источник · стр. '+r.line,async()=>{if(!allowed(r.src))fail('Путь изменён');this.close();await p.app.workspace.openLinkText(r.src,'',true)})
      detail.createEl('small',{text:'Новый черновик · '+r.file})
      const box=detail.createEl('pre',{text:r.text})
      Object.assign(box.style,{whiteSpace:'pre-wrap',wordBreak:'break-word',fontSize:'0.92em',padding:'12px'})
      if(r.feedback)detail.createEl('p',{text:'Замечание · '+r.feedback})
      if(p.busy||['undone','reject','revise'].includes(r.state))continue
      const row=actions(detail)
      if(r.state==='applied'){
        button(row,'Открыть карточку',()=>{p.verify(r);this.close();return p.app.workspace.openLinkText(r.file,'',true)})
        button(row,'Отменить запись…',()=>{row.empty();button(row,'Переместить этот черновик в корзину',()=>p.undo(r))})
        continue
      }
      if(r.state==='approve'){
        button(row,'Записать черновик в Wiki',()=>p.apply(r),true)
        button(row,'Снять одобрение',()=>p.decide(r,'pending'))
        continue
      }
      detail.createEl('small',{text:'Сверьте пересказ с цитатой. Модель может ошибаться.'})
      button(row,'Одобрить',()=>p.decide(r,'approve'),true)
      button(row,'Отклонить',()=>p.decide(r,'reject'))
      if(r.state==='pending')button(row,'Отложить',()=>p.decide(r,'defer'))
      const feedback=detail.createEl('textarea',{placeholder:'Что исправить в новой редакции?'})
      feedback.maxLength=600;feedback.style.width='100%'
      button(actions(detail),p.mode==='pro'?'Отправить на доработку в Codex':'Доработать локально',()=>{if(!feedback.value.trim())fail('Напишите замечание.');return p.prepare(r.src,r,feedback.value.trim())})
    }
  }
}
class Librarian extends Plugin{
  async onload(){
    this.db=await this.loadData()||{rows:[]}
    this.mode='local'
    this.models=modelList(this.db.models)
    if(!Object.keys(this.models).length)this.models=defaultModels
    this.model=this.db.model||'gpt-6-luna'
    this.effort=this.db.effort||'medium'
    this.normalize()
    this.root=fs.realpathSync(this.app.vault.adapter.getBasePath())
    this.addRibbonIcon('library-big','Librarian · выбрать режим',()=>this.start('local',false))
    this.addCommand({id:'run-review',name:'Librarian Local · запустить Qwen',callback:()=>this.start('local')})
    this.addCommand({id:'run-pro',name:'Librarian Pro · выбрать модель Codex',callback:()=>this.start('pro')})
    this.addCommand({id:'review-inbox',name:'Открыть очередь',callback:()=>this.show()})
    this.registerMarkdownCodeBlockProcessor('hermes-review',(_,el,ctx)=>{
      if(ctx.sourcePath!=='index-2.md')return
      const row=actions(el)
      button(row,'Librarian Local',()=>this.start('local'))
      button(row,'Librarian Pro',()=>this.start('pro'),true)
      button(row,'Очередь и история',()=>this.show())
    })
  }
  normalize(){
    if(!Object.hasOwn(this.models,this.model))this.model=Object.keys(this.models)[0]
    const levels=this.models[this.model]
    if(!levels.includes(this.effort))this.effort=levels.includes('medium')?'medium':levels[0]
  }
  persist(){
    Object.assign(this.db,{model:this.model,effort:this.effort,models:this.models})
    return this.saveData(this.db).catch(()=>new Notice('Настройки модели не удалось сохранить.'))
  }
  async updateModels(){
    if(this.busy)return
    this.busy=true;this.progress='Hermes запрашивает список моделей Codex без отправки заметок.';this.error='';this.refresh()
    try{
      runtimeReady(this.root);const available=await run(null,'',{mode:'catalog'})
      if(!Object.keys(available).length)fail('Нет доступных моделей Codex.')
      this.models=available;this.normalize();await this.persist()
      new Notice('Моделей Codex доступно: '+Object.keys(available).length)
    }catch(e){this.error=e.message}
    finally{this.busy=false;this.progress='';this.refresh()}
  }
  show(){if(this.dialog)this.dialog.draw();else new Inbox(this).open()}
  refresh(){if(this.dialog)this.dialog.draw()}
  checked(rel){
    const full=path.resolve(this.root,rel)
    if(!full.startsWith(this.root+path.sep)||fs.realpathSync(full)!==full||fs.lstatSync(full).isSymbolicLink())fail('Путь вне разрешённой папки.')
    return full
  }
  sources(){
    return fs.readdirSync(this.checked('LLM Wiki/raw'),{withFileTypes:true}).filter(x=>x.isFile())
      .map(x=>RAW+x.name).filter(allowed).sort()
  }
  readSource(src){
    if(!allowed(src))fail('Выберите .md непосредственно в LLM Wiki/raw.')
    const f=this.checked(src),s=fs.statSync(f)
    if(!s.isFile()||s.nlink!==1||s.size>20003)fail('Нужен отдельный текстовый файл до 5 000 символов.')
    const bytes=fs.readFileSync(f),text=bytes.toString('utf8').replace(/^\uFEFF/,'')
    if(!text.trim()||text.length>5000||text.includes('\uFFFD'))fail('Нужен непустой текст UTF-8 до 5 000 символов.')
    return bytes
  }
  start(mode='local',immediate=true){
    try{
      if(this.busy)return this.show()
      this.mode=mode
      const current=this.app.workspace.getActiveFile()?.path
      const files=this.sources()
      this.selected=files.includes(current)?current:files.length===1?files[0]:null
      this.error='';this.view=null
      this.show()
      if(mode==='local'&&immediate&&this.selected)return this.prepare(this.selected)
    }catch(e){new Notice(e.message)}
  }
  verify(r){
    if(!this.db.rows.includes(r)||!allowed(r.src)||r.file!==target(r.src)||r.id!==idOf(r))fail('Редакция или путь изменились.')
    this.checked('LLM Wiki/wiki/concepts')
  }
  validate(r){
    this.verify(r)
    if(sha(this.readSource(r.src))!==r.hash)fail('Источник изменился. Подготовьте новое предложение.')
    if(fs.existsSync(path.join(this.root,r.file)))fail('Карточка уже существует. Перезапись запрещена.')
  }
  async save(){await this.saveData(this.db);this.refresh()}
  async decide(r,state){
    if(this.busy)return
    this.verify(r)
    if(state==='approve')this.validate(r)
    r.state=state;r.approved=state==='approve'?r.id:null;this.view=r.id
    await this.save()
  }
  async apply(r){
    if(this.busy||r.state!=='approve'||r.approved!==r.id)fail('Проверьте и одобрите редакцию.')
    this.validate(r)
    fs.writeFileSync(path.join(this.root,r.file),r.text,{flag:'wx'})
    if(sha(fs.readFileSync(this.checked(r.file)))!==sha(r.text))fail('Проверьте записанный файл вручную.')
    r.state='applied';await this.save();new Notice('Черновик создан. '+r.file,9000)
  }
  async undo(r){
    if(this.busy||r.state!=='applied')return
    this.verify(r)
    if(sha(fs.readFileSync(this.checked(r.file)))!==sha(r.text))fail('Карточку изменили. Автоматический откат остановлен.')
    const f=this.app.vault.getAbstractFileByPath(r.file)
    if(!f)fail('Дождитесь индексации файла.')
    this.busy=true
    try{await this.app.vault.trash(f,true);r.state='undone';await this.save()}finally{this.busy=false;this.refresh()}
  }
  async prepare(src,prior=null,feedback=''){
    if(this.busy)return
    const opts=this.mode==='pro'?{mode:'pro',model:this.model,effort:this.effort}:local
    if(opts.mode==='pro'&&!this.models[opts.model]?.includes(opts.effort))fail('Выберите модель и уровень.')
    this.progress=describe(opts)+' · '+src+' · Hermes готовит предложение. Окно можно закрыть, оставьте Obsidian открытым.'
    this.busy=true;this.error='';this.selected=src;this.refresh()
    try{
      const bytes=this.readSource(src),hash=sha(bytes)
      if(!bytes.toString('utf8').split(/\r?\n/).some(s=>s.trim().length>=8))fail('Нужна строка источника длиной хотя бы 8 символов.')
      const prev=this.db.rows.filter(r=>r.src===src).at(-1)
      if(prior && (prior!==prev||prior.hash!==hash))fail('Начните с актуального источника и последней редакции.')
      const last=prev?.route||local
      const same=last.mode===opts.mode&&last.model===opts.model&&last.effort===opts.effort
      if(!prior && prev?.hash===hash && (same||prev.state==='applied') && !['undone','reject'].includes(prev.state)){
        this.view=prev.id;this.error='Уже есть предложение для этой версии. Открыта последняя редакция.';return
      }
      this.checked('LLM Wiki/wiki/concepts')
      if(fs.existsSync(path.join(this.root,target(src))))fail('Черновик уже существует. Перезапись запрещена.')
      runtimeReady(this.root);const {job,dir,obj}=await run(bytes,feedback,opts)
      if(sha(this.readSource(src))!==hash)fail('Источник изменился во время обработки.')
      const r=proposal(src,bytes,obj,(prev?.rev||0)+1)
      r.job=job;r.route=opts;r.id=idOf(r)
      const md=['---','type: llm-wiki-review','status: needs-review','decision: pending','revision: '+r.rev,
        'mode: '+opts.mode,'model: '+opts.model,'effort: '+(opts.effort||'null'),
        'operation: create','target: '+r.file,'sources:','  - '+JSON.stringify(src),'---','','# Proposed Wiki change',
        '','## What will change','','Создать черновик понятия.','','## Proposed content','',r.text,
        '## Evidence and uncertainty','',obj.uncertainty,'','## Human feedback',''].join('\n')
      fs.mkdirSync(path.join(dir,'Review'))
      fs.writeFileSync(path.join(dir,'Review','proposal.md'),md,{flag:'wx'})
      if(prev && ['pending','approve','defer'].includes(prev.state)){prev.state='revise';prev.approved=null;prev.feedback=feedback}
      this.db.rows.push(r);this.view=r.id;await this.save()
      new Notice('Hermes · предложение готово. Откройте очередь Librarian.',8000)
    }catch(e){this.error=e.message;new Notice('Librarian · '+this.error,12000)}
    finally{this.busy=false;this.progress='';this.refresh()}
  }
}
module.exports=Librarian
