import {createInputSender} from './worker-transport.js?v=mt14.1';
// Experimental client; single-thread remains the default.
export function createPhysicsWorker(config,{onSnapshot=()=>{},onEvent=()=>{},onError=()=>{},onCamera=()=>{},onTrace=()=>{}}={}){
 const worker=new Worker(new URL('./physics-worker.js?v=mt21',import.meta.url),{type:'module'});
 let closed=false,resolve,reject,previous=null;
 let frameSequence=0,pendingFrame=null,elapsed=0,events=0,running=false;
 function flush(){if(!running||pendingFrame!==null||!events)return;pendingFrame=++frameSequence;const dt=elapsed,count=events;elapsed=0;events=0;send("advance",{id:pendingFrame,dt,events:count});}
 function clearDemand(){elapsed=0;events=0;}
 let stage='Worker constructed',started=performance.now();
 console.info('[physics-debug] Worker constructed');
 const controls=createInputSender(data=>send('input',data));
 const ready=new Promise((yes,no)=>{resolve=yes;reject=no;});
 function dispose(){if(!closed){closed=true;worker.terminate();reject(new Error('Physics worker closed'));}}
 function fail(error){if(closed)return;reject(error);dispose();onError(error);}
 worker.onerror=e=>fail(new Error(e.message||'Physics worker failed'));
 worker.onmessageerror=()=>fail(new Error('Invalid physics worker message'));
 worker.onmessage=({data:m})=>{if(closed)return;if(m.type==='diagnostic'){stage=m.stage;console.info(`[physics-debug] ${m.stage}; worker ${m.ms.toFixed(1)} ms; client ${(performance.now()-started).toFixed(1)} ms`);}else if(m.type==='ready'){resolve();}else if(m.type==='snapshot'){// Tick orders simulation states; publication sequence breaks ties for reset/mode changes.
 const old=previous;
 if(old&&(m.sequence<=old.sequence||m.snapshot.tick<old.snapshot.tick)){
  // A duplicate of the retained publication must not detach its buffer.
  if(m.sequence===old.sequence)return;
  const recycled=m.slot!=null&&m.slot!==old.slot?{slot:m.slot,buffer:m.snapshot.buffer}:null;
  worker.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);return;
 }
 previous=m;try{onSnapshot(m.snapshot);}catch(error){console.error('[physics-debug] Snapshot callback failed',error);throw error;}const recycled=old?.slot!=null?{slot:old.slot,buffer:old.snapshot.buffer}:null;worker.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);}else if(m.type==='frameDone'){if(pendingFrame===m.id){pendingFrame=null;flush();}}else if(m.type==='inputAck')controls.ack(m.sequence);else if(m.type==='trace')onTrace(m.sample);else if(m.type==='event')onEvent(m.event);else if(m.type==='camera')onCamera(m);else if(m.type==='error')fail(new Error(m.message));};
 const send=(type,data={})=>{if(closed)throw new Error('Physics worker closed');worker.postMessage({type,...data});};
 try{send('init',{config});}catch(error){fail(error);}
 return {ready,diagnostics:enabled=>send('diagnostics',{enabled}),advance:dt=>{if(!running||!Number.isFinite(dt)||dt<=0)return false;elapsed=Math.min(.05,elapsed+dt);events++;flush();return true;},settings:config=>send('settings',{config}),mode:mode=>{clearDemand();send('mode',{mode});},camera:(id,ray)=>send('camera',{id,ray}),input:(input,tap)=>controls.update(input,tap),clearInput:()=>{controls.clear();send('clearInput');},resume:()=>{running=true;send('resume');},pause:()=>{running=false;clearDemand();controls.clear();send('pause');},start:()=>send('start'),reset:()=>{clearDemand();controls.clear();send('reset');},dispose};
}
