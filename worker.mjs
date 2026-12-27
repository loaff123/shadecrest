import {study} from './engine.mjs'
onmessage=({data:{spec,id}})=>{
  try{postMessage({id,result:study(spec)})}
  catch(e){postMessage({id,error:e.message})}
}
