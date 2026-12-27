import {trace,coverage} from './engine.mjs'
import {examples} from './examples.mjs'
import {outputs,parse,maxBytes} from './io.mjs'

const el=id=>document.getElementById(id)
const put=(id,value)=>{el(id).textContent=value}
const fmt=(n,k=2)=>n==null?'—':n!==0&&Math.abs(n)<10**(-k)?n.toExponential(2):n.toFixed(k)
const txt=(en,cn)=>zh?cn:en
let zh=false,spec=examples.roof,original=spec,selected=5,result,model
let dirty=false
let sent=false,pending=null
let version=0,current=0,probe,scale,importId=0
const presets={
  roof:['Rooftop shadow','屋顶阴影'],edge:['One shaded third','三分之一遮阴'],
  uniform:['Uniform sun','均匀日照'],warm:['Hot string','高温组串'],
  dark:['Two dark sections','两段全暗'],blocked:['Window too high','电压范围过高'],file:['Imported file','已导入文件']
}
for(const node of document.querySelectorAll('[data-zh]'))node.dataset.en=node.textContent
function language(){
  document.documentElement.lang=zh?'zh-CN':'en'
  document.title=txt('ShadeCrest · Solar string lab','ShadeCrest · 光伏组串实验室')
  put('lang',txt('简体中文','English'))
  for(const n of document.querySelectorAll('[data-zh]'))n.textContent=zh?n.dataset.zh:n.dataset.en
  const old=el('preset').value
  el('preset').replaceChildren(...Object.entries(presets).filter(([k])=>k!=='file'||old==='file')
    .map(([k,v])=>new Option(txt(...v),k)))
  el('preset').value=old||'roof'
  el('preset').ariaLabel=txt('Scenario','场景')
  el('plot').ariaLabel=txt('Power in watts against voltage. See the table for operating points.','功率电压曲线，工作点请见下表。')
  if(ready())render()
}
el('lang').onclick=()=>{zh=!zh;language()}
const worker=new Worker('./worker.mjs',{type:'module'})
const ready=()=>result&&current===version
function lock(busy){
  for(const n of document.querySelectorAll('.downloads button:not(#load), .twins button, #array button, #cursor, #target'))n.disabled=busy
  el('stats').setAttribute('aria-busy',String(busy))
}
function sendLatest(){
  if(sent||!pending)return
  worker.postMessage(pending)
  pending=null
  sent=true
}
function compute(next,index=selected){
  importId++
  spec=next
  selected=Math.min(index,spec.irradiance.length-1)
  for(const [key,v] of Object.entries({list:spec.irradiance.join(', '),low:spec.window[0],high:spec.window[1],temp:spec.temperature,drop:spec.drop}))el(key).value=v
  dirty=false
  put('problem','')
  put('fileNote','')
  put('notice',txt('Solving…','正在求解…'))
  lock(true)
  pending={spec,id:++version}
  sendLatest()
}
worker.onmessage=({data:{id,result:r,error}})=>{
  sent=false
  sendLatest()
  if(id!==version)return
  if(error){put('notice',error);return}
  result=r
  current=id
  model=trace(spec)
  probe=r.within??r.best??model.point(0)
  put('notice','')
  lock(false)
  render()
}
worker.onerror=()=>put('notice','Worker failed. Serve the site over HTTP. / 请通过 HTTP 打开。')
el('preset').onchange=()=>{
  const name=el('preset').value
  if(name==='file')return
  el('preset').querySelector('[value=file]')?.remove()
  original=examples[name]
  compute(original,name==='roof'?5:0)
}
el('reset').onclick=()=>compute(original,el('preset').value==='roof'?5:0)
function formSpec(full){
  const value=k=>el(k).value.trim()
  const g=value('list').replaceAll('，',',').split(',').map(v=>v.trim())
  if(!g.every(v=>/^\d{1,4}$/.test(v)))throw Error(txt('Use comma-separated integers.','请用逗号分隔整数。'))
  const decimal=k=>{
    const v=value(k)
    if(!/^-?(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(v))throw Error(txt('Use numbers with up to three decimals.','请使用最多三位小数。'))
    return Number(v)
  }
  return parse(JSON.stringify({irradiance:g.map(Number),temperature:decimal('temp'),drop:decimal('drop'),
    window:full?[0,700]:[decimal('low'),decimal('high')]}))
}
function apply(full=false){
  try{compute(formSpec(full))}
  catch(e){put('problem',e.message)}
}
el('editor').oninput=()=>{
  dirty=true
  put('problem',txt('Pending edits. Results and downloads use the last applied inputs.','正在编辑，结果及下载仍使用上次应用的参数。'))
}
el('editor').onsubmit=e=>{e.preventDefault();apply()}
el('full').onclick=()=>apply(true)
function modify(index,value){
  if(dirty){
    put('problem',txt('Apply inputs or reset before editing sections.','请先应用输入或还原，然后再修改分段。'))
    el('light').value=spec.irradiance[selected]
    return
  }
  const g=spec.irradiance.slice()
  g[index]=value
  compute({...spec,irradiance:g},index)
}
el('light').oninput=e=>modify(selected,Number(e.target.value))
function showArray(){
  const g=spec.irradiance,focused=el('array').contains(document.activeElement)
  el('array').replaceChildren(...g.map((v,i)=>{
    const button=document.createElement('button')
    const active=result.voltages?.[i]===-spec.drop
    if(active)button.className='bypass'
    button.style.setProperty('--cell',`hsl(${207-v/40} 48% ${16+v/85}%)`)
    button.innerHTML=`<small>${i+1}</small>${v}`
    button.setAttribute('aria-pressed',String(i===selected))
    const info=txt('Section ','分段 ')+(i+1)+' · '+v+' W/m²'+
      (result.voltages?' · '+fmt(result.voltages[i],3)+' V':'')+
      (active?txt(' · bypassed',' · 旁路'):'')
    button.ariaLabel=button.title=info
    button.onclick=()=>{if(ready()){selected=i;showArray()}}
    return button
  }))
  if(focused)el('array').children[selected].focus({preventScroll:true})
  put('which','#'+(selected+1)+' · '+g[selected]+' W/m²')
  el('light').value=g[selected]
  el('light').ariaLabel=txt('Irradiance of section ','分段辐照度 ')+(selected+1)
}
function showStats(){
  const {best,within,first,peaks,windowLoss,localLoss,voc,isc}=result
  const data=[
    [txt('Global maximum','全局最大值'),best],
    [txt('Best in window','范围内最优'),within],
    [txt('First stop','首个停点'),first]]
  el('stats').innerHTML=data.map(([label,p])=>`<div>${label}<b>${p?fmt(p.p)+' W':'—'}</b><small>${p?fmt(p.v)+' V · '+fmt(p.i,3)+' A · '+p.bypassed+txt(' bypassed',' 段旁路'):txt('No operating point','无工作点')}</small></div>`).join('')
  put('count',peaks.length+txt(peaks.length===1?' peak':' peaks',' 个峰'))
  put('electrical',txt('Open circuit ','开路电压 ')+fmt(voc)+' V · '+txt('Short circuit ','短路电流 ')+fmt(isc,3)+' A')
  const [a,b]=spec.window
  const boundary=within&&[a,b].some(v=>Math.abs(v-within.v)<1e-6)
  put('insight',!best?txt('All sections are dark. No positive power.','所有分段均无光照，无法输出正功率。'):
    !within?txt('The window is above open-circuit voltage. Try Full range.','电压范围高于开路电压，请试用全电压范围。'):
    txt(`${a}–${b} V · ${boundary?'Best at the window edge. ':''}The window costs ${fmt(windowLoss)} W. Stopping early leaves another ${fmt(localLoss)} W unused.`,
        `${a}–${b} V · ${boundary?'最优点在电压边界。':''}范围限制损失 ${fmt(windowLoss)} W，提前停止又损失 ${fmt(localLoss)} W。`))
}

function graph(){
  if(!ready())return
  const svg=el('plot'),w=svg.clientWidth,h=svg.clientHeight
  if(w<100||h<100)return
  const left=w<420?39:47,right=w-13,base=h-31,top=25
  const {voc,curve,within,peaks,best}=result
  const maxP=best?.p||1,maxV=voc||1
  const x=v=>left+(right-left)*v/maxV,y=p=>base-(base-top)*p/maxP
  scale={left,right}
  const [a,b]=spec.window.map(v=>x(Math.min(v,maxV)))
  const exp=maxP<1?Math.floor(Math.log10(maxP)):0
  const path=curve.map(p=>x(p.v).toFixed(3)+','+y(p.p).toFixed(3)).join(' ')
  let body=`<rect x="${a}" y="12" width="${b-a}" height="${base-12}" fill="#e1f2ec"/>`
  const steps=w<420?4:6
  for(let i=0;i<=4;i++){
    const p=maxP*i/4,t=y(p)
    body+=`<path d="M${left} ${t}H${right}" stroke="#c9d9d7" stroke-dasharray="3 4"/><text x="${left-6}" y="${t+4}" text-anchor="end">${(p/10**exp).toFixed(maxP<10?2:0)}</text>`
  }
  for(let i=0;i<=steps;i++){
    const v=maxV*i/steps
    body+=`<text x="${x(v)}" y="${base+20}" text-anchor="${i===steps?'end':'middle'}">${fmt(v,maxV<10?1:0)} V</text>`
  }
  body+='<text x="4" y="12">'+(exp?'× 10^('+exp+') ':'')+'W</text>'
  for(const v of [a,b])body+=`<path d="M${v} 12V${base}" stroke="#85ada6"/>`
  body+=`<path d="M${left} ${base}H${right}" stroke="#516574"/><polyline points="${path}" fill="none" stroke="#006859" stroke-width="3" stroke-linejoin="round"/>`
  const pct=+el('target').value
  if(best){
    const ty=y(maxP*pct/100)
    body+=`<path d="M${left} ${ty}H${right}" stroke="#936018" stroke-dasharray="6 4"/>`
    for(const {low:l,high:r} of coverage(model,pct).ranges)body+=`<path d="M${x(l)} ${ty}H${x(r)}" stroke="#be6d08" stroke-width="4" stroke-linecap="round"/>`
  }
  peaks.forEach((p,j)=>{
    body+=`<circle cx="${x(p.v)}" cy="${y(p.p)}" r="5" fill="white" stroke="#006859" stroke-width="2"/>`
    if(peaks.length<=4&&peaks.every(q=>p===q||Math.abs(x(q.v)-x(p.v))>25||Math.abs(y(q.p)-y(p.p))>24))
      body+=`<text x="${x(p.v)}" y="${y(p.p)-11}" text-anchor="middle" font-weight="bold">P${j+1}</text>`
  })
  if(within)body+=`<path transform="translate(${x(within.v)} ${y(within.p)})" d="M0 -8L8 0L0 8L-8 0Z" fill="#ffb849" stroke="#162f40" stroke-width="2"/>`
  svg.innerHTML=`<g font-size="12" fill="#324e5d">${body}</g><g id="marker"></g>`
  moveProbe(probe)
}
function moveProbe(p){
  if(!ready()||!scale)return
  probe=p
  const {left,right}=scale,ratio=p.v/(result.voc||1)
  const x=left+(right-left)*ratio,y=el('plot').clientHeight-31-(el('plot').clientHeight-56)*p.p/(result.best?.p||1)
  el('marker').innerHTML=`<path d="M${x} 12V${el('plot').clientHeight-31}" stroke="#162f40" stroke-dasharray="3 3"/><circle cx="${x}" cy="${y}" r="10" fill="none" stroke="#162f40"/>`
  el('cursor').value=Math.round(10000*ratio)
  const label=fmt(p.v,3)+' V · '+fmt(p.i,3)+' A · '+fmt(p.p)+' W · '+p.bypassed+txt(' bypassed',' 段旁路')
  put('probe',label)
  el('cursor').setAttribute('aria-valuetext',label)
}
el('cursor').oninput=e=>moveProbe(model.voltage(result.voc*e.target.value/10000))
el('plot').onclick=e=>{
  if(!ready())return
  const {left,right}=scale
  moveProbe(model.voltage(result.voc*(e.clientX-el('plot').getBoundingClientRect().left-left)/(right-left)))
}
new ResizeObserver(graph).observe(el('plot'))
function showBands(){
  const percent=+el('target').value
  put('pct',percent+'% · '+fmt((result.best?.p??0)*percent/100)+' W')
  el('bands').innerHTML=coverage(model,percent).ranges.map(({low:l,high:r,inside})=>{
    const desc=inside?txt('In window ','范围内 ')+fmt(inside[0],3)+'–'+fmt(inside[1],3)+' V':txt('Outside window','范围外')
    return `<div>${fmt(l,3)}–${fmt(r,3)} V<b>${desc}</b></div>`
  }).join('')||txt('No positive output','无正功率')
}
el('target').oninput=()=>{showBands();graph()}

function table(headers,rows){
  return '<table><thead><tr>'+headers.map(v=>'<th scope="col">'+v+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
function tables(){
  const {peaks,first,within,reference,recovery}=result
  const items=peaks.map((p,i)=>['P'+(i+1),p])
  if(within)items.push([txt('Window','范围内'),within],[txt('First','首停'),first])
  el('points').innerHTML=table([txt('Point','工作点'),'V','A','W',txt('Bypass','旁路')],
    items.map(([name,p])=>['<button>'+name+'</button>',fmt(p.v,3),fmt(p.i,3),fmt(p.p),p.bypassed]))
  el('points').querySelectorAll('button').forEach((button,i)=>button.onclick=()=>{
    moveProbe(items[i][1])
    el('cursor').focus()
  })
  const potential=recovery.filter(r=>r.from<r.to).sort((a,b)=>b.delta-a.delta)
  put('restoreHelp',txt('Raise one section to ','将一段辐照度调到 ')+recovery[0].to+
    txt(' W/m² and solve again in the same window. Gains do not add.',' W/m²，在同一电压范围内重新求解。各项增益不能相加。'))
  el('repairs').innerHTML=potential.length?table(['#','W/m²',txt('New W','新功率 W'),'Δ W',txt('Action','操作')],
    potential.map(p=>[p.section,p.from,fmt(p.power),fmt(p.delta),'<button>'+txt('Restore','恢复')+'</button>'])):
    txt('All sections have equal light.','各段光照相同。')
  el('repairs').querySelectorAll('button').forEach((button,i)=>{
    const r=potential[i]
    button.ariaLabel=txt('Restore section ','恢复分段 ')+r.section
    button.onclick=()=>{modify(r.section-1,r.to);el('light').focus()}
  })
  put('reference',txt('All sections at the brightest level in this window · ','范围内全部恢复到最亮水平 · ')+fmt(reference)+' W')
}
function sensitivity(){
  const [a,b]=spec.window
  put('limitHelp',txt('Keep the upper limit at ','最高电压固定在 ')+b+
    txt(' V. The optimum holds at a fixed voltage or follows the lower limit.',' V。最佳工作电压会保持固定，或随最低电压移动。'))
  const rows=result.limits
  const middle=rows.map(r=>Math.round((r.low+r.high)*500)/1000)
  el('limits').innerHTML=rows.length?table([txt('Lower limit (V)','最低电压 (V)'),txt('Best voltage','最佳电压')],
    rows.map((r,i)=>{
      const v=middle[i],label=fmt(r.low,3)+'–'+fmt(r.high,3)
      return [v<b&&v>=r.low&&v<=r.high?'<button>'+label+'</button>':label,
        r.fixed?fmt(r.fixed.v,3)+' V':txt('Follows limit','跟随下限')]
    })):txt('No positive output','无正功率')
  el('limits').querySelectorAll('tbody tr').forEach((tr,i)=>{
    const r=rows[i]
    if(a>=r.low&&a<=r.high)tr.className='here'
    const button=tr.querySelector('button')
    if(button)button.onclick=()=>{
      if(dirty){el('apply').focus();return}
      compute({...spec,window:[middle[i],b]})
      el('low').focus()
    }
  })
}
function render(){
  showStats();showArray();graph();showBands();tables();sensitivity()
  el('cursor').disabled=el('target').disabled=!result.best
}
el('load').onclick=()=>el('file').click()
el('file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  e.target.value=''
  const id=++importId
  try{
    if(f.size>maxBytes)throw Error('8 KiB file limit / 文件最大 8 KiB')
    const buf=await f.arrayBuffer()
    if(id!==importId)return
    const s=parse(new TextDecoder('utf8',{fatal:true}).decode(buf))
    original=s
    if(!el('preset').querySelector('[value=file]'))el('preset').add(new Option(txt(...presets.file),'file'))
    el('preset').value='file'
    compute(s,0)
    el('fileNote').dataset.error='false'
    put('fileNote',txt('Imported locally.','已在浏览器内导入。'))
  }catch(err){
    if(id===importId){
      el('fileNote').dataset.error='true'
      put('fileNote',err.message)
    }
  }
}
for(const key of ['string','analysis','peaks','curve','recovery','bandFile']){
  el(key).onclick=()=>{
    if(!ready())return
    const name=el(key).textContent
    const blob=new Blob([outputs(spec,result,+el("target").value)[name]],{type:name.endsWith('.csv')?'text/csv':'application/json'})
    const a=document.createElement('a')
    a.download=name;a.href=URL.createObjectURL(blob);a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
}
language()
compute(original)
