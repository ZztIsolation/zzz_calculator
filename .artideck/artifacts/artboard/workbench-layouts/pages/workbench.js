/* 布局原型。所有选择留在当前画板，读数为同一份计算快照。 */
const $=s=>document.querySelector(s)
const narrow=()=>window.innerWidth<=760
const phone=window.innerWidth===402&&!!document.querySelector('ryugi-ios-shell')
const design=document.body.dataset.board
const state={theme:design==='b'?'dark':'light',section:design==='a'?'discs':design==='b'?'stage':'damage',source:0,slot:4,hit:0,metric:0,sort:false,ready:false,detail:false,locked:new Set(),excluded:new Set(),missing:new Set(),sets:[0,1,2],pair:[],rank:1,running:false,saved:false,brief:false}
const roster=['艾莲','琉音','千夏'], media=['ellen_joe.webp','liuyin.png','qianxia.png','zzz_wiki_225.png','polar_metal.png','woodpecker_electro.webp','shadow_harmony.webp','hormone_punk.webp']
const setList=['如影相随','极地重金属','激素朋克','啄木鸟电音']
const img=(i,c='')=>`<img class="${c}" src="media/${media[i]}" alt="">`
const portrait=(i=0)=>`<span class="portrait" title="${roster[i]}">${img(i)}</span>`
const pair=()=>`<span class="pair">${portrait(1)}${portrait(2)}</span>`
const icon=(s,size=16)=>s?`<ryugi-icon name="${s}" size="${size}" aria-hidden="true"></ryugi-icon>`:''
const btn=(act,label,ic='',cls='',extra='')=>`<button type="button" data-do="${act}" class="${cls}" ${extra}>${icon(ic)}${label}</button>`
const ib=(act,ic,title,cls='')=>btn(act,'',ic,'iconBtn '+cls,`title="${title}" aria-label="${title}"`)
const down=()=>icon('chevron-down',14)
const head=(text,ic,actions='')=>`<div class="spread head"><h2>${icon(ic,18)}${text}</h2>${actions}</div>`
const action=(str,ic,act)=>btn(act,str,ic,'link')
const rows=(items,cls='')=>`<div class="rows ${cls}">${items.map(([a,b])=>`<div class="spread"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`
const field=(label,value,act='profile')=>`<button data-do="${act}" class="field"><small>${label}</small><span>${value}${down()}</span></button>`
const chips=(l)=>`<div class="line">${l.map(v=>`<span class="chip">${v}</span>`).join('')}</div>`
const num=x=>Number(x.replaceAll(',',''))
const share=e=>(num(e.damage)/7158875*100).toFixed(1)+'%'
const counts=[['终结技 · 永冬狂宴',2],['急冻修剪法 · 一至三段',2],['霜锋（大体型）',3],['冰刃浪 · 一、二段',2],['强化特殊技 · 横扫',1],['强化特殊技 · 鲨卷风',1],['连携技 · 雪崩',1]]
const skills=['普通攻击','闪避','支援技','特殊技','连携技与终结技']
const buffs=[['艾莲','核心被动、额外能力'],['琉音','核心被动、额外能力'],['千夏','核心被动、额外能力、强化特殊技'],['深海访客','诸洋之王'],['极地重金属','4 件套（自身）']]
const stats=[['生命值','10,209','10,209'],['攻击力','3,034','4,134'],['防御力','805','805'],['暴击率','92.2%','112.2%'],['暴击伤害','146%','194%'],['冲击力','93','93'],['异常精通','93','93'],['异常掌控','94','94'],['能量自动回复','1.2','1.2'],['穿透值','18','18'],['穿透率','0%','0%'],['通用伤害加成','0%','40%']]
const order=[1,6,2,5,3,4]
const discs=[null,
 ['生命值','2,200',['暴击率 +2','7.2%'],['暴击伤害 +1','9.6%'],['攻击力 +1','6%'],['穿透值','9']],
 ['攻击力','316',['暴击率 +1','4.8%'],['暴击伤害 +2','14.4%'],['攻击力','3%'],['生命值','112']],
 ['防御力','184',['暴击率 +2','7.2%'],['暴击伤害','4.8%'],['攻击力 +1','6%'],['攻击力 +1','38']],
 ['暴击伤害','48%',['暴击率 +3','9.6%'],['攻击力 +1','6%'],['穿透值','9'],['生命值','112']],
 ['冰属性伤害加成','30%',['暴击率 +1','4.8%'],['暴击伤害 +1','9.6%'],['攻击力 +2','9%'],['防御力','15']],
 ['攻击力','30%',['暴击率 +2','7.2%'],['暴击伤害 +1','9.6%'],['攻击力 +1','38'],['生命值','112']]]
const gains=[['暴击伤害',10,1.267,1.251,'89,551','89,551'],['攻击力%',10,1.213,1.198,'85,780','85,780'],['穿透值',2,0.521,0.523,'37,071','37,459'],['攻击力（固定）',4,0.462,0.460,'32,906','32,906'],['暴击率',17,0,0,0,0]]
const setName=i=>i<=4?'极地重金属':'啄木鸟电音'
const discImg=i=>img(i<=4?4:5,'record')
function nav(){
 const pages=[['计算','calculator'],['驱动盘','database'],['账号','user-round'],['展柜','download'],['设置','settings'],['维护','settings-2']]
 const t=state.theme,titles={light:'浅色，切到深色',dark:'深色，切到跟随系统',system:'跟随系统，切到浅色'}
 return `<header><div class="bar"><div class="brand"><img src="media/zzz-mark.svg" width="30" alt="">ZZZ Calculator</div>
 <nav>${pages.map(([s,ic],i)=>btn(i?'outside:'+s:'home',s,ic,i?'':'current',i?'':'aria-current="page"')).join('')}</nav>
 <div class="line user">${ib('theme',{light:'sun',dark:'moon',system:'monitor'}[t],titles[t])}${btn('outside:账号','默认用户','user-round','plain')}</div></div></header>`
}
function agentHero(){
 return `<div class="agentHero"><div class="screenprint"></div>${img(0,'heroArt')}<div class="onTop">
 <div class="eyebrow"><em>S</em>${icon('snowflake',15)}冰 <i></i> 强攻</div>
 ${btn('profile','艾莲 '+down(),'','agentName')}
 <div class="heroTags">维多利亚家政</div></div></div>`
}
function gear(){
 return `<button class="gear" data-do="engine">${img(3)}<span><small>音擎</small><strong>深海访客</strong></span><span class="grow"></span><span>Lv.60</span><i></i>1 精${down()}</button>`
}
function profile(){
 return `<section class="surface">${agentHero()}<div class="pad">
 <div class="fields four">${field('等级','60')}${field('影画','0 影')}${field('潜能影像','P6')}${field('核心技','F')}</div>
 <div class="spread skillHead"><b>技能等级</b><div class="line">${btn('lv:12','全 Lv12','',(state.lv===16?'':'tint ')+'tiny')}${btn('lv:16','全满级','',(state.lv===16?'tint ':'')+'tiny')}</div></div>
 <div class="skills">${skills.map((s,i)=>field(s,state.skillValues?.[i]||`Lv.${state.lv||12}`,'skills:'+i)).join('')}</div></div>${gear()}</section>`
}
function combat(){
 return `<section class="surface combat">
 <div class="pad"><div class="spread"><div class="line">${btn('buffToggle',`局内 Buff <span class="count">9</span>${icon(state.showBuff?'chevron-up':'chevron-down',14)}`,'','bare strong',`aria-expanded="${!!state.showBuff}"`)}${pair()}</div>${action('选择 Buff','','buff')}</div>
 ${state.showBuff?rows(buffs):''}</div>
 <div class="pad"><div class="spread"><h3>计算设置</h3>${action('编辑事件','square-pen','events')}</div>
 <details><summary>默认循环 · 0 影带琉音轴 <b>7 项 ${down()}</b></summary>${eventSummary()}</details></div>
 <div class="pad"><div class="spread"><h3>Boss / 敌方效果</h3>${action('调整','sliders-horizontal','enemy')}</div>
 <div class="fields three">${field('防御预设','953','enemy')}${field('初始失衡','150%','enemy')}${field('冰抗性','0%','enemy')}</div></div></section>`
}
function eventSummary(){return rows(counts.map(([n,c])=>[n,'× '+c]))}
function panel(){
 return `<section class="surface pad panel">${head('属性面板','chart-no-axes-column',btn('focusStats',state.brief?'全部属性':'只看重点','list-filter','plain tiny',`aria-pressed="${state.brief}"`))}
 <table><thead><tr><th>属性</th><th>局外</th><th>局内</th></tr></thead><tbody>${stats.map(([l,a,b],i)=>{const k=[1,3,4,10].includes(i);return !k&&state.brief?'':`<tr><td class="${k?'hot':''}">${l}</td><td>${a}</td><td><b>${b}</b></td></tr>`}).join('')}</tbody></table></section>`
}
function total(foot=true){
 return `<div class="total"><div class="line">${icon('crosshair',17)}当前总伤害</div><div class="damage">7,158,875</div>${foot?`<div class="line sub">期望伤害<i></i>7 项事件<i></i>10 条明细</div>`:''}</div>`
}
function selectEvent(){
 return `<select aria-label="查看事件" data-select="event">${traces.map((e,i)=>`<option value="${i}" ${state.hit===i?'selected':''}>${e.name} ×${e.count} · ${e.damage}</option>`).join('')}</select>`
}
function traceMini(){
 const e=traces[state.hit]
 return `<section class="surface pad mini">${head('伤害白盒','layers',action('查看详情','arrow-up-right','white'))}${selectEvent()}
 <div class="miniResult">${['期望','暴击','非暴击'].map((n,i)=>`<div><small>${n}</small><b>${i===2?e.normal:e.damage}</b></div>`).join('')}</div>
 ${btn('white','查看乘区与来源 '+icon('chevron-right',15),'','wide')}</section>`
}
function white(full=false){
 const e=traces[state.hit]
 return `<section class="white ${full?'':'surface pad'}">
 ${head('伤害白盒','layers',`<div class="line">${action(state.all?'全部收起':'全部展开','','expand')}${action('查看详情','arrow-up-right','detail')}</div>`)}
 ${full||state.section!=='damage'?selectEvent():''}
 <div class="eventHead"><div class="spread"><strong>${e.name} ×${e.count}</strong><b>${e.damage}</b></div><div class="spread sub"><span>期望 / 暴击 ${e.damage}</span><span>非暴击 ${e.normal}</span></div></div>
 <div class="layers">${e.layers.map(([k,v,desc,src],i)=>`<details ${state.all||(!state.fold&&k==='最终伤害')?'open':''}>
 <summary>${down()}${k}<b>${v}</b></summary><div class="formula">${desc}${src?btn('source:'+i,src,'layers','tiny'):''}</div></details>`).join('')}</div></section>`
}
function chart(){
 const unsorted=traces.map((e,i)=>({...e,i}))
 const items=state.sort?unsorted.sort((a,b)=>num(b.damage)-num(a.damage)):unsorted
 return `<section class="surface chart pad">${head('事件伤害分布','chart-bar',btn('sort',state.sort?'按伤害排序':'按循环顺序','arrow-down-wide-narrow','tiny'))}
 <div class="chartHeader sub"><span>技能明细</span><span>次数</span><span class="trackLabel">期望伤害</span><span>伤害值</span><span>占比</span></div>
 ${items.map(e=>btn('hit:'+e.i,`<span>${e.name}</span><span>×${e.count}</span><span class="track"><u style="width:${num(e.damage)/30707.69}%"></u></span><b>${e.damage}</b><span>${share(e)}</span>`,'','chartRow',`aria-pressed="${e.i===state.hit}"`)).join('')}
 <div class="spread chartFoot"><span class="sub">7 项事件 · 展开为 10 条明细</span>${action('编辑事件','square-pen','events')}</div></section>`
}
function sourceTabs(){
 return `<div class="segments" role="radiogroup" aria-label="驱动盘方案来源">${['自选','已有套装','优化结果'].map((n,i)=>btn('mode:'+i,n,'','',`role="radio" aria-checked="${state.source===i}" ${i===2&&!state.ready?'disabled title="完成优化后可查看"':''}`)).join('')}</div>`
}
function schemeLine(){
 if(state.source===2)return `<div class="line">${btn('lockall',state.locked.size===6?'一键解锁':'一键锁定','lock','tiny')}<b>方案 1 / 1</b><small>相对第一套 100%</small></div>`
 if(state.source===1)return btn('chooseSet',`${state.name||'艾莲 · 冰系六盘'} ${down()}`,'folder','tiny')
 return `<div class="line sub">评分 <b>7,158,875</b><i></i>有效副词条 <strong>37</strong></div>`
}
const tools=()=>`<div class="line">${btn('save','存为套装','save','tiny')}${btn('analysis','词条分析','chart-column','tiny tint')}</div>`
function discControls(i){
 return `<div class="actions">${ib('lock:'+i,state.locked.has(i)?'lock':'lock-open',state.locked.has(i)?'解锁此盘':'锁定给艾莲',state.locked.has(i)?'active':'')}${ib('exclude:'+i,'ban',state.excluded.has(i)?'取消排除':'下次优化排除此盘',state.excluded.has(i)?'red':'')}${state.source===0?btn('pick:'+i,'更换','','link tiny'):''}</div>`
}
function substats(i){
 return `<div class="substats">${discs[i].slice(2).map(([k,v])=>`<div><span class="${k.includes('暴击')||k.includes('攻击力')&&v.includes('%')?'hot':''}">${k}</span><b>${v}</b></div>`).join('')}</div>`
}
function discItem(i){
 const d=discs[i],empty=state.missing.has(i)
 return `<article class="disc${empty?' empty':''}"><div class="spread"><span class="slot">${i}</span>${empty?'':`<small>S +15</small><span class="grow"></span>${discControls(i)}`}</div>
 ${empty?btn('pick:'+i,'选择驱动盘','plus','wide'):`<button class="mainStat" data-do="slot:${i}">${discImg(i)}<span><small>${setName(i)}${state.locked.has(i)?' · 艾莲专属':state.excluded.has(i)?' · 已排除':''}</small><strong>${d[0]}</strong></span><b>${d[1]}</b></button>${substats(i)}`}</article>`
}
function grid(){
 return `<section class="surface pad gridCard">${head('驱动盘方案','disc-3',tools())}
 <div class="spread sourceLine">${sourceTabs()}${schemeLine()}</div>${missing()}
 <div class="discGrid">${order.map(discItem).join('')}</div></section>`
}
function missing(){
 return state.missing.size?`<p class="notice">${state.missing.size===6?'未选择驱动盘':`已选 ${6-state.missing.size} 件`} · 试排中，数值仍为六盘样例。${action('恢复六盘','','resetDiscs')}</p>`:''
}
function setField(pair=false){
 const sel=pair?state.pair:state.sets, title=pair?'额外 2 件套':'限定 4 件套'
 return `<button data-do="${pair?'two':'four'}" class="setField"><small>${title}${down()}</small><div class="line">${sel.length?sel.map(k=>`<span>${img([6,4,7,5][k])}${setList[k]}</span>`).join(''):'自动匹配'}</div></button>`
}
function startButton(){
 return btn('run',state.running?'取消优化':'开始优化',state.running?'square':'play','primary')
}
function optimizer(){
 return `<section class="surface pad optimizer"><div class="spread head"><h2>${icon('sliders-horizontal',18)}优化约束</h2><div class="line">${action('计算配置','settings-2','config')}<div class="shortCta">${startButton()}</div></div></div>
 <div class="setRow">${setField()}${setField(true)}</div>
 <div class="spread bottom"><span class="sub">${state.running?'演示搜索中…':state.ready?'已完成 · 1 套示例方案':'4 件套 Buff 手动 · 主词条限制 7 项'}</span>${startButton()}</div></section>`
}
function stage(){
 return `<section class="surface stage"><div class="stageBar spread">${sourceTabs()}${tools()}</div>
 <div class="stageImage"><div class="vinyl"></div>${img(0,'actor')}
 <div class="stacks">${order.map(i=>`<button class="stack" data-do="inspect:${i}" aria-pressed="${i===state.slot}"><span class="slot">${i}</span>${state.missing.has(i)?icon('plus',26):discImg(i)}
 <span class="stackBody"><small>${state.missing.has(i)?'空槽位':setName(i)}</small>${state.missing.has(i)?'选择驱动盘':`<strong>${discs[i][0]}</strong><b>${discs[i][1]}</b>`}</span>${state.locked.has(i)?icon('lock'):state.excluded.has(i)?icon('ban'):''}</button>`).join('')}</div></div>
 <div class="spread stageFoot">${missing()||`<div class="line">${img(4)}极地重金属 ×4<i></i>${img(5)}啄木鸟电音 ×2</div>`}${schemeLine()}</div></section>`
}
function inspector(i){
 return `<section class="surface pad inspector">${head(`${i} 号位`,'disc-3',state.missing.has(i)?'':discControls(i))}
 ${state.missing.has(i)?btn('pick:'+i,'选择驱动盘','plus','wide'):`<div class="picked">${discImg(i)}<div><strong>${setName(i)}</strong> <small>S +15 · ${state.locked.has(i)?'专属':state.excluded.has(i)?'排除':'公共'}</small>
 <div class="spread">${discs[i][0]}<b>${discs[i][1]}</b></div></div></div>${substats(i)}`}</section>`
}
function gainChart(inDialog=false){
 const k=state.metric+2
 return `<section class="surface pad gains">${head('副词条收益','chart-bar',inDialog?'':action('完整分析','arrow-up-right','analysis'))}
 <div class="segments">${['当前最后一条','新增一条'].map((n,i)=>btn('gain:'+i,n,'','',`aria-pressed="${state.metric===i}"`)).join('')}</div>
 <div class="gainRows">${gains.map(g=>`<div><span>${g[0]}</span><span class="track"><u style="width:${g[k]/gains[0][k]*100}%"></u></span><b>${g[k]?'+'+g[k].toFixed(3):0}%</b></div>`).join('')}</div></section>`
}
function compactAgent(){
 return btn('profile',`${portrait()}<span><strong>艾莲 ${down()}</strong><small>Lv.60 · 0 影 · P6 · 核心 F</small></span>`,'','person')
}
function combatLine(){
 return `<div class="conditionLine">${btn('buff',`${pair()}局内 Buff · 9`,'','bare')}${btn('events','默认循环 · 7 项','list-ordered','bare')}${btn('enemy','Boss · 953','crosshair','bare')}</div>`
}
function tabs(items,cls=''){
 return `<div class="tabs ${cls}">${items.map(([key,txt,ic])=>btn('tab:'+key,txt,ic,'',`aria-pressed="${state.section===key}"`)).join('')}</div>`
}
function phoneTop(){
 return `<section class="surface phoneTop"><div class="spread">${compactAgent()}${total(false)}</div>${combatLine()}</section>`
}
function section(id){
 return ({profile:()=>profile()+combat(),discs:grid,stage:()=>stage()+inspector(state.slot)+gainChart(),opt:()=>optimizer()+grid(),stats:()=>panel()+traceMini(),damage:()=>chart()+white(),white:()=>white(),fight:()=>combat()+eventSummary()})[id]()
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function selectField(label,options,at=0){
 return `<label>${label}<select>${options.map((v,i)=>`<option ${i===at?'selected':''}>${v}</option>`).join('')}</select></label>`
}
function numberField(label,v){return `<label>${label}<input type="number" value="${v}"></label>`}
const checks=values=>`<div class="checks">${values.map((s,i)=>`<label><input type="checkbox" checked>${s}</label>`).join('')}</div>`
function srcText(data){
 return data.split('\n').map(t=>/^(基础|角色|配置|音擎|套装|队友|场地|驱动盘)$/.test(t)?`<div class="srcType">${t}</div>`:`<div class="${/^合计|有效上限/.test(t)?'hot':''}">${t}</div>`).join('')
}
function content(act,arg){
 const e=traces[state.hit]
 const i=Number(arg), both=act==='two'
 const sel=both?state.pair:state.sets
 const modal={
 profile:()=>['角色与技能',`<div class="line">${portrait()}<strong>艾莲</strong> 冰 · 强攻 ${action('选择角色','chevron-down','agents')}</div><div class="form">${numberField('等级',60)}${selectField('影画',Array.from({length:7},(_,k)=>k+' 影'))}${selectField('潜能影像',['P0 · 关闭','P1','P2','P3','P4','P5','P6'],6)}${selectField('核心技',['未激活','A','B','C','D','E','F'],6)}</div>
 <div class="spread"><strong>技能等级</strong><div class="line">${btn('lv:12','全 Lv12')}${btn('lv:16','全满级')}</div></div><div class="form skillForm">${skills.map((n,j)=>selectField(n,Array.from({length:16},(_,k)=>'Lv.'+(k+1)),(Number(state.skillValues?.[j].slice(3))||state.lv||12)-1)).join('')}</div>${gear()}`,'应用预览'],
 agents:()=>['选择角色',`<input type="search" placeholder="查找角色" aria-label="查找角色" data-filter="agent"><div class="choices">${roster.map((n,j)=>btn(j?'fixed':'close',portrait(j)+n,'',j?'':'tint',`data-item="agent"`)).join('')}</div>`],
 engine:()=>['音擎',`<div class="line">${img(3,'record')}<b>深海访客</b>强攻 · S 级</div><div class="form">${selectField('选择音擎',['深海访客','无音擎'])}${numberField('等级',60)}${selectField('精修',['1 精','2 精','3 精','4 精','5 精'])}</div>`,'应用预览'],
 enemy:()=>['Boss / 敌方效果',`<div class="form">${selectField('防御预设',['953（正常 Boss）','自定义'])}${numberField('防御值',953)}${numberField('初始失衡倍率 %',150)}${numberField('冰抗性 %',0)}</div><div class="line">${[0,20,-20].map(v=>btn('res:'+v,v+'%')).join('')}</div>`,'应用预览'],
 buff:()=>['选择 Buff',`<div class="line">${pair()}琉音 · 千夏 <small>含套装共 9 项生效</small></div><input type="search" aria-label="搜索来源、名称、效果" placeholder="搜索来源、名称、效果" data-filter="buff">
 <div class="choices">${['自身','自身音擎','队友','队友音擎','队友驱动盘','场地','Boss','自定义'].map((v,j)=>btn('buffTab:'+j,v+' Buff','','tiny '+(j===(state.buffTab??2)?'tint':''))).join('')}</div>
 ${buffs.map(([a,b],j)=>[0,2,2,1,4][j]===(state.buffTab??2)?`<div data-item="buff"><strong>${a}</strong>${checks(b.split('、'))}</div>`:'').join('')||'<p>当前样例未选择该类 Buff</p>'}`,'应用选择'],
 events:()=>['计算设置 · 目标事件',`${selectField('计算模式',['默认循环 · 0 影带琉音轴','自定义循环'])}<div class="eventList">${counts.map(([s,n],j)=>`<label><span>${j+1}</span>${s}<input type="number" min="1" value="${n}"></label>`).join('')}</div>${selectField('暴击模式',['期望','暴击','非暴击'])}${checks(['已失衡'])}`,'应用预览'],
 config:()=>['计算配置',`${selectField('算法',['精确搜索（超界剪枝）','启发式潜力','旧版精确'])}${selectField('4 件套 Buff',['手动配置触发参数','自动'])}<h3>主词条限制</h3>${['暴击率、暴击伤害、攻击力%','冰属性伤害、穿透率、攻击力%','攻击力%'].map((s,j)=>`<div>${j+4} 号位${checks(s.split('、'))}</div>`).join('')}<h3>面板最低值 · 局外</h3><div class="form">${['攻击力','暴击率 %','暴击伤害 %','穿透率 %'].map(s=>numberField(s,'')).join('')}</div>`,'应用预览'],
 sets:()=>[both?'额外 2 件套':'限定 4 件套',`<p>${both?'不选择时自动匹配任意 2 件套。':'至少选择一套 4 件套。'}</p><div class="choices">${setList.map((v,j)=>`<label class="setOpt">${img([6,4,7,5][j])}${v}<input type="checkbox" name="set" value="${j}" ${sel.includes(j)?'checked':''}></label>`).join('')}</div>${both?btn('clear','清空'):''}`,'应用限制'],
 save:()=>['存为套装',`<label>套装名称<input name="loadout" value="${state.name||'艾莲 · 冰系六盘'}"></label><p>${state.missing.size?'缺失 '+[...state.missing].join('、')+' 号位':'六槽完整'} · 仅在本画板内预览。</p>`,'保存套装'],
 chooseSet:()=>['已有套装',btn('close',(state.name||'艾莲 · 冰系六盘')+' · 6 件','folder','wide tint')],
 pick:()=>[i+' 号位 · 选择驱动盘',`<div class="form">${selectField('套装',['所有套装',setName(i)])}${selectField('主词条',['所有主词条',discs[i][0]])}${selectField('排序',['有效词条优先','按套装'])}<label>搜索<input data-filter="disc" placeholder="套装、属性、序号"></label></div><div data-item="disc">${btn('equip:'+i,discImg(i)+setName(i)+' · '+discs[i][0]+' '+discs[i][1],'','wide tint')}${substats(i)}</div>${btn('remove:'+i,'卸下此槽位','minus','plain')}`],
 slot:()=>['驱动盘详情',inspector(i)+btn('analysis','词条分析','chart-bar','wide')],
 stats:()=>['局外 / 局内',panel()],
 white:()=>['事件推导',white(true)],
 source:()=>[e.layers[i][0]+'来源',`<strong>${e.name} ×${e.count}</strong><div class="src">${srcText(sources[state.hit][e.layers[i][0]])}</div>`],
 detail:()=>['伤害详情',selectEvent()+`<strong>${e.title}</strong>`+e.layers.map(([k,v,d,src],j)=>`<div class="step"><div class="spread"><b>${k}</b><b>${v}</b></div><div class="formula">${d}${src?btn('source:'+j,src,'layers','tiny'):''}</div></div>`).join('')],
 analysis:()=>['驱动盘词条分析',gainChart(true)+`<table><thead><tr><th>候选词条</th><th>条数</th><th>最后一条</th><th>新增一条</th></tr></thead><tbody>${gains.map(g=>`<tr><td>${g[0]}</td><td>${g[1]}</td>${[2,3].map(k=>`<td>${g[k]?'+'+g[k].toFixed(3):0}%<small>${g[k+2]?'+'+g[k+2]:0}</small></td>`).join('')}</tr>`).join('')}</tbody></table><details><summary>已有副词条替换参考 ${down()}</summary>${rows([['暴击率 → 暴击伤害','+1.251%'],['穿透值 → 暴击伤害','+0.727%'],['攻击力% → 暴击伤害','+0.038%']])}</details><details><summary>主词条差异计算 ${down()}</summary>${rows([['4 号位 · 攻击力%','−2.026%'],['5 号位 · 穿透率','+1.281%'],['5 号位 · 攻击力%','−1.587%']])}</details>${btn('analysisMore','当前副词条 / 收益曲线','chart-line','wide')}`],
 analysisMore:()=>['当前副词条 / 收益曲线',rows(gains.map(g=>[g[0],g[1]+' 条']))+'<div class="notice">正式版保留逐条收益曲线和精确数值表。原型只取当前配装的两列边际读数。</div>'],
 outside:()=>[arg,'<p>这是独立页面入口。画板只演示计算工作台，保留原有导航及功能开关。</p>']
 }
 return modal[both||act==='four'?'sets':act==='skills'?'profile':act]()
}
const stack=[]
let flash,task
function toast(message){
 const msg=$('#toast')
 msg.textContent=message
 msg.hidden=false
 clearTimeout(flash)
 flash=setTimeout(()=>msg.hidden=true,2400)
}
function paintModal(){
 const dialog=$('dialog')
 if(!stack.length){if(dialog.open)dialog.close();return}
 const [title,body,apply]=content(...stack.at(-1).split(':'))
 const y=dialog.querySelector('.inside')?.scrollTop||0
 dialog.innerHTML=`<div class="spread dialogTitle"><h2>${stack.length>1?ib('close','arrow-left','返回'):''}${title}</h2>${ib('exit','x','关闭')}</div><div class="inside">${body}</div><div class="dialogFoot"><small>布局预览 · 不保存，不重算</small>${btn('close',apply?'取消':'返回')}${apply?btn('apply',apply,'','primary'):''}</div>`
 if(!dialog.open)dialog.showModal()
 dialog.querySelector('.inside').scrollTop=y
}
function openModal(key){stack.push(key);paintModal();$('.inside').scrollTop=0}
function back(){stack.pop();paintModal()}
function draw(){
 const shell=$('ryugi-ios-shell')
 const theme=state.theme==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'):state.theme
 document.documentElement.dataset.appearance=theme
 if(shell)shell.setAttribute('appearance',theme)
 const area=$('#app'),top=area.scrollTop,navX=area.querySelector('nav')?.scrollLeft||0,tabX=area.querySelector('.tabs')?.scrollLeft||0
 const focus=document.activeElement?.dataset.do
 area.innerHTML=nav()+layout()+`<footer>浙ICP备2026054969号-1</footer>`
 area.scrollTop=top
 area.querySelector('nav').scrollLeft=navX
 if(area.querySelector('.tabs'))area.querySelector('.tabs').scrollLeft=tabX
 if(focus)area.querySelector(`[data-do="${CSS.escape(focus)}"]`)?.focus({preventScroll:true})
}
function toggle(s,i){s.has(i)?s.delete(i):s.add(i)}
function ready(){
 state.running=false;state.ready=true;state.source=2;state.missing.clear()
 if(narrow())state.section=design==='b'?'stage':'discs'
 if(design==='c')state.section='discs'
 draw();toast('演示结果 · 仅展示同一套六盘样例')
}
function handle(key){
 const [act,arg]=key.split(':'),i=Number(arg),dialog=$('dialog')
 switch(act){
 case 'home':state.section=design==='a'?'discs':design==='b'?'stage':'damage';$('#app').scrollTop=0;break
 case 'theme':state.theme={light:'dark',dark:'system',system:'light'}[state.theme];break
 case 'tab':state.section=arg;state.detail=false;$('#app').scrollTop=0;break
 case 'mode':state.source=i;state.missing.clear();break
 case 'lv':
   if(dialog.open){dialog.querySelectorAll('.skillForm select').forEach(s=>s.value='Lv.'+i);return}
   state.lv=i;state.skillValues=null;toast('技能等级预览 · 数值沿用 Lv.12 快照');break
 case 'res':dialog.querySelectorAll('input')[2].value=i;return
 case 'buffToggle':state.showBuff=!state.showBuff;break
 case 'buffTab':state.buffTab=i;break
 case 'gain':state.metric=i;break
 case 'focusStats':state.brief=!state.brief;break
 case 'sort':state.sort=!state.sort;break
 case 'hit':state.hit=i;state.all=state.fold=false;if(narrow())openModal('white');break
 case 'expand':state.all=!state.all;state.fold=!state.all;break
 case 'inspect':state.slot=i;state.section='stage';if(narrow())openModal('slot:'+i);break
 case 'lockall':state.locked=new Set(state.locked.size===6?[]:order);state.excluded.clear();break
 case 'lock':case 'exclude':
   if(act==='lock'){toggle(state.locked,i);state.excluded.delete(i)}
   else{toggle(state.excluded,i);state.locked.delete(i)}
   toast('已切换限制预览 · 不改动库存');break
 case 'remove':case 'equip':
   if(act==='remove')state.missing.add(i);else state.missing.delete(i)
   stack.length=0;break
 case 'resetDiscs':state.missing.clear();break
 case 'run':
   if(state.running){clearTimeout(task);state.running=false}
   else{state.running=true;task=setTimeout(ready,2400)}
   break
 case 'apply':{
   const id=stack.at(-1)
   if(id==='profile'||id.startsWith('skills:')){
    const vals=[...dialog.querySelectorAll('.skillForm select')].map(s=>s.value)
    if(new Set(vals).size===1)state.lv=Number(vals[0].slice(3))
    state.skillValues=vals
   }else if(['four','two'].includes(id)){
    state[id==='four'?'sets':'pair']=[...dialog.querySelectorAll(':checked')].map(el=>+el.value)
    state.ready=false
    if(state.source===2)state.source=0
   }else if(id==='save'){
    const s=dialog.querySelector('input').value.trim()
    if(!s){dialog.querySelector('input').focus();return}
    state.name=esc(s);state.saved=true
   }
   stack.pop();toast('仅演示界面流程 · 计算快照保持不变');break
 }
 case 'clear':dialog.querySelectorAll('input').forEach(c=>c.checked=false);return
 case 'fixed':dialog.querySelector('small:last-of-type').textContent='本轮使用艾莲样例';return
 case 'close':back();return
 case 'exit':stack.length=0;paintModal();return
 default:openModal(key);return
 }
 draw();paintModal()
}
function init(){
 const shell=$('ryugi-ios-shell')
 if(!phone&&shell){shell.replaceWith(...shell.childNodes)}
 const area=$('#app')
 area.insertAdjacentHTML('afterend','<div id="toast" role="status" hidden></div><dialog aria-label="设置与详情"></dialog>')
 $('dialog').addEventListener('cancel',ev=>{ev.preventDefault();back()})
 document.addEventListener('click',ev=>{
  const el=ev.target.closest('[data-do]')
  if(el&&!el.disabled)handle(el.dataset.do)
 })
 document.addEventListener('change',ev=>{
  if(ev.target.dataset.select==='event'){state.hit=Number(ev.target.value);state.all=state.fold=false;draw();paintModal()}
  if(ev.target.name==='set'&&stack.at(-1)==='four')$('dialog [data-do="apply"]').disabled=!$('dialog input:checked')
 })
 document.addEventListener('input',ev=>{
  if(ev.target.dataset.filter)document.querySelectorAll('dialog [data-item]').forEach(el=>el.hidden=!el.textContent.includes(ev.target.value))
 })
 document.addEventListener('keydown',ev=>{
  const r=ev.target.closest('[role="radiogroup"]')
  if(!r||!['ArrowLeft','ArrowRight'].includes(ev.key))return
  ev.preventDefault();const n=state.ready?3:2
  handle('mode:'+((state.source+(ev.key==='ArrowLeft'?-1:1)+n)%n))
  $('[aria-checked="true"]')?.focus()
 })
 let mobile=narrow()
 window.addEventListener('resize',()=>{if(mobile!==narrow()){mobile=narrow();draw()}})
 draw()
}

