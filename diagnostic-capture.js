import {summarize} from './profiling.js?v=mt12';
function ranked(samples){
 return Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,summarize(v)]).sort((a,b)=>b[1].mean-a[1].mean));
}
// Keep the browser clock, game start and CPU duration separate. Neither
// requestAnimationFrame nor a CPU timestamp is the display presentation time.
function analyzePacing(frames){
 const raw=[],starts=[],deferred=[],outside=[];
 let enabled=0,rawOver25=0,startsOver25=0,shortThenLong=0;
 for(let i=0;i<frames.length;i++){
  const f=frames[i],prev=frames[i-1];
  if(f.adaptivePacing)enabled++;
  if(f.time>f.rafTime)deferred.push(f.time-f.rafTime);
  if(!prev)continue;
  const dt=(f.rafTime??f.time)-(prev.rafTime??prev.time);
  raw.push(dt);
  if(dt>25)rawOver25++;
  const start=f.callbackStart-prev.callbackStart;
  if(!Number.isFinite(start))continue;
  if(start>25){
   startsOver25++;
   if(starts.at(-1)<12)shortThenLong++;
  }
  starts.push(start);
  outside.push(Math.max(0,start-prev.cpuMs));
 }
 return {enabledFrames:enabled,rafMs:summarize(raw),frameStartMs:summarize(starts),
  deferredMs:summarize(deferred),outsideFrameMs:summarize(outside),rawOver25,startsOver25,shortThenLong};
}
export function analyzeFrames(frames){
 const stages={},passes={},physics={},uploads=[];
 const intervals=[],cpu=[],speed=[],cameraSpeed=[],speedChange=[],cameraSpeedChange=[],longFrames=[];
 let prev=null,previousSpeed=null,previousCameraSpeed=null,stationaryMoving=0;
 const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 for(const f of frames){
  cpu.push(f.cpuMs);
  for(const key in f.stages)(stages[key]??=[]).push(f.stages[key]);
  for(const key in f.rendered?.cpu)(passes[key]??=[]).push(f.rendered.cpu[key]);
  if(f.physics?.steps)for(const key of ['beforeMs','worldMs','afterMs'])(physics[key]??=[]).push(f.physics[key]);
  if(f.textureMs)uploads.push(Object.values(f.textureMs).reduce((a,b)=>a+b,0));
  if(prev&&f.time>prev.time){const dt=f.time-prev.time;intervals.push(dt);
   const v=distance(f.position,prev.position)*1000/dt,c=distance(f.camera,prev.camera)*1000/dt;
   speed.push(v);cameraSpeed.push(c);
   if(previousSpeed!==null)speedChange.push(Math.abs(v-previousSpeed));
   if(previousCameraSpeed!==null)cameraSpeedChange.push(Math.abs(c-previousCameraSpeed));
   previousSpeed=v;previousCameraSpeed=c;
   if(v<0.001&&Math.abs(f.physicalSpeed)>1)stationaryMoving++;
   if(dt>33.34||f.cpuMs>33.34)longFrames.push({time:f.time,intervalMs:dt,cpuMs:f.cpuMs,tick:f.tick,alpha:f.alpha});
  }prev=f;
 }
 return {pacing:analyzePacing(frames),stagesMs:ranked(stages),passesMs:ranked(passes),physicsStepMs:ranked(physics),textureSubmitMs:summarize(uploads),intervalMs:summarize(intervals),cpuMs:summarize(cpu),visualSpeed:summarize(speed),cameraSpeed:summarize(cameraSpeed),visualSpeedChange:summarize(speedChange),cameraSpeedChange:summarize(cameraSpeedChange),stationaryMoving,longFrames};
}
export function createDiagnosticCapture(capacity=120000){
 let run=null;
 return {get frameCount(){return run?.frames.length??0;},get active(){return !!run;},start(now){if(run)throw Error('Diagnostic capture already running');run={start:now,frames:[],snapshots:[],cameraReplies:[],gpu:[],events:[],longTasks:[],workerTrace:[],requests:[],overflow:false};},
 record(kind,value){if(!run)return;const a=run[kind];if(a.length>=capacity){run.overflow=true;return;}a.push(value);},
 stop(now){if(!run)throw Error('No diagnostic capture');const r=run;run=null;return {...r,end:now,summary:analyzeFrames(r.frames),gpuMs:summarize(r.gpu)};}};
}
