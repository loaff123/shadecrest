import {validate,trace,coverage} from "./engine.mjs"
export const maxBytes=8192
export function parse(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>maxBytes)throw Error('8 KiB file limit / 文件最大 8 KiB')
  let value
  try{value=JSON.parse(text)}catch{throw Error('Invalid JSON / JSON 无效')}
  const sets=[]
  for(const m of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}]|-?[0-9][.0-9Ee+-]*/g)){
    const s=m[0]
    if(s==='{')sets.push(new Set())
    else if(s==='}')sets.pop()
    else if(s[0]!=='"'){
      if(!/^-?(0|[1-9][0-9]*)([.][0-9]{1,3})?$/.test(s))throw Error("Use up to 3 decimals without exponents / 最多三位小数，不用指数")
    }else if(/^\s*:/.test(text.slice(m.index+s.length))){
      const key=JSON.parse(s)
      if(sets.at(-1).has(key))throw Error('Duplicate key / 字段重复')
      sets.at(-1).add(key)
    }
  }
  validate(value)
  return canonical(value)
}
export function canonical({irradiance,temperature,drop,window}){
  return {irradiance,temperature,drop,window}
}
const json=v=>JSON.stringify(v,null,2)+'\n'
const csv=rows=>rows.map(row=>row.join(',')).join('\n')+'\n'
const row=p=>[p.i,p.v,p.p,p.bypassed]
export function outputs(spec,result,percent=70){
  const {curve,...summary}=result
  summary.coverage=coverage(trace(spec),percent)
  const header=['current_A','voltage_V','power_W','sections_bypassed']
  const peaks=summary.peaks.map((p,j)=>['peak_'+(j+1),...row(p)])
  for(const k of ['best','within','first'])if(summary[k])peaks.push([k,...row(summary[k])])
  return {'string.json':json(canonical(spec)),'analysis.json':json(summary),
    'peaks.csv':csv([['point',...header],...peaks]),
    'curve.csv':csv([header,...curve.map(row)]),
    'bands.csv':csv([['percent','target_W','low_V','high_V','inside_low_V','inside_high_V'],
      ...summary.coverage.ranges.map(r=>[percent,summary.coverage.target,r.low,r.high,...(r.inside??[null,null])])]),
    'recovery.csv':csv([['section','before_W_m2','after_W_m2','available_W','gain_W','voltage_V','sections_bypassed'],
      ...summary.recovery.map(v=>[v.section,v.from,v.to,v.power,v.delta,v.voltage,v.bypassed])])}
}
