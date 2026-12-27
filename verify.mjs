import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {examples} from './examples.mjs'
import {parse,outputs} from './io.mjs'
import {section,study,trace,solve,bands,validate} from './engine.mjs'
const {roof,edge,uniform,dark,blocked}=examples
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`)
const standard=study(roof)
test('examples are round-trippable',()=>{
  for(const [name,s] of Object.entries(examples)){
    assert.deepEqual(parse(readFileSync('examples/'+name+'.json','utf8')),s)
    assert.deepEqual(parse(outputs(s,study(s))['string.json']),s)
  }
})
test('reject wrong shape, unexpected and inherited fields',()=>{
  for(const x of [Object.create(roof),null,[],{...roof,units:'kW'},{...roof,irradiance:new Array(3)}])assert.throws(()=>validate(x))
})
test('reject precision, malformed, oversized and duplicate keys',()=>{
  const body=JSON.stringify(roof)
  for(const x of [body+'x',body+' '.repeat(8192),...['1.0001','1e2','25,"temperature":25','25,"te\\u006dperature":25'].map(t=>body.replace('25',t))])assert.throws(()=>parse(x))
})
test('range and type checks',()=>{
  for(const [k,values] of Object.entries({temperature:[-11,75.1,NaN,'1'],irradiance:[[],Array(25).fill(1),[1.5],[1201],[-1]],drop:[.199,1.001,Infinity],window:[[0,0],[1,0],[-1,4],[0,701],[0,1,2]]})){
    for(const v of values)assert.throws(()=>validate({...roof,[k]:v}))
  }
})
test('public uniform reference at STC',()=>{
  const r=solve(uniform)
  near(r.best.p,219.964,0.001)
  assert.equal(r.peaks.length,1)
  assert.equal(r.best.bypassed,0)
})
test('two peaks under partial shade',()=>{
  const {peaks}=solve(edge)
  near(peaks[0].p,64.83,.01)
  near(peaks[1].p,144.30,.01)
  assert.deepEqual(peaks.map(x=>x.bypassed),[0,1])
})
test('window optimum is neither global nor any local peak',()=>{
  assert.equal(standard.peaks.length,3)
  near(standard.within.v,105)
  near(standard.within.p,336.79156454)
  assert.equal(standard.within.bypassed,3)
  near(standard.windowLoss+standard.localLoss+standard.first.p,standard.best.p)
  assert.ok(standard.peaks.every(x=>Math.abs(x.p-standard.within.p)>20))
})
test('high-side edge, narrow window and increasing segment',()=>{
  const r=study({...uniform,window:[20,20.001]})
  near(r.within.v,20.001)
  near(r.first.v,r.within.v)
  const rising=study({...dark,window:[0,700]})
  assert.equal(rising.segments[0].peak,null)
  assert.deepEqual(rising.first,rising.peaks[0])
  near(study({...uniform,window:[55,56]}).first.v,55)
})
test('empty and dark windows',()=>{
  assert.equal(solve(blocked).within,null)
  assert.ok(solve(blocked).best.p>0)
  const model=trace({...roof,irradiance:[0,0]})
  const {best,within,voc,isc}=model.summary
  assert.deepEqual([best,within,voc,isc],[null,null,0,0])
  assert.deepEqual(bands(model,70),[])
})
test('permutation preserves series response, not position labels',()=>{
  const r=study({...roof,irradiance:[...roof.irradiance].reverse()})
  assert.deepEqual(r.peaks,standard.peaks)
  assert.deepEqual(r.voltages,standard.voltages.slice().reverse())
})
test('double a string with doubled voltage limits',()=>{
  const r=study({...roof,irradiance:roof.irradiance.concat(roof.irradiance),window:[210,360]})
  near(r.within.p,standard.within.p*2)
  near(r.within.i,standard.within.i)
})
test('re-evaluate each restoration independently',()=>{
  for(const x of standard.recovery){
    const g=roof.irradiance.slice()
    g[x.section-1]=x.to
    near(x.delta,solve({...roof,irradiance:g}).within.p-standard.within.p)
  }
  assert.ok(standard.recovery.reduce((a,b)=>a+b.delta,0)>standard.reference-standard.within.p)
})
test('active section equation and one-sided switch',()=>{
  for(const t of [-10,25,75])for(const g of [0,1,200,1199,1200])for(const drop of [.2,1]){
    const h=section(g,t,drop)
    near(h.at(h.cut,-drop),0)
    assert.ok(h.evaluate(h.cut,true).slope<0)
    assert.deepEqual(h.evaluate(h.cut),{v:-drop,slope:0})
    for(let n=0;n<100;n++){
      const i=h.cut*n/100
      near(h.at(i,h.evaluate(i).v),0,1e-10)
    }
  }
})
test('every extremum is sampled and has locally lower neighbours',()=>{
  for(const s of Object.values(examples)){
    const {point,summary:{peaks}}=trace(s),{curve}=study(s)
    for(const p of peaks){
      assert.ok(curve.some(x=>x.i===p.i))
      for(const d of [-1,1])assert.ok(point(p.i*(1+d*1e-6)).p<p.p)
    }
  }
})
test('inverse voltage and section sum',()=>{
  for(const s of Object.values(examples)){
    const m=trace(s)
    for(let j=0;j<=100;j++){
      const v=m.summary.voc*j/100,p=m.voltage(v)
      near(p.v,v)
      near(m.sections(p.i).reduce((a,b)=>a+b),p.v)
    }
  }
})
test('70% bands split, touch a peak and merge',()=>{
  const m=trace(roof)
  assert.equal(bands(m,70).length,2)
  assert.equal(bands(m,10).length,1)
  assert.deepEqual(bands(m,100),[[standard.best.v,standard.best.v]])
  assert.throws(()=>bands(m,0))
})
test('band membership matches point samples and roots',()=>{
  for(const s of Object.values(examples)){
    const m=trace(s)
    for(const pct of [1,30,70,99,100]){
      const ranges=bands(m,pct),target=m.summary.best.p*pct/100
      for(const v of ranges.flat())near(m.voltage(v).p,target)
      for(let j=0;j<1000;j++){
        const {p,v}=m.point(m.summary.isc*j/1000)
        assert.equal(p>=target,ranges.some(([a,b])=>v>=a&&v<=b))
      }
    }
  }
})
test('increasing window cannot decrease the maximum',()=>{
  for(const s of Object.values(examples)){
    near(solve({...s,window:[0,700]}).within.p,solve(s).best.p)
    assert.ok((solve(s).within?.p??0)<=solve(s).best.p+1e-8)
  }
})
test('the current endpoint has exactly zero power',()=>{
  for(const spec of Object.values(examples)){
    const model=trace(spec)
    assert.equal(model.voltage(0).p,0)
    assert.equal(model.summary.bounds.at(-1).v,0)
  }
})
test('predict the optimum for a moving lower voltage constraint',()=>{
  for(const s of Object.values(examples)){
    const m=trace(s),regimes=study(s).limits
    assert.equal(regimes[0].low,0)
    near(regimes.at(-1).high,Math.min(m.summary.voc,s.window[1]))
    for(const [j,r] of regimes.entries()){
      if(j)assert.equal(regimes[j-1].high,r.low)
      for(const f of [0,.25,.5,.75,1]){
        const low=Math.round((r.low+f*(r.high-r.low))*1000)/1000
        if(low>=s.window[1]||low<r.low||low>r.high)continue
        const answer=solve({...s,window:[low,s.window[1]]}).within
        near(answer.p,(r.fixed??m.voltage(low)).p)
      }
    }
  }
  assert.deepEqual(study({...roof,irradiance:[0]}).limits,[])
})
test('a 2 V increase in the lower limit can jump to another peak',()=>{
  const r=study({...roof,window:[107,180]})
  near(r.within.v,139.320118918)
  near(standard.within.v,105)
  const boundary=standard.limits.find(x=>x.low<105&&x.high>105)
  assert.equal(boundary.fixed,null)
  assert.ok(boundary.high<107)
  near(trace(roof).voltage(boundary.high).p,r.within.p)
})
