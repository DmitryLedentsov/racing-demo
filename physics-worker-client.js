import {createInputSender} from './worker-transport.js?v=drive2';
// Main-thread transport and watchdog for the default worker backend.
export function createPhysicsWorker(config,{onSnapshot=()=>{},onEvent=()=>{},onError=()=>{},onCamera=()=>{},onTrace=()=>{},onBlocked=()=>{}}={}){
 const worker=new Worker(new URL('./physics-worker.js?v=profiler1',import.meta.url),{type:'module'});
 let closed=false,resolve,reject,previous=null;const planners=[],aiPorts=[];
 const autonomous=config.clockMode==='autonomous';
 let frameSequence=0,pendingFrame=null,elapsed=0,events=0,running=false,blocked=false,overflow=0;
 let watchdog=null;
 function watch(){
  clearTimeout(watchdog);
  watchdog=setTimeout(()=>fail(Error("Physics worker timeout: "+stage)),30000);
  watchdog.unref?.();
 }
 function flush(){if(!running||pendingFrame!==null||!events)return;pendingFrame=++frameSequence;const dt=elapsed,count=events;const lost=overflow;clearDemand();send("advance",{id:pendingFrame,dt,events:count,...(lost?{overflow:lost}:{})});}
 function clearDemand(){elapsed=0;events=0;overflow=0;}
 function setBlocked(value){if(blocked===!!value)return;blocked=!!value;onBlocked(blocked);if(blocked&&running){stage='Waiting for terrain';watch();}else clearTimeout(watchdog);}
 let stage='Worker constructed',started=performance.now();
 console.info('[physics-debug] Worker constructed');
 const controls=createInputSender(data=>send('input',data));
 const ready=new Promise((yes,no)=>{resolve=yes;reject=no;});
 function dispose(){if(!closed){closed=true;clearTimeout(watchdog);worker.terminate();for(const planner of planners)planner.terminate();reject(new Error('Physics worker closed'));}}
 function fail(error){if(closed)return;reject(error);dispose();onError(error);}
 worker.onerror=e=>fail(new Error(e.message||'Physics worker failed'));
 worker.onmessageerror=()=>fail(new Error('Invalid physics worker message'));
 worker.onmessage=({data:m})=>{if(closed)return;if(m.type==='diagnostic'){stage=m.stage;console.info(`[physics-debug] ${m.stage}; worker ${m.ms.toFixed(1)} ms; client ${(performance.now()-started).toFixed(1)} ms`);}else if(m.type==='ready'){clearTimeout(watchdog);resolve();}else if(m.type==='snapshot'){// Tick orders simulation states; publication sequence breaks ties for reset/mode changes.
 const old=previous;
 if(old&&(m.sequence<=old.sequence||m.snapshot.tick<old.snapshot.tick)){
  // A duplicate of the retained publication must not detach its buffer.
  if(m.sequence===old.sequence)return;
  const recycled=m.slot!=null&&m.slot!==old.slot?{slot:m.slot,buffer:m.snapshot.buffer}:null;
  worker.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);return;
 }
 previous=m;try{onSnapshot(m.snapshot);}catch(error){fail(error);return;}const recycled=old?.slot!=null?{slot:old.slot,buffer:old.snapshot.buffer}:null;worker.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);}else if(m.type==='frameDone'){if(pendingFrame===m.id){pendingFrame=null;
  setBlocked(m.blocked);
  flush();}}else if(m.type==='blocked'){setBlocked(m.blocked);}else if(m.type==='inputAck')controls.ack(m.sequence);else if(m.type==='trace')onTrace(m.sample);else if(m.type==='event')onEvent(m.event);else if(m.type==='camera')onCamera(m);else if(m.type==='error')fail(new Error(m.message));};
 const send=(type,data={})=>{if(closed)throw new Error('Physics worker closed');worker.postMessage({type,...data});};
 try{
  watch();
  // Spawn planning workers beside the simulation so browser loading/CSP is the
  // same as for the main worker. Transfer direct ports, never relay jobs via UI.
  if(autonomous&&config.mapId&&typeof MessageChannel==='function'){
   const count=(globalThis.navigator?.hardwareConcurrency??4)>=6?2:1;
   for(let i=0;i<count;i++){
    try{
     const planner=new Worker(new URL('./physics-ai-worker.js?v=join2',import.meta.url),{type:'module',name:'Race physics planning '+(i+1)}),{port1,port2}=new MessageChannel();
     const index=aiPorts.length;planners.push(planner);aiPorts.push(port2);
     planner.onerror=()=>{console.warn('Planning worker unavailable');ready.then(()=>{if(!closed)send('plannerFailure',{index});}).catch(()=>{});};
     planner.postMessage({type:'init',mapId:config.mapId,survey:config.survey,port:port1},[port1]);
    }catch(error){console.warn('Planning worker initialization:',error.message);}
   }
  }
  worker.postMessage({type:'init',config:{...config,aiPorts}},[...(config.tilePort?[config.tilePort]:[]),...aiPorts]);
 }catch(error){fail(error);}
 return {ready,fail,diagnostics:enabled=>send('diagnostics',{enabled}),advance:dt=>{if(!running||!Number.isFinite(dt)||dt<=0)return false;if(autonomous)return true;overflow+=Math.max(0,elapsed+dt-.1);elapsed=Math.min(.1,elapsed+dt);events++;flush();return true;},settings:config=>send('settings',{config}),mode:mode=>{clearDemand();send('mode',{mode});},camera:(id,ray)=>send('camera',{id,ray}),input:(input,tap)=>controls.update(input,tap),clearInput:()=>{controls.clear();send('clearInput');},resume:()=>{running=true;if(blocked)watch();send('resume');},pause:()=>{running=false;clearTimeout(watchdog);clearDemand();controls.clear();send('pause');},start:()=>send('start'),reset:()=>{clearDemand();controls.clear();send('reset');},dispose};
}
