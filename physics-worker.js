import {createPhysicsClock} from './physics-clock.js?v=mt22';
import {createSnapshotPool,createInputReceiver,createLatestSnapshotSender} from './worker-transport.js?v=mt14.1';
let core=null,running=false,last=0,busy=false;
let epoch=0,poolMisses=0,pumpMax=0,frameRequest=null,diagnostics=false;
const clock=createPhysicsClock();
let timing=null;
const pool=createSnapshotPool(),controls=createInputReceiver();
const send=(type,data={})=>postMessage({type,...data});
const trace=stage=>{console.info(`[physics-debug] ${stage} @ ${performance.now().toFixed(1)} ms`);send('diagnostic',{stage,ms:performance.now()});};
trace('Worker entry evaluated');
function stop(){running=false;last=0;clock.clear();timing=null;}
function fail(error){console.error('[physics-debug] Worker failure',error?.stack??error);stop();send('error',{message:String(error?.message??error)});}
const snapshots=createLatestSnapshotSender(pool,()=>core.snapshotBytes(),buffer=>{
 const snapshot=core.snapshot(buffer);snapshot.epoch=epoch;snapshot.diagnostic={sent:performance.timeOrigin+performance.now(),poolMisses,pumpMax,frameRequest,timing,terrain:core.streamStatus()};pumpMax=0;return snapshot;
},message=>postMessage(message,[message.snapshot.buffer]),()=>{poolMisses++;});
function publish(){snapshots.publish();}
function advance(m){
 if(!running){send('frameDone',{id:m.id,tick:null});return;}
 const now=performance.now();if(last)pumpMax=Math.max(pumpMax,now-last);last=now;
 const samples=diagnostics?[]:null;
 const available=core.prepare();
 const streaming=diagnostics?performance.now()-now:0;
 timing=clock.advance(m.dt,()=>{
  if(!available)return false;
  core.step(controls.step().input,samples);
  return true;
 },m.overflow??0);
 if(samples){
  if(samples.length)samples[0].streaming=streaming;
  send('trace',{sample:{id:m.id,...timing,dt:m.dt,events:m.events,streaming,terrain:core.streamStatus(),
   start:performance.timeOrigin+now,end:performance.timeOrigin+performance.now(),samples}});
 }
 frameRequest=m.id;
 if(timing.steps)publish();
 send('frameDone',{id:m.id,tick:core.tick(),blocked:!available});
}
onmessage=async({data:m})=>{try{
 if(m.type==='init'){
  if(core||busy)throw new Error('Already initialized');busy=true;
  try{trace('Init received; core import begin');const {createWorkerSimulation}=await import('./physics-worker-core.js?v=slidebalance1');trace('Core import done');core=await createWorkerSimulation(m.config,event=>send('event',{event}),trace,fail);trace('First snapshot begin');publish();trace('First snapshot posted');send('ready');trace('Ready posted');}finally{busy=false;}
 }else if(!core)throw new Error('Worker not ready');
 else if(m.type==='snapshotAck'){snapshots.ack(m.sequence,m.recycled);}
 else if(m.type==='input'){controls.receive(m);send('inputAck',{sequence:m.sequence});}
 else if(m.type==='clearInput'){controls.clear();}
 else if(m.type==='resume'){running=true;}
 else if(m.type==='diagnostics'){diagnostics=!!m.enabled;}
 else if(m.type==='advance'){advance(m);}
 else if(m.type==='pause'){stop();controls.clear();}
 else if(m.type==='start'){core.start();publish();}
 else if(m.type==='settings'){core.settings(m.config);}
 else if(m.type==='mode'){clock.clear();timing=null;core.setMode(m.mode);epoch++;publish();}
 else if(m.type==='camera'){send('camera',{id:m.id,tick:core.tick(),distance:core.cameraRay(m.ray)});}
 else if(m.type==='reset'){clock.clear();timing=null;core.reset();epoch++;controls.clear();publish();}
 else if(m.type==='dispose'){stop();core.dispose();core=null;close();}
 else throw new Error('Unknown command');
 }catch(error){fail(error);}};
