// 本地画板交互，仅使用当前 iframe 内存。
function installGuide(){
const mode=window.ryugiProps?.review
if(!['first','ready'].includes(mode))return
document.body.classList.add('guided')
const done=mode==='ready'
const ui={
 expanded:!done,teamStatus:done?'ok':'default',battleStatus:done?'ok':'default',
 teamCause:'',battleCause:'',skipped:'',dirty:false,
 level:60,cinema:0,potential:6,core:'F',engine:true,engLevel:60,refine:1,
 team:[true,true],shadows:[0,0],effects:[true,true,true,true,true,true,true,true,true],
 times:counts.map(x=>x[1]),crit:'期望',stun:true,defense:953,stunRatio:150,resistance:0,cycle:'默认循环'
}
const oldNav=nav,oldHandle=handle,oldContent=content,oldPaint=paintModal,oldReady=ready
const types=['角色与装备','队伍与 Buff','战斗与目标']
const stepKey=['profile','buff','events']
const skillNames=['核心被动','额外能力','核心被动','额外能力','核心被动','额外能力','强化特殊技','诸洋之王','极地重金属 4 件套']
const available=()=>[true,true,ui.team[0],ui.team[0],ui.team[1],ui.team[1],ui.team[1],ui.engine,![1,2,3,4].some(k=>state.missing.has(k))]
const active=()=>ui.effects.filter((v,i)=>v&&available()[i]).length
const teamName=()=>roster.slice(1).filter((v,i)=>ui.team[i]).join('、')||'未选队友'
const gearLabel=()=>ui.engine?`深海访客 ${ui.refine} 精`:'无音擎'
const battleLabel=()=>`${ui.cycle} · ${counts.length} 项`
function info(){
 return [
  {status:state.missing.size?'partial':'set',summary:`艾莲 ${ui.cinema} 影 · ${gearLabel()} · ${6-state.missing.size}/6 盘`},
  {status:ui.teamStatus,summary:`${teamName()} · ${active()} 项 Buff`,cause:ui.teamCause},
  {status:ui.battleStatus,summary:`${battleLabel()} · 防御 ${ui.defense}`,cause:ui.battleCause}
 ]
}
const waiting=()=>[1,2].filter(i=>info()[i].status!=='ok')
function invalidate(id,reason){
 const kind=id===1?'team':'battle'
 ui[kind+'Status']='changed'
 ui[kind+'Cause']=reason
 ui.expanded=true;ui.skipped=''
}
const statusLabel=k=>({set:'已配置',ok:'已确认',changed:'需再核对',default:'默认配置',partial:'有空槽位'})[k]
const stamp=(s,short=false)=>`<span class="statusTag ${s}">${icon(s==='ok'||s==='set'?'check':s==='changed'?'rotate-ccw':'circle-alert',13)}${short&&s==='default'?'待核对':statusLabel(s)}</span>`
function strip(){
 if(!ui.expanded)return ''
 const next=waiting()[0]
 return `<div class="stepsWrap"><div class="stepsRail surface" role="group" aria-label="配置引导">${info().map(({status,summary},i)=>`
 ${i?`<span class="railArrow">${icon('chevron-right',18)}</span>`:''}
 <button class="guideStep ${next===i?'next':''}" data-do="${stepKey[i]}" aria-label="第 ${i+1} 步 ${types[i]}，${statusLabel(status)}，${summary}" ${next===i?'aria-current="step"':''}>
 <span class="seq">${i+1}</span><span class="stepCopy"><span>${types[i]}${stamp(status,true)}</span><small>${summary}</small></span>
 ${i===next?`<span class="ctaArrow">去核对 ${icon('arrow-right',15)}</span>`:''}</button>`).join('')}
 ${ib('guideToggle','chevrons-up','收起配置引导','closeSteps')}</div></div>`
}
nav=function(){
 const shortcut=btn('guideToggle','<span>配置引导</span>','list-checks','guideLink'+(ui.expanded?' tint':''),`aria-label="${ui.expanded?'收起':'展开'}配置引导" aria-expanded="${ui.expanded}"`)
 return oldNav().replace('<div class="line user">','<div class="line user">'+shortcut)
}
const mark=k=>`<span class="badgeStep">${k}</span>`
function cta(key,label,ic){
 return btn(key,`${label}${icon('arrow-right',16)}`,ic,'primary wide reviewAction')
}
function teamFaces(){
 return `<div class="avatars">${roster.map((n,i)=>i&&!ui.team[i-1]?'':`<span>${portrait(i)}${n}</span>`).join('')}</div>`
}
function flag(){
 const n=waiting().length
 return n?btn('pending',`${n} 项待核对 ${icon('chevron-right',13)}`,'circle-alert','reviewFlag'):''
}
function checkedHint(idx){
 const current=info()[idx]
 if(current.status==='changed')return `<small class="reason">${current.cause}</small>`
 if(current.status==='ok')return ''
 return idx===1?'<small>请核对队友影画、音擎和触发条件。</small>':''
}
function activeGroups(){
 const enabled=available()
 return rows([[0,1],[2,3],[4,5,6],[7],[8]].map((ids,i)=>[buffs[i][0],ids.filter(id=>enabled[id]&&ui.effects[id]).map(id=>skillNames[id]).join('、')]).filter(pair=>pair[1]))
}
gear=function(){
 return `<button class="gear" data-do="engine">${ui.engine?img(3):icon('disc',24)}<span><small>音擎</small><strong>${ui.engine?'深海访客':'无音擎'}</strong></span><span class="grow"></span>${ui.engine?`<span>Lv.${ui.engLevel}</span><i></i>${ui.refine} 精`:''}${down()}</button>`
}
profile=function(){
 const lv=state.lv||12
 return `<section class="surface profileCard"><div class="agentHero"><div class="screenprint"></div>${img(0,'heroArt')}<div class="onTop">
 <div class="eyebrow">${mark(1)}角色与装备</div>
 ${btn('profile','艾莲 '+down(),'','agentName','title="艾莲 · 维多利亚家政"')}
 <div class="eyebrow"><em>S</em>${icon('snowflake',15)}冰 <i></i> 强攻</div></div></div><div class="pad">
 <div class="fields four">${field('等级',ui.level)}${field('影画',ui.cinema+' 影')}${field('潜能影像','P'+ui.potential)}${field('核心技',ui.core)}</div>
 <div class="spread skillHead"><b>技能等级</b><div class="line">${btn('lv:12','全 Lv12','',lv===12?'tiny tint':'tiny')}${btn('lv:16','全满级','',lv===16?'tiny tint':'tiny')}</div></div>
 <div class="skills">${skills.map((s,i)=>field(s,state.skillValues?.[i]||`Lv.${lv}`,'skills:'+i)).join('')}</div>
 </div>${gear()}</section>`
}
combat=function(){
 return `<section class="surface checksCard">
 <div class="pad groupTeam">
 <div class="spread"><h3>${mark(2)}队伍与 Buff</h3>${stamp(ui.teamStatus)}</div>
 <div class="spread members">${teamFaces()}${btn('buffToggle',`${active()} 项 ${icon(state.showBuff?'chevron-up':'chevron-down',13)}`,'','plain tiny',`aria-label="已生效 Buff ${active()} 项" aria-expanded="${!!state.showBuff}"`)}</div>
 ${state.showBuff?activeGroups():''}${checkedHint(1)}${cta('buff','配置队伍与 Buff','users')}
 </div><div class="pad groupBattle">
 <div class="spread"><h3>${mark(3)}战斗与目标</h3>${stamp(ui.battleStatus)}</div>
 <details><summary>${battleLabel()}<b>${ui.crit}${ui.stun?'':' · 未失衡'} ${down()}</b></summary>${rows(counts.map(([s],i)=>[s,'× '+ui.times[i]]))}</details>
 <div class="spread bossLine"><span>防御 ${ui.defense} · 失衡 ${ui.stunRatio}% · 冰抗 ${ui.resistance}%</span>${btn('enemy','Boss 设置','','tiny')}</div>
 ${checkedHint(2)}${cta('events','配置技能循环','list-ordered')}
 </div></section>`
}
function summaryTop(){
 return `<section class="surface resultTop"><div class="spread"><div class="line totalLabel">${icon('crosshair',17)}当前总伤害${flag()}</div><b class="damage">7,158,875</b></div>
 ${panel().replace('<th>属性</th>',`<th><span class="attrLabel">属性</span><button class="pickStats" data-do="focusStats" title="${state.brief?'显示全部属性':'只看重点属性'}" aria-pressed="${state.brief}">${state.brief?'显示全部':'只看重点'} ${icon('list-filter',13)}</button></th>`)}</section>`
}
function guidedMobile(){
 return `<section class="surface phoneTop"><div class="spread">${btn('profile',`${portrait()}<span><strong>艾莲 ${down()}</strong><small>Lv.${ui.level} · ${ui.cinema} 影 · P${ui.potential} · 核心 ${ui.core}</small></span>`,'','person')}${total(false)}</div>
 ${waiting().length?btn('pending',`${waiting().length} 项计算条件待核对 <span>查看 ${icon('chevron-right',14)}</span>`,'circle-alert','reviewFlag'):''}
 <div class="compactActions" aria-label="配置战斗条件">${btn('buff',`${pairIfPresent()}队伍与 Buff`,'',waiting()[0]===1?'primary':'softAction')}${btn('events','技能循环',ui.battleStatus==='ok'?'check':'list-ordered',waiting()[0]===2?'primary':'softAction')}${btn('enemy','Boss','','bossBtn')}</div></section>`
}
function pairIfPresent(){return `<span class="pair">${ui.team.map((ok,i)=>ok?portrait(i+1):'').join('')}</span>`}
layout=function(){
 const warn=ui.dirty?`<div class="sampleNote">${icon('info',14)}已改动样例，伤害仍为原配装快照。${action('还原','','reloadSample')}</div>`:''
 if(narrow())return strip()+`<main>${guidedMobile()}${warn}${tabs([['discs','六盘'],['profile','角色'],['opt','优化'],['stats','面板'],['white','白盒']])}${state.section==='white'?proof():state.section==='stats'?panel():section(state.section)}${state.section==='discs'?optimizer():''}</main>`
 return strip()+`<main><aside class="column agentCol">${profile()}${combat()}</aside><div class="column mid">${grid()}${optimizer()}</div><aside class="column result">${warn}${summaryTop()}${proof()}</aside></main>`
}

const choice=(n,label,list,selected)=>`<label>${label}<select name="${n}">${list.map((s,i)=>`<option value="${i}" ${i===selected?'selected':''}>${s}</option>`).join('')}</select></label>`
const number=(id,label,v,min,max,step=1)=>`<label>${label}<input type="number" name="${id}" value="${v}" min="${min}" max="${max}" step="${step}" required></label>`
const check=(key,label,on)=>`<label class="check"><input name="${key}" type="checkbox" ${on?'checked':''}>${label}</label>`
const levels=(n,suffix)=>Array.from({length:n},(_,i)=>i+suffix)
function overview(idx){
 const a=info()[idx]
 return `<div class="reviewStrip"><span>${a.cause||a.summary}</span>${stamp(a.status)}</div>`
}
function equipSheet(){
 return `<div class="spread"><div class="line">${portrait()}<b>艾莲</b> 冰 · 强攻</div>${action('选择角色','user-round','agents')}</div>
 <div class="four fields">${number('level','等级',ui.level,1,60)}${choice('cinema','影画',levels(7,' 影'),ui.cinema)}${choice('pot','潜能影像',levels(7,'').map(v=>'P'+v),ui.potential)}${choice('core','核心技',['未激活','A','B','C','D','E','F'],['未激活','A','B','C','D','E','F'].indexOf(ui.core))}</div>
 <div class="spread"><h3>技能等级</h3><div class="line">${btn('lv:12','全 Lv12')}${btn('lv:16','全满级')}</div></div>
 <div class="form skillForm">${skills.map((s,i)=>choice('skill'+i,s,Array.from({length:16},(_,j)=>'Lv.'+(j+1)),(Number(state.skillValues?.[i].slice(3))||state.lv||12)-1)).join('')}</div>
 <h3>音擎</h3>${engineForm()}<div class="spread"><h3>驱动盘</h3><span>${6-state.missing.size} / 6 件 · ${['自选','已有套装','优化结果'][state.source]}</span></div>
 <div class="six">${order.map(i=>`<div><b>${i}</b>${state.missing.has(i)?'空槽位':discImg(i)+setName(i)}</div>`).join('')}</div>`
}
function engineForm(){
 return `<div class="fields engFields">${choice('engine','音擎',['深海访客','无音擎'],ui.engine?0:1)}${number('engLevel','等级',ui.engLevel,1,60)}${choice('refine','精修',levels(5,' 精').map((_,i)=>(i+1)+' 精'),ui.refine-1)}</div>`
}
function buffSheet(){
 return `${overview(1)}
 <div class="sheetIntro"><h3>队友与影画</h3><small>核对队友、音擎和触发条件，再确认当前选择。</small></div>
 <div class="teamFields">${ui.team.map((include,i)=>`<section class="mate"><div>${portrait(i+1)}${check('mate'+i,roster[i+1],include)}</div>${choice('shadow'+i,'影画',levels(7,' 影'),ui.shadows[i])}</section>`).join('')}</div>
 <div class="spread"><h3>生效条件</h3><small>已选择 <b id="effectCount">${active()}</b> 项</small></div>
 <div class="effectList">${[[0,1],[2,3],[4,5,6],[7],[8]].map((ids,k)=>`<section data-effect-group="${k}"><b>${k<3?roster[k]:k===3?'自身音擎':'驱动盘'}</b>
 <div>${ids.map(i=>check('eff'+i,skillNames[i],ui.effects[i])).join('')}</div>
 ${k===3?`<small>${ui.engine?'深海访客 · 普通攻击命中、冲刺攻击造成冰属性伤害':'未装备音擎'}</small>`:k===4?`<small>${available()[8]?'冻结或碎冰后追加增伤 · 样例覆盖率 70%':'当前配装未满足 4 件套'}</small>`:''}
 </section>`).join('')}</div>
 <details class="otherBuff"><summary>队友装备、场地、Boss 与自定义 Buff ${down()}</summary><p>这份配装未启用队友音擎、队友套装、场地、Boss 或自定义 Buff。</p></details>`
}
function enemyForm(){
 return `<div class="form enemyForm">${number('def','防御值',ui.defense,0,99999,'any')}${number('ratio','初始失衡倍率 %',ui.stunRatio,1,9999,'any')}${number('resist','冰抗性 %',ui.resistance,-999,999,'any')}<div><small>快捷抗性</small><div class="line">${[0,20,-20].map(n=>btn('setRes:'+n,n+'%','','tiny')).join('')}</div></div></div>`
}
function battleSheet(){
 return `${overview(2)}
 <div class="form">${choice('cycle','技能循环',['默认循环','自定义循环'],ui.cycle==='默认循环'?0:1)}${choice('crit','暴击模式',['期望','暴击','非暴击'],['期望','暴击','非暴击'].indexOf(ui.crit))}</div>
 <div class="spread"><h3>目标事件 · 7 项</h3>${check('stun','已失衡',ui.stun)}</div>
 <div class="eventList">${counts.map(([s],i)=>`<label><span>${i+1}</span>${s}<input name="count${i}" type="number" value="${ui.times[i]}" min="1" max="999" required></label>`).join('')}</div>
 <h3>Boss / 敌方效果</h3>${enemyForm()}`
}
function pendingSheet(beforeRun){
 const states=info()
 return `<p class="explainPending">${beforeRun?'队伍增益或战斗目标不同，最佳配装也可能不同。请核对以下设置。':'请核对下列设置是否符合实际配队与战斗环境。'}</p>
 <div class="reviewList">${states.map(({status,summary,cause},i)=>`
 ${btn('reviewStep:'+i,`<span class="seq">${i+1}</span><span class="reviewText"><span>${types[i]} ${stamp(status)}</span><small>${summary}</small>${cause?`<small class="reason">${cause}</small>`:''}</span><span class="jump">${waiting().includes(i)?'去核对':'查看'} ${icon('chevron-right',14)}</span>`,'','reviewRow')}`).join('')}</div>
 ${beforeRun?'<small>直接优化不会把条件标记为已确认。相同条件下不再重复弹窗。</small>':''}`
}
const isProfile=id=>id==='profile'||id==='skills'
content=function(act,arg){
 if(isProfile(act))return ['1　角色与装备',equipSheet(),'应用配置']
 if(act==='engine')return ['音擎设置',engineForm()+'<small>更换音擎或调整精修后，需要重新核对自身音擎 Buff。</small>','应用配置']
 if(act==='buff')return ['2　配置队伍与 Buff',buffSheet(),'确认并应用']
 if(act==='events')return ['3　技能循环与战斗目标',battleSheet(),'确认并应用']
 if(act==='enemy')return ['Boss / 敌方效果',enemyForm(),'应用设置']
 if(act==='pending'||act==='precheck')return [act==='pending'?'核对计算条件':'优化前检查',pendingSheet(act==='precheck')]
 return oldContent(act,arg)
}
const fieldIn=n=>$('dialog [name="'+n+'"]')
function syncEffects(){
 let n=0
 document.querySelectorAll('dialog [data-effect-group]').forEach(group=>{
  const k=+group.dataset.effectGroup
  const off=k===1||k===2?!fieldIn('mate'+(k-1)).checked:k===3?!ui.engine:k===4?!available()[8]:false
  group.classList.toggle('mutedGroup',off)
  group.querySelectorAll('input').forEach(el=>{el.disabled=off;if(!off&&el.checked)n++})
 })
 $('#effectCount').textContent=n
}
function validate(){
 const apply=$('dialog [data-do="apply"]')
 if(!apply||!$('#invalidReview'))return
 const error=$('dialog input:invalid')
 apply.disabled=!!error
 $('#invalidReview').hidden=!error
 if(error){
  const name=error.closest('label').innerText.replace(/\s+/g,' ').trim()
  $('#invalidReview').textContent=`${name} 需填写 ${error.min} 至 ${error.max} 之间的${error.step==='any'?'数值':'整数'}。`
 }
}
paintModal=function(){
 oldPaint()
 const id=stack.at(-1)?.split(':')[0],dialog=$('dialog')
 dialog.removeAttribute('data-guide')
 if(!id)return
 const footer=$('dialog .dialogFoot')
 if(id==='precheck'||id==='pending'){
  dialog.dataset.guide=id
  footer.innerHTML=`${btn('close','返回','','plain')}<span class="grow"></span>${id==='precheck'?btn('skipRun','继续优化'):''}${btn('goCheck','前往核对','arrow-right','primary')}`
 }else if(['profile','skills','engine','events','enemy','buff'].includes(id)){
  dialog.dataset.guide=id
  footer.insertAdjacentHTML('afterbegin','<div role="alert" id="invalidReview" hidden></div>')
  footer.querySelector('small').textContent='交互预览 · 沿用原伤害快照'
  if(id==='buff')syncEffects()
  validate()
 }
}
document.addEventListener('input',e=>{
 if(e.target.closest('dialog[data-guide]')){
  if($('#effectCount'))syncEffects()
  validate()
 }
})
document.addEventListener('change',e=>{
 if(e.target.name?.startsWith('count')&&fieldIn('cycle'))fieldIn('cycle').value='1'
})

const totalPending=()=>waiting().length
function checkKey(){
 return JSON.stringify([ui.team,ui.shadows,ui.effects,ui.times,ui.cinema,ui.engine,ui.refine,ui.cycle,ui.stun,ui.crit,ui.stunRatio,ui.resistance,ui.defense,ui.potential,ui.core,ui.level,ui.engLevel,state.skillValues||skills.map(()=>`Lv.${state.lv||12}`)])
}
function applySettings(id){
 validate()
 if($('dialog input:invalid'))return
 const value=n=>+fieldIn(n).value,checked=n=>fieldIn(n).checked
 const before=checkKey(),wasOpen=totalPending()
 if(isProfile(id)){
  if(ui.core!==fieldIn('core').selectedOptions[0].textContent||ui.potential!==value('pot'))invalidate(1,'核心技或潜能已变更，请核对自身增益。')
  if(ui.cinema!==value('cinema')){
   invalidate(1,'影画已变更，请检查角色增益。')
   invalidate(2,'影画已变更，请核对技能循环。')
  }
  ui.level=value('level');ui.cinema=value('cinema');ui.core=fieldIn('core').selectedOptions[0].textContent
  ui.potential=value('pot')
  state.skillValues=skills.map((_,j)=>'Lv.'+(1+value('skill'+j)))
  state.lv=new Set(state.skillValues).size===1?value('skill0')+1:-1
 }
 if(isProfile(id)||id==='engine'){
  const engine=value('engine')===0
  if(ui.engine!==engine||engine&&ui.refine!==value('refine')+1)invalidate(1,'音擎已变更，请核对音擎增益。')
  ui.engine=engine;ui.refine=value('refine')+1;ui.engLevel=value('engLevel')
 }
 if(id==='buff'){
  const mates=ui.team.map((_,j)=>checked('mate'+j))
  if(mates.some((e,j)=>e!==ui.team[j]))invalidate(2,'队伍已变更，请检查技能循环与失衡。')
  ui.team=mates;ui.shadows=mates.map((_,j)=>value('shadow'+j))
  ui.effects=ui.effects.map((_,j)=>checked('eff'+j))
  ui.teamStatus='ok';ui.teamCause=''
 }
 if(id==='enemy'||id==='events'){
  const target=[value('def'),value('ratio'),value('resist')]
  if(id==='enemy'&&target.join()!==[ui.defense,ui.stunRatio,ui.resistance].join())invalidate(2,'敌方参数已变更，请核对战斗目标。')
  ;[ui.defense,ui.stunRatio,ui.resistance]=target
  if(id==='events'){
   ui.times=ui.times.map((_,j)=>value('count'+j))
   ui.cycle=fieldIn('cycle').selectedOptions[0].textContent
   ui.stun=checked('stun');ui.crit=fieldIn('crit').selectedOptions[0].textContent
   ui.battleStatus='ok';ui.battleCause=''
  }
 }
 if(before!==checkKey()){
  ui.dirty=true;state.ready=false;if(state.source===2)state.source=0
  ui.skipped=''
 }
 if(wasOpen&&!totalPending())ui.expanded=false
 stack.pop()
 if(stack.at(-1)==='pending'&&!totalPending())stack.pop()
 if(stack.at(-1)==='precheck'&&!totalPending())stack.pop()
 draw();paintModal()
 if(!stack.length){
  if(wasOpen&&!totalPending())toast('核对完成，可直接开始优化。')
  else if(id==='buff'||id==='events')toast(`${id==='buff'?'队伍与 Buff':'战斗与目标'}已确认${totalPending()?'，还有 1 项待核对。':'。'}`)
  else toast('已更新画板中的配置。')
 }
}
const resetUI=JSON.stringify(ui),resetState=JSON.stringify({...state,skillValues:null,lv:12,showBuff:false,all:false,fold:false})
handle=function(key){
 const [actionName,arg]=key.split(':'),id=stack.at(-1)?.split(':')[0]
 if(key==='reloadSample'){
  Object.assign(ui,JSON.parse(resetUI));Object.assign(state,JSON.parse(resetState),{locked:new Set(),excluded:new Set(),missing:new Set()})
  if(narrow())state.section='white'
  clearTimeout(task);draw();return
 }
 if(key==='guideToggle'){ui.expanded=!ui.expanded;draw();$('#app').scrollTop=0;return}
 if(key==='run'&&!state.running&&totalPending()&&ui.skipped!==checkKey()){
  openModal('precheck');return
 }
 if(key==='skipRun'){
  ui.skipped=checkKey();stack.length=0;paintModal();oldHandle('run');return
 }
 if(key==='goCheck'||actionName==='reviewStep'){
  const step=key==='goCheck'?waiting()[0]:+arg
  if(step!==undefined)openModal(stepKey[step])
  return
 }
 if(actionName==='setRes'){fieldIn('resist').value=arg;validate();return}
 if(actionName==='lv'&&isProfile(id)){
  skills.forEach((s,j)=>fieldIn('skill'+j).value=+arg-1)
  return
 }
 if(key==='apply'&&['profile','engine','skills','events','enemy','buff'].includes(id)){
  applySettings(id);return
 }
 if(actionName==='lv'&&!id&&state.lv!==+arg){ui.dirty=true;state.ready=false;if(state.source===2)state.source=0}
 if(key==='fixed'&&id==='agents'){
  $('dialog .dialogFoot small').textContent='本轮固定使用艾莲的伤害快照'
  return
 }
 const polar=available()[8]
 oldHandle(key)
 if(polar!==available()[8]){
  invalidate(1,'4 件套效果已变化，请核对驱动盘增益。')
  draw()
 }
}
ready=function(){
 const polar=available()[8]
 oldReady()
 if(polar!==available()[8]){
  invalidate(1,'优化后的套装已变更，请核对增益。')
  draw()
 }
}
}
