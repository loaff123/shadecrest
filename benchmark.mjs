import {study,trace} from './engine.mjs'
import {outputs} from './io.mjs'
import {examples} from './examples.mjs'
import {cpus,platform,arch} from 'node:os'

const seed=49152
let state=seed
function int(n){
  state=(Math.imul(state,1664525)+1013904223)>>>0
  return Math.floor(n*state/2**32)
}
const cases=Object.values(examples)
for(let j=0;j<144;j++){
  const size=3+int(22),temperature=int(86)-10
  const levels=Array.from({length:j%6===0?1:2+int(6)},()=>1+int(1200))
  const irradiance=Array.from({length:size},()=>levels[int(levels.length)])
  if(j%7===0)irradiance[0]=0
  const window=j%3===0?[0,700]:[int(size*10),size*(11+int(11))]
  cases.push({irradiance,temperature,window,drop:(2+int(9))/10})
}
function compare(input){
  const {within,first,span,evaluations}=study(input)
  if(!span)return {input,evaluations,available:null}
  const {point}=trace(input)
  const [a,b]=span.map(p=>p.i)
  let grid=0
  for(let j=0;j<evaluations;j++){
    grid=Math.max(grid,point(j===evaluations-1?b:a+(b-a)*j/(evaluations-1)).p)
  }
  if(grid>within.p+1e-7||first.p>within.p+1e-7)throw Error(JSON.stringify(input))
  return {input,evaluations,available:within.p,grid,first:first.p}
}
function benchmark(){
  const records=cases.map(compare),ok=records.filter(x=>x.available!==null)
  function stats(key){
    const gaps=ok.map(x=>x.available-x[key])
    return {ties_1e_6_W:gaps.filter(x=>Math.abs(x)<=1e-6).length,
      mean_gap_W:gaps.reduce((a,b)=>a+b)/ok.length,max_gap_W:Math.max(...gaps),
      worst_index:records.indexOf(ok[gaps.indexOf(Math.max(...gaps))])}
  }
  return {seed,count:records.length,feasible:ok.length,grid:stats('grid'),first:stats('first'),records}
}
function stress(){
  const trials=[]
  for(const [j,irradiance] of [
    Array.from({length:24},(_,i)=>1+52*i),Array.from({length:24},(_,i)=>1200-i),
    Array(24).fill(0),Array(24).fill(1200),[100,...Array(23).fill(0)],
    Array.from({length:24},(_,i)=>i*37)
  ].entries()){
    const input={irradiance,temperature:j%2?75:-10,window:j===5?[45,45.001]:[0,700],drop:j%2?1:.2}
    const start=performance.now(),r=study(input),data=outputs(input,r)
    const size=Object.values(data).reduce((a,b)=>a+Buffer.byteLength(b),0)
    const ms=performance.now()-start
    const rssKiB=process.resourceUsage().maxRSS
    if(ms>=5000||rssKiB>=320*1024||r.recovery.length!==24)throw Error('Budget exceeded')
    trials.push({input,ms,rssKiB,peaks:r.peaks.length,points:r.curve.length,bytes:size})
  }
  return {node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,trials}
}
console.log(JSON.stringify(process.argv[2]==='--stress'?stress():benchmark(),null,2))
