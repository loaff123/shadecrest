// Electrical constants in A, V, ohms, K and eV. One section is one third
// of the Canadian Solar CS5P-220M example in the pvlib documentation.
const ref=298.15,eg=1.121,k=8.617333262145e-5,rs=1.065/3
function need(ok,msg){if(!ok)throw Error(msg)}
function scalar(v,lo,hi){
  return typeof v==='number'&&v>=lo&&v<=hi&&Math.round(v*1000)/1000===v
}
export function validate(s){
  need(s&&typeof s==='object'&&Object.keys(s).length===4&&
    ['irradiance','temperature','drop','window'].every(n=>Object.hasOwn(s,n)),'Expected irradiance, temperature, drop, window / 输入字段有误')
  const {irradiance:g,temperature:t,drop,window:w}=s
  need(Array.isArray(g)&&g.length>0&&g.length<=24,'1–24 sections / 分段数须为 1–24')
  for(const value of g)need(Number.isInteger(value)&&value>=0&&value<=1200,'Integer irradiance 0–1200 / 辐照度须为 0–1200 的整数')
  need(scalar(t,-10,75),'Cell temperature −10…75 °C / 电池温度越界')
  need(scalar(drop,.2,1),'Bypass drop 0.2–1 V / 旁路压降越界')
  need(Array.isArray(w)&&w.length===2&&scalar(w[0],0,700)&&scalar(w[1],0,700)&&w[0]<w[1],
    'Require 0 ≤ lower < upper ≤ 700 V / 电压范围无效')
}
// For a monotone increasing residual with a sign change, retain the two
// adjacent floating-point bounds. Never stop at an absolute current epsilon.
function root(lo,hi,f){
  for(let j=0;j<64;j++){
    const mid=lo+(hi-lo)/2
    if(mid===lo||mid===hi)break
    const v=f(mid)
    if(!v)return mid
    if(v<0)lo=mid
    else hi=mid
  }
  return lo+(hi-lo)/2
}
export function section(g,temp,drop){
  const T=temp+273.15
  const ratio=T/ref
  const a=2.6373*ratio/3
  const gap=eg*(1-0.0002677*(T-ref))
  const io=8.196e-10*ratio**3*Math.exp((eg/ref-gap/T)/k)
  const il=g/1000*(5.114+.004539*(T-ref))
  const q=(3/381.68)*(g/1000)
  const loss=x=>io*Math.expm1(x/a)+q*x
  const at=(i,v)=>i-il+loss(v+rs*i)
  const cut=root(0,g?8:io,i=>at(i,-drop))
  function evaluate(i,fromLeft=false){
    if(i>cut||i===cut&&!fromLeft)return {v:-drop,slope:0}
    // x is the junction voltage. At G=0 the shunt conductance is zero.
    let x
    if(i===cut)x=-drop+rs*i
    else if(!g)x=a*Math.log1p(-i/io)
    else{
      const d=il-i
      if(d===0)x=0
      else if(d>0){
        let lo=0,hi=Math.min(d/q,a*Math.log1p(d/io))
        // Newton steps from above stay on the upper side by convexity.
        x=hi
        for(let j=0;j<16;j++){
          const e=Math.exp(x/a),f=io*Math.expm1(x/a)+q*x-d
          const next=x-f/(q+io*e/a)
          if(Math.abs(next-x)<1e-13){x=next;break}
          if(f>0)hi=x
          else lo=x
          if(j===15||next<lo||next>hi){x=root(lo,hi,u=>loss(u)-d);break}
          x=next
        }
      }else x=root(-drop,0,u=>loss(u)-d)
    }
    return {v:x-rs*i,slope:-rs-1/(q+io/a*Math.exp(x/a))}
  }
  return {g,cut,evaluate,at}
}
export function trace(spec){
  validate(spec)
  const {irradiance:g,temperature,drop,window:[minV,maxV]}=spec
  const count=new Map()
  for(const v of g)count.set(v,(count.get(v)||0)+1)
  const groups=[...count].sort(([a],[b])=>a-b).map(([value,n])=>({...section(value,temperature,drop),n}))
  let calls=0
  function at(i,fromLeft=false){
    calls++
    let v=0,d=0,bypassed=0
    for(const h of groups){
      const pt=h.evaluate(i,fromLeft)
      v+=h.n*pt.v
      d+=h.n*pt.slope
      if(i>=h.cut)bypassed+=h.n
    }
    v=Math.max(v,0)
    return {i,v,p:i*v,bypassed,gradient:v+i*d,rawSlope:d}
  }
  const voc=at(0).v
  const cuts=groups.map(h=>h.cut).sort((a,b)=>a-b)
  // Bracket the short circuit between consecutive switches. The first
  // interval may be tiny for strings containing dark sections.
  const edges=[0]
  let isc=0
  function rawV(i){
    calls++
    let value=0
    for(const h of groups)value+=h.n*h.evaluate(i).v
    return value
  }
  if(voc>0)for(const c of cuts){
    if(rawV(c)<=0){isc=root(edges.at(-1),c,i=>-rawV(i));break}
    if(c>edges.at(-1))edges.push(c)
  }
  if(isc>0)edges.push(isc)
  const point=i=>{
    const {v,p,bypassed}=at(i)
    if(i===isc)return {i,v:0,p:0,bypassed}
    return {i,v,p,bypassed}
  }
  const bounds=edges.map(point)
  const peaks=[]
  const segments=[]
  for(let j=1;j<edges.length;j++){
    const l=edges[j-1],r=edges[j]
    const start=at(l).gradient,end=at(r,true).gradient
    let peak=null
    if(start>0&&end<0){
      const i=root(l,r,i=>-at(i).gradient)
      peak=point(i);peaks.push(peak)
    }
    segments.push({from:l,to:r,start,end,peak})
  }
  function voltage(v){
    if(v<=0)return point(isc)
    if(v>=voc)return point(0)
    const j=bounds.findIndex(b=>b.v<=v)
    const right=j===-1?bounds.length-1:j
    return point(root(edges[right-1],edges[right],i=>v-rawV(i)))
  }
  const max=items=>items.reduce((a,b)=>!a||b.p>a.p?b:a,null)
  const best=max(peaks)
  let within=null,span=null
  if(voc>0&&minV<=voc){
    const l=voltage(maxV),r=voltage(minV)
    span=[l,r]
    within=max([l,...peaks.filter(p=>p.i>=l.i&&p.i<=r.i),r])
  }
  const summary={voc,isc,peaks,best,within,span,bounds,segments,evaluations:calls}
  return {summary,point,voltage,sections:i=>g.map(v=>groups.find(h=>h.g===v).evaluate(i).v)}
}
export const solve=s=>trace(s).summary

