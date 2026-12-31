import {gpuTimer} from './gpu-timer.js';
import * as T from 'three';
// One timer query at a time; never nest with the frame HUD/capture timer.
export function createRenderProbe(renderer,scene){
 const modes=['baseline','unlit','lowpoly','noShadows','noDamage','noPointLights'];
 let mode='baseline',active=false,profiling=false,frame=0,stats={},last=null,elapsed=0;
 let whole=null,measuring=false,sample=false,current=null;
 const basic=new WeakMap(),box=new T.BoxGeometry(1,1,1),boxMat=new T.MeshBasicMaterial({color:0x888888});
 // Whole-frame and per-pass queries occupy different frames. Every timer
 // has at most one outstanding query and discards late results after reset.
 function beginFrame(){
  current={};
  sample=frame++%6===3;
  measuring=whole?.begin()??false;
 }
 function endFrame(){
  if(measuring)whole.end();
  const result={cpu:current,gpuMs:whole?.average()??null};
  current=null;
  return result;
 }
 function pass(name,fn,gpuWork=true){
  if(!current)return fn();
  const s=stats[name]??={cpu:0,n:0,max:0,gpu:0,gpuN:0,timer:gpuWork?gpuTimer(renderer,1):null};
  const timed=sample&&!measuring&&s.timer?.begin();
  const start=performance.now();
  try{return fn();}finally{
   const ms=performance.now()-start;
   if(timed)s.timer.end();
   const gpu=s.timer?.average();
   if(gpu!=null){s.gpu+=gpu;s.gpuN++;}
   current[name]=(current[name]??0)+ms;
   s.cpu+=ms;s.n++;s.max=Math.max(s.max,ms);
  }
 }
 function report(){
  return Object.fromEntries(Object.entries(stats).map(([k,s])=>[k,{
   count:s.n,cpuMs:s.cpu/s.n,maxCpuMs:s.max,gpuMs:s.gpuN?s.gpu/s.gpuN:null,gpuSamples:s.gpuN
  }]).sort((a,b)=>b[1].cpuMs-a[1].cpuMs));
 }
 function reset(){
  whole?.reset();
  for(const s of Object.values(stats))s.timer?.reset();
  frame=elapsed=0;last=current=null;stats={};whole=profiling||active?gpuTimer(renderer):null;
 }
 function draw(roots,fn){
 if(!active)return fn();
 beginFrame();
 const now=performance.now();if(last!==null)elapsed+=now-last;last=now;
 const undo=[];try{
 if(mode==='unlit')scene.traverseVisible(o=>{if(!o.isMesh||o.material==null)return;const old=o.material;const convert=m=>{if(!m||m.isShaderMaterial||m.isRawShaderMaterial)return m;let b=basic.get(m);if(!b){b=new T.MeshBasicMaterial({color:m.color??0xffffff,map:m.map??null,alphaMap:m.alphaMap??null,alphaTest:m.alphaTest,transparent:m.transparent,opacity:m.opacity,side:m.side,depthWrite:m.depthWrite,depthTest:m.depthTest,vertexColors:m.vertexColors});basic.set(m,b);}return b;};o.material=Array.isArray(old)?old.map(convert):convert(old);undo.push(()=>o.material=old);});
 if(mode==='lowpoly')for(const root of roots){if(!root?.visible)continue;const bounds=new T.Box3().setFromObject(root);if(bounds.isEmpty())continue;const proxy=new T.Mesh(box,boxMat);bounds.getCenter(proxy.position);bounds.getSize(proxy.scale);proxy.layers.set(1);proxy.castShadow=true;scene.add(proxy);root.visible=false;undo.push(()=>{root.visible=true;scene.remove(proxy);});}
 if(mode==='noShadows'){const old=renderer.shadowMap.enabled;renderer.shadowMap.enabled=false;undo.push(()=>renderer.shadowMap.enabled=old);}
 if(mode==='noPointLights')scene.traverseVisible(o=>{if(o.isPointLight){o.visible=false;undo.push(()=>o.visible=true);}});
 if(mode==='noDamage')scene.traverseVisible(o=>{if(o.isMesh)for(const m of [o.material].flat()){const u=m?.userData?.probeScars;if(u&&!u.disabled){u.disabled=true;undo.push(()=>u.disabled=false);}}});
 return fn();}finally{endFrame();for(let i=undo.length-1;i>=0;i--)undo[i]();}}
 function stop(){
  const frames=Math.max(0,frame-1),mean=frames?elapsed/frames:0;
  const result={mode,frames,fps:mean?1000/mean:null,frameMs:mean,gpuSupported:!!whole,passes:report()};
  active=false;reset();return result;
 }
 return {
  get active(){return active;},get enabled(){return active||profiling;},get gpuSupported(){return !!whole;},
  get bypassBatch(){return active&&(mode==='unlit'||mode==='lowpoly');},
  get noShadows(){return active&&mode==='noShadows';},
  modes,pass,draw,stop,beginFrame,endFrame,report,
  profile(on){profiling=on;reset();},
  start(next='baseline'){
   if(!modes.includes(next))throw Error('Unknown mode');
   if(profiling)throw Error('Stop profiling first');
   mode=next;active=true;reset();
  }
 };
}
