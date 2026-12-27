import {readFileSync,statSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {parse,outputs,maxBytes} from './io.mjs'
import {study,coverage,trace} from './engine.mjs'
import {examples} from './examples.mjs'
function input(file){
  const stat=statSync(file)
  if(!stat.isFile()||stat.size>maxBytes)throw Error('Expected a JSON file up to 8 KiB')
  return parse(new TextDecoder('utf8',{fatal:true}).decode(readFileSync(file)))
}
function ratio(raw='70'){
  if(!/^(?:[1-9][0-9]?|100)$/.test(raw))throw Error('Use an integer percentage 1 to 100')
  return Number(raw)
}
function main([action,file,dir,target,...rest]){
  if(rest.length||target!==undefined&&!['export','check'].includes(action))throw Error('Too many arguments')
  if(action==='demo'&&file===undefined){
    const {peaks,best,within,first,windowLoss,localLoss}=study(examples.roof)
    return {peaks,best,within,first,windowLoss,localLoss}
  }
  if(file&&action==='bands')return coverage(trace(input(file)),ratio(dir))
  if(file&&action==='analyse'){
    const spec=input(file)
    const {curve,...summary}=study(spec)
    summary.coverage=coverage(trace(spec),ratio(dir))
    return summary
  }
  if(file&&dir&&['export','check'].includes(action)){
    const spec=input(file),r=study(spec),files=outputs(spec,r,ratio(target))
    if(action==='export')mkdirSync(dir)
    else if(readdirSync(dir).length!==Object.keys(files).length)throw Error('Unexpected file count')
    for(const [name,body] of Object.entries(files)){
      const dst=join(dir,name)
      if(action==='export')writeFileSync(dst,body,{flag:'wx'})
      else if(!statSync(dst).isFile()||statSync(dst).size!==Buffer.byteLength(body)||!readFileSync(dst).equals(Buffer.from(body)))throw Error('Mismatch '+name)
    }
    return {peaks:r.peaks.length,available_W:r.within?.p??0,files:Object.keys(files)}
  }
  throw Error('Use demo, analyse INPUT [PCT], bands INPUT [PCT], export INPUT NEW_DIR [PCT] or check INPUT DIR [PCT]')
}
try{console.log(JSON.stringify(main(process.argv.slice(2)),null,2))}catch(e){console.error(e.message);process.exitCode=2}