// Sample each smooth piece, retaining every critical point and using
// extra samples at either end for sharp changes near the bypass clamps.
export function curve(model){
  const {bounds,peaks,span}=model.summary
  const currents=new Set([...bounds,...peaks,...(span??[])].map(x=>x.i))
  for(let j=1;j<bounds.length;j++){
    const a=bounds[j-1].i,b=bounds[j].i
    for(let h=1;h<97;h++)currents.add(a+(b-a)*(h/97))
    for(let h=7;h<=30;h++){
      const d=(b-a)*2**(-h)
      currents.add(a+d);currents.add(b-d)
    }
  }
  return [...currents].sort((a,b)=>a-b).map(model.point)
}
export function study(spec){
  const model=trace(spec)
  const {within,best,peaks,span}=model.summary
  const g=spec.irradiance,bright=Math.max(...g)
  // Ideal high-voltage start. A segment may start on the downhill side
  // of a maximum. Its starting point is then a one-sided local maximum.
  let first=null
  if(span){
    const [lo,hi]=span
    const seg=model.summary.segments.find(s=>s.to>lo.i)
    const downhill=seg&&(seg.peak?seg.peak.i<=lo.i:seg.start<=0)
    first=!seg||downhill?lo:(peaks.find(x=>x.i>=lo.i&&x.i<=hi.i)??hi)
  }
  const repairs=new Map(),available=within?.p??0
  const recovery=g.map((v,index)=>{
    if(!repairs.has(v)){
      const next=g.slice();next[index]=bright
      const m=v===bright?model.summary:solve({...spec,irradiance:next})
      repairs.set(v,{power:m.within?.p??0,delta:(m.within?.p??0)-available,
        voltage:m.within?.v??null,bypassed:m.within?.bypassed??null})
    }
    return {section:index+1,from:v,to:bright,...repairs.get(v)}
  })
  const full=solve({...spec,irradiance:g.map(()=>bright)})
  const reference=full.within?.p??0
  return {...model.summary,first,windowLoss:Math.max(0,(best?.p??0)-available),
    localLoss:Math.max(0,available-(first?.p??0)),reference,recovery,
    limits:lowerLimits(model,spec.window[1]),voltages:within?model.sections(within.i):null,curve:curve(model)}
}

// In each concave piece the superlevel set is a single interval.
// Merge at shared switches before projecting into voltage space.
export function bands(model,percent){
  need(Number.isInteger(percent)&&percent>0&&percent<=100,'1–100%')
  const {summary:{best,segments},point}=model
  if(!best)return []
  const target=best.p*(percent/100)
  const intervals=[]
  for(const {from,to,peak} of segments){
    const a=point(from),b=point(to),top=peak??(a.p>b.p?a:b)
    if(top.p<target)continue
    const start=a.p>=target?from:top.p===target?top.i:root(from,top.i,i=>point(i).p-target)
    const end=b.p>=target?to:top.p===target?top.i:root(top.i,to,i=>target-point(i).p)
    if(intervals.at(-1)?.[1]===start)intervals.at(-1)[1]=end
    else intervals.push([start,end])
  }
  return intervals.reverse().map(([a,b])=>[point(b).v,point(a).v])
}

export function coverage(model,percent){
  const {best,span}=model.summary
  return {
    percent,
    target:best?best.p*(percent/100):null,
    ranges:bands(model,percent).map(([low,high])=>{
      const a=span?Math.max(low,span[1].v):Infinity
      const b=span?Math.min(high,span[0].v):-Infinity
      return {low,high,inside:a<=b?[a,b]:null}
    })
  }
}

// Hold the upper voltage limit fixed. As the lower limit moves down,
// the best power is the running maximum on a growing current interval.
// Record exactly where a rising branch overtakes the incumbent.
export function lowerLimits(model,maxV){
  if(!model.summary.best)return []
  const {bounds,peaks}=model.summary
  const start=model.voltage(maxV)
  const knots=[...bounds,...peaks].filter(p=>p.i>start.i).sort((a,b)=>a.i-b.i)
  const regimes=[]
  let previous=start,best=start
  function append(high,low,fixed){
    if(low>=high)return
    const last=regimes.at(-1)
    if(last&&last.fixed===fixed)last.low=low
    else regimes.push({low,high,fixed})
  }
  for(const end of knots){
    if(end.p<=best.p)append(previous.v,end.v,best)
    else {
      const cross=previous.p===best.p?previous:model.point(
        root(previous.i,end.i,i=>model.point(i).p-best.p))
      append(previous.v,cross.v,best)
      append(cross.v,end.v,null)
      best=end
    }
    previous=end
  }
  return regimes.reverse()
}
