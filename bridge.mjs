import {readFileSync} from 'node:fs'
import {trace,coverage,lowerLimits} from './engine.mjs'
const jobs=JSON.parse(readFileSync(0,'utf8'))
const levels=process.argv.slice(2).map(Number)
console.log(JSON.stringify(jobs.map(spec=>{
  const m=trace(spec)
  if(!levels.length)return m.summary
  return {...m.summary,limits:lowerLimits(m,spec.window[1]),coverage:levels.map(level=>coverage(m,level))}
})))
