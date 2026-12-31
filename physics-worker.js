import {createPhysicsClock} from './physics-clock.js?v=join1';
import {createSnapshotPool,createInputReceiver,createLatestSnapshotSender} from './worker-transport.js?v=drive2';
let core=null,running=false,last=0,busy=false,autonomous=false,timer=null,lastPublication=0,autoId=0,blockedState=false;
const TICK_MS=1000/120,PUBLISH_MS=1000/60;
let epoch=0,poolMisses=0,pumpMax=0,frameRequest=null,diagnostics=false;
const clock=createPhysicsClock();
let timing=null;
const pool=createSnapshotPool(),controls=createInputReceiver();
const send=(type,data={})=>postMessage({type,...data});
const trace=stage=>{console.info(`[physics-debug] ${stage} @ ${performance.now().toFixed(1)} ms`);send('diagnostic',{stage,ms:performance.now()});};
trace('Worker entry evaluated');
function stop(){running=false;clearTimeout(timer);timer=null;last=0;clock.clear();timing=null;}
function resetClock(){clock.clear();timing=null;last=performance.now();lastPublication=last;}
function setBlocked(value){if(value!==blockedState){blockedState=value;send('blocked',{blocked:value});}}
function schedule(){if(!running||!autonomous||timer!==null)return;const due=last+TICK_MS;timer=setTimeout(pump,Math.max(1,due-performance.now()));}
function pump(){timer=null;if(!running||!autonomous)return;try{const now=performance.now();const elapsed=Math.max(.000001,(now-last)/1000);advance({id:++autoId,dt:Math.min(.1,elapsed),overflow:Math.max(0,elapsed-.1),events:0},true,now);schedule();}catch(e){fail(e);}}
function fail(error){console.error('[physics-debug] Worker failure',error?.stack??error);stop();send('error',{message:String(error?.message??error)});}
const snapshots=createLatestSnapshotSender(pool,()=>core.snapshotBytes(),buffer=>{
 const snapshot=core.snapshot(buffer);snapshot.epoch=epoch;snapshot.diagnostic={sent:performance.timeOrigin+performance.now(),poolMisses,pumpMax,frameRequest,timing,terrain:core.streamStatus()};pumpMax=0;return snapshot;
},message=>postMessage(message,[message.snapshot.buffer]),()=>{poolMisses++;});
function publish(){snapshots.publish();}
function advance(m,auto=false,stamp=performance.now()){
 if(!running){send('frameDone',{id:m.id,tick:null});return;}
 const now=stamp;if(last)pumpMax=Math.max(pumpMax,now-last);last=now;
 const samples=diagnostics&&(diagnostics!=='hud'||m.id%6===0)?[]:null;
 const available=core.prepare();
 const streaming=samples?performance.now()-now:0;
 timing=auto&&!available?clock.skip(m.dt,m.overflow??0):clock.advance(m.dt,()=>{
  if(!available)return false;
  core.step(controls.step().input,samples);
  return true;
 },m.overflow??0,auto?3:6);
 if(samples){
  if(samples.length)samples[0].streaming=streaming;
  send('trace',{sample:{id:m.id,...timing,dt:m.dt,events:m.events,streaming,terrain:core.streamStatus(),
   start:performance.timeOrigin+now,end:performance.timeOrigin+performance.now(),samples}});
 }
 frameRequest=m.id;
 if(auto){
  setBlocked(!available);
  if(timing.steps&&now-lastPublication>=PUBLISH_MS-2){lastPublication=now;publish();}
 }else{
  if(timing.steps)publish();
  send('frameDone',{id:m.id,tick:core.tick(),blocked:!available});
 }
}
onmessage=async({data:m})=>{try{
 if(m.type==='init'){
  if(core||busy)throw new Error('Already initialized');busy=true;autonomous=m.config.clockMode==='autonomous';
  try{trace('Init received; core import begin');const {createWorkerSimulation}=await import('./physics-worker-core.js?v=profiler1');trace('Core import done');core=await createWorkerSimulation(m.config,event=>send('event',{event}),trace,fail);trace('First snapshot begin');publish();trace('First snapshot posted');send('ready');trace('Ready posted');}finally{busy=false;}
 }else if(!core)throw new Error('Worker not ready');
 else if(m.type==='plannerFailure'){core.plannerFailed(m.index);}
 else if(m.type==='snapshotAck'){snapshots.ack(m.sequence,m.recycled);}
 else if(m.type==='input'){controls.receive(m);send('inputAck',{sequence:m.sequence});}
 else if(m.type==='clearInput'){controls.clear();}
 else if(m.type==='resume'){if(!running){running=true;resetClock();schedule();}}
 else if(m.type==='diagnostics'){diagnostics=m.enabled;}
 else if(m.type==='advance'){if(!autonomous)advance(m);}
 else if(m.type==='pause'){stop();controls.clear();}
 else if(m.type==='start'){core.start();publish();}
 else if(m.type==='settings'){core.settings(m.config);}
 else if(m.type==='mode'){resetClock();core.setMode(m.mode);epoch++;publish();}
 else if(m.type==='camera'){send('camera',{id:m.id,tick:core.tick(),distance:core.cameraRay(m.ray)});}
 else if(m.type==='reset'){resetClock();core.reset();epoch++;controls.clear();publish();}
 else if(m.type==='dispose'){stop();core.dispose();core=null;close();}
 else throw new Error('Unknown command');
 }catch(error){fail(error);}};
