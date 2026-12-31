import {botCommand} from './race-core.js?v=drive4';

// Pure planning jobs run concurrently through direct MessagePorts. The
// simulation owns every Rapier query, impulse and join; the UI is never a relay.
export function createPhysicsAIPool(track,ports){
 const slots=ports.map(port=>({port,ready:false,failed:false,pending:0})),jobs=new Map();let sequence=0,generation=0,nextSlot=0;
 const stats={workers:0,submitted:0,joined:0,fallback:0,late:0,failures:0};
 function fail(index){const slot=slots[index];if(!slot||slot.failed)return;slot.failed=true;slot.port.close();stats.failures++;stats.workers=slots.filter(s=>s.ready&&!s.failed).length;}
 slots.forEach((slot,index)=>{
  slot.port.onmessageerror=()=>fail(index);
  slot.port.onmessage=({data})=>{
   if(data.type==='ready'){slot.ready=true;stats.workers=slots.filter(s=>s.ready&&!s.failed).length;return;}
   if(data.type==='error'){fail(index);return;}
   slot.pending=Math.max(0,slot.pending-1);
   const job=jobs.get(data.id);
   if(!job||data.generation!==generation){stats.late++;return;}
   job.result=data.result;
  };
 });
 function submit(input){
  const id=++sequence,job={input,result:null};jobs.set(id,job);stats.submitted++;
  // Keep one outstanding job per worker, no growing message queue.
  const free=slots.filter(s=>s.ready&&!s.failed&&!s.pending),slot=free.length?free[nextSlot++%free.length]:null;
  if(slot){slot.pending++;try{slot.port.postMessage({type:'job',id,generation,input});}catch{fail(slots.indexOf(slot));}}
  return id;
 }
 function join(id){
  const job=jobs.get(id);if(!job)return null;jobs.delete(id);
  if(job.result){stats.joined++;return job.result;}
  stats.fallback++;
  const bot={...job.input.bot},input=botCommand({...job.input,track,bot});return {bot,input};
 }
 function cancel(id){jobs.delete(id);}
 function reset(){generation++;jobs.clear();}
 function dispose(){reset();for(const slot of slots)slot.port.close();}
 return {submit,join,cancel,reset,dispose,fail,stats:()=>({...stats,pending:jobs.size})};
}
