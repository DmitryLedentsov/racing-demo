import {inventory,watchTextures} from './profile-resources.js';
export {gpuTimer} from './gpu-timer.js';
export class PhysicsTimes{
 constructor(){this.reset();}
 reset(){this.steps=0;this.before=0;this.world=0;this.after=0;}
 add(before,world,after){this.steps++;this.before+=before;this.world+=world;this.after+=after;}
 snapshot(){const n=this.steps||1;return {steps:this.steps,beforeMs:this.before/n,worldMs:this.world/n,afterMs:this.after/n,totalMs:(this.before+this.world+this.after)/n};}
}

// Use raw animation timestamps. The physics timestep is capped during slow frames.
export class FrameTimes{
 constructor(capacity=240){
  this.samples=new Float64Array(capacity);
  this.reset();
 }
 reset(){
  this.last=null;this.count=0;this.next=0;this.elapsed=0;this.frames=0;
 }
 push(now){
  const previous=this.last;
  this.last=now;
  if(previous===null||now<=previous)return null;
  const ms=now-previous;
  this.samples[this.next]=ms;
  this.next=(this.next+1)%this.samples.length;
  this.count=Math.min(this.count+1,this.samples.length);
  this.elapsed+=ms;this.frames++;
  if(this.elapsed<500)return null;
  const mean=this.elapsed/this.frames;
  this.elapsed=0;this.frames=0;
  const sorted=this.samples.slice(0,this.count).sort();
  return {fps:1000/mean,mean,p99:sorted[Math.ceil(.99*this.count)-1]};
 }
}


const mib=bytes=>(bytes/1048576).toFixed(1);
const fmt=v=>v==null?'—':v.toFixed(2);
const rank=times=>Object.entries(times).sort((a,b)=>b[1]-a[1]);

