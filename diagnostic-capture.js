import {summarize} from './profiling.js?v=mt12';
export function analyzeFrames(frames){
 const intervals=[],cpu=[],speed=[],cameraSpeed=[],speedChange=[],cameraSpeedChange=[],longFrames=[];
 let prev=null,previousSpeed=null,previousCameraSpeed=null,stationaryMoving=0;
 const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 for(const f of frames){
  cpu.push(f.cpuMs);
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
 return {intervalMs:summarize(intervals),cpuMs:summarize(cpu),visualSpeed:summarize(speed),cameraSpeed:summarize(cameraSpeed),visualSpeedChange:summarize(speedChange),cameraSpeedChange:summarize(cameraSpeedChange),stationaryMoving,longFrames};
}
export function createDiagnosticCapture(capacity=120000){
 let run=null;
 return {get active(){return !!run;},start(now){if(run)throw Error('Diagnostic capture already running');run={start:now,frames:[],snapshots:[],cameraReplies:[],gpu:[],events:[],longTasks:[],workerTrace:[],requests:[],overflow:false};},
 record(kind,value){if(!run)return;const a=run[kind];if(a.length>=capacity){run.overflow=true;return;}a.push(value);},
 stop(now){if(!run)throw Error('No diagnostic capture');const r=run;run=null;return {...r,end:now,summary:analyzeFrames(r.frames),gpuMs:summarize(r.gpu)};}};
}