export function createPerformanceHUD(renderer,panel,toggle,scene,extras){
 const physics=new PhysicsTimes(),windowPhysics=new PhysicsTimes(),times=new FrameTimes();
 const find=id=>document.getElementById(id);
 const label=panel.querySelector('small');
 let graphSink=null,recording=false,monitoring=false,restore=null;
 const targets=new Set();
 let sums={},uploads={},frameUploads={},frames=0,gpuSum=0,gpuCount=0,nextScan=0;
 function updateGraph(){graphSink?.(times);}
 function reset(){
  sums={};uploads={};frameUploads={};frames=gpuSum=gpuCount=nextScan=0;
  times.reset();physics.reset();windowPhysics.reset();
  label.textContent='FRAME TIME';
  find('perfFPS').textContent='—';
  find('perfTiming').textContent='Measuring…';
  for(const key of ['Draw','Physics','Worker','Hot','Memory','Pass','Runtime'])find('perf'+key).textContent='';
  updateGraph();
 }
 function recordUpload(name,ms){
  const u=uploads[name]??={calls:0,cpuMs:0,maxMs:0};
  u.calls++;u.cpuMs+=ms;u.maxMs=Math.max(u.maxMs,ms);
  frameUploads[name]=(frameUploads[name]??0)+ms;
 }
 function sync(restart=false){
  const on=recording||!panel.hidden;
  if(on!==monitoring||restart){
   restore?.();restore=null;
   monitoring=on;
   renderer.renderProbe.profile(on);
   reset();targets.clear();
   if(on)restore=watchTextures(renderer,recordUpload);
  }
  api.onVisibility?.();
 }
 function show(on){
  if(on&&renderer.renderProbe.active)return;
  panel.hidden=!on;toggle.checked=on;
  sync();
 }
 toggle.onchange=()=>{show(toggle.checked);toggle.checked=!panel.hidden;toggle.blur();};
 window.addEventListener('keydown',e=>{
  if(e.code!=='F3'||e.ctrlKey||e.altKey||e.metaKey)return;
  e.preventDefault();if(!e.repeat)show(panel.hidden);
 });
 renderer.domElement.addEventListener('webglcontextrestored',()=>sync(true));
 document.addEventListener('visibilitychange',()=>times.reset());

 function scan(){
  const memory=inventory(renderer,scene,extras(),targets);
  const {bytes:b,renderer:info}=memory;
  const native=Number.isFinite(info.total);
  find('perfMemory').textContent=(native?'Three.js GPU ':'VRAM est. ')+mib(native?info.total:memory.estimatedBytes)+' MiB · '+info.textures+' tex';
  find('perfResources').textContent=[
   ...(native?['Three.js GPU resources · '+mib(info.total)+' MiB',
    ...Object.entries(info).filter(([k,v])=>k.endsWith('Size')&&v>0).map(([k,v])=>k.slice(0,-4)+' '+mib(v)+' MiB')]:[]),
   'Estimated scene resources · '+mib(memory.estimatedBytes)+' MiB',
   ...Object.entries(b).map(([k,v])=>k+' '+mib(v)+' MiB'),
   'Largest textures',
   ...memory.textures.slice(0,6).map(t=>mib(t.bytes)+' MiB  '+t.name+' '+t.width+'×'+t.height+(t.layers>1?'×'+t.layers:'')),
   'Estimates can include unloaded assets. Driver overhead and untracked resources are excluded.'
  ].join('\n');
  return memory;
 }
 function render(draw,dt){
  if(!monitoring){draw(dt);return;}
  const info=renderer.info,auto=info.autoReset,probe=renderer.renderProbe;
  const collect=performance.now()>=nextScan,original=renderer.setRenderTarget;
  if(collect){
   targets.clear();
   renderer.setRenderTarget=function(target){
    if(target)targets.add(target);
    return original.apply(this,arguments);
   };
  }
  info.autoReset=false;info.reset();
  probe.beginFrame();
  let result;
  try{draw(dt);}finally{
   info.autoReset=auto;
   if(collect)renderer.setRenderTarget=original;
   result=probe.endFrame();
  }
  result.draws=info.render.drawCalls??info.render.calls;
  result.triangles=info.render.triangles;
  result.textures=info.memory.textures;result.geometries=info.memory.geometries;
  result.trackedBytes=info.memory.total;
  if(collect){
   nextScan=performance.now()+5000;
   if(!panel.hidden)scan();
  }
  return result;
 }
 function finish(now,stages,rendered,diagnostics){
  const p=physics.snapshot();physics.reset();
  const textureMs=frameUploads;frameUploads={};
  if(!panel.hidden){
   for(const [key,ms] of Object.entries(stages))sums[key]=(sums[key]??0)+ms;
   frames++;
   if(rendered?.gpuMs!=null){gpuSum+=rendered.gpuMs;gpuCount++;}
   const stats=times.push(now);
   if(p.steps){
    windowPhysics.steps+=p.steps;windowPhysics.before+=p.beforeMs*p.steps;
    windowPhysics.world+=p.worldMs*p.steps;windowPhysics.after+=p.afterMs*p.steps;
   }
   if(stats)display(stats,rendered,diagnostics);
  }
  return {physics:p,textureMs,rendered};
 }
 function display({fps,mean,p99},rendered,diagnostics){
  const probe=renderer.renderProbe,passes=Object.entries(probe.report());
  const gpu=passes.filter(([,v])=>v.gpuMs!=null).sort((a,b)=>b[1].gpuMs-a[1].gpuMs);
  if(gpuCount)label.textContent='GPU '+fmt(gpuSum/gpuCount)+' ms';
  else if(!probe.gpuSupported)label.textContent='GPU N/A';
  find('perfFPS').textContent=fps.toFixed(1);
  find('perfTiming').textContent=mean.toFixed(1)+' ms · P99 '+p99.toFixed(1)+' ms';
  find('perfHot').textContent='CPU '+rank(sums).slice(0,3).map(([k,v])=>(k==='physicsDispatchOrStep'?'physics':k)+' '+fmt(v/frames)).join(' · ');
  const hot=passes[0],slow=gpu[0];
  find('perfPass').textContent=hot?'Pass CPU '+hot[0]+' '+fmt(hot[1].cpuMs)+(slow?' · GPU '+slow[0]+' '+fmt(slow[1].gpuMs):''):'';
  find('perfDraw').textContent=rendered?rendered.draws+' draws · '+(rendered.triangles/1000).toFixed(1)+'k tris':'';
  const p=windowPhysics.snapshot();windowPhysics.reset();
  find('perfPhysics').textContent=p.steps?'Physics '+fmt(p.totalMs)+' ms/step · pre '+fmt(p.beforeMs)+' / world '+fmt(p.worldMs)+' / post '+fmt(p.afterMs):'';
  const d=diagnostics?.drain();
  find('perfWorker').textContent=d?'MT '+fmt(d.hz)+' Hz · gap '+fmt(d.intervalMs?.p99)+' ms · skip '+d.skipped+' · age '+fmt(d.frameAgeMs?.p99)+' · pump '+fmt(d.pumpMax)+' ms':'';
  if(!find('panel').hidden){
   find('perfBreakdown').textContent=[
    'CPU ms/frame',...rank(sums).map(([k,v])=>k+' '+fmt(v/frames)),
    'Passes · mean CPU / GPU ms',...passes.map(([k,v])=>k+' '+fmt(v.cpuMs)+' / '+fmt(v.gpuMs)),
    'Texture submissions · total CPU ms',...Object.entries(uploads).map(([k,v])=>k+' ×'+v.calls+' '+fmt(v.cpuMs))
   ].join('\n');
  }
  sums={};frames=gpuCount=gpuSum=0;updateGraph();
 }
 const api={
  physics,render,finish,
  setGraphSink(sink){graphSink=sink;updateGraph();},
  refreshGraph:updateGraph,
  get visible(){return !panel.hidden;},
  get enabled(){return monitoring;},
  start(){recording=true;sync(true);},
  stop(){
   const probe=renderer.renderProbe;
   const data={gpuSupported:probe.gpuSupported,passes:probe.report(),textureUploads:uploads,memory:scan()};
   recording=false;sync(true);return data;
  }
 };
 return api;
}

export function bindCaptureControls(capture,startup){
 const loads=startup.textureLoads??startup.resources;
 document.getElementById('perfStartup').textContent=[
  'Startup assets · '+fmt(startup.assetsMs)+' ms',
  'Slowest loads (overlap possible)',
  ...loads.slice(0,5).map(e=>fmt(e.ms)+' ms  '+(e.name??e.path.split('/').pop()))
 ].join('\n');
 const button=document.getElementById('profileRecord'),save=document.getElementById('profileSave');
 const status=document.getElementById('profileStatus');
 let last=null;
 button.onclick=()=>{
  button.blur();
  try{
   if(capture.active)capture.stop();else capture.start();
  }catch(error){status.textContent=error.message;}
 };
 save.onclick=()=>{
  if(!last)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(last)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download='nightshift-'+last.startedAt.replace(/[:.]/g,'-')+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 };
 return report=>{
  button.textContent=report?'Start recording':'Stop recording';
  document.getElementById('profileRec').hidden=!!report;
  if(!report){last=null;status.textContent='Recording CPU, GPU and streaming…';save.disabled=true;return;}
  last=report;save.disabled=false;
  const {profile,frames,overflow,summary,passes}=report;
  const pacing=summary.pacing;
  const gpu=Object.entries(passes).filter(([,v])=>v.gpuMs!=null).sort((a,b)=>b[1].gpuMs-a[1].gpuMs);
  document.getElementById('profileSummary').textContent=[
   'Frame pacing · mean / P99 ms',
   'Browser callbacks '+fmt(pacing.rafMs?.mean)+' / '+fmt(pacing.rafMs?.p99),
   'Game starts '+fmt(pacing.frameStartMs?.mean)+' / '+fmt(pacing.frameStartMs?.p99),
   'Over 25 ms · browser '+pacing.rawOver25+' · game '+pacing.startsOver25,
   'Short / long pairs '+pacing.shortThenLong+' · deferred '+(pacing.deferredMs?.count??0),
   'CPU stages · mean / P99 ms',
   ...Object.entries(summary.stagesMs).map(([k,v])=>k+' '+fmt(v.mean)+' / '+fmt(v.p99)),
   'Physics · ms/step',
   ...Object.entries(summary.physicsStepMs).map(([k,v])=>k+' '+fmt(v.mean)+' / '+fmt(v.p99)),
   'Render passes · CPU ms',
   ...Object.entries(summary.passesMs).map(([k,v])=>k+' '+fmt(v.mean)+' / '+fmt(v.p99)),
   'GPU · sampled mean '+fmt(report.gpuMs?.mean)+' ms',
   ...gpu.map(([k,v])=>k+' '+fmt(v.gpuMs)),
   'Texture submissions · CPU ms',
   ...Object.entries(report.textureUploads).sort((a,b)=>b[1].cpuMs-a[1].cpuMs).map(([k,v])=>k+' ×'+v.calls+' '+fmt(v.cpuMs)),
   ...report.resources.slice(0,5).map(e=>fmt(e.ms)+' ms  '+e.path.split('/').pop())
  ].join('\n');
  status.textContent=frames.length+' frames · '+fmt(profile.fps)+' FPS · '+fmt(profile.cpuMs?.mean)+' ms CPU'+
   (overflow?' · Capture truncated':'')+(profile.invalid?' · '+profile.invalid:'');
 };
}
