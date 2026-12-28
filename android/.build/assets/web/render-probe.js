import {GPUTimer} from 'three/webgpu';
import * as T from 'three';
// One timer query at a time; never nest with the frame HUD/capture timer.
export function createRenderProbe(renderer,scene){
 const timer=renderer.isWebGPURenderer&&renderer.backend.hasTimestamp?new GPUTimer(renderer):null;
 const gl=renderer.isWebGPURenderer?null:renderer.getContext?.(),ext=gl?.getExtension('EXT_disjoint_timer_query_webgl2');
 const modes=['baseline','unlit','lowpoly','noShadows','noDamage','noPointLights'];
 let mode='baseline',active=false,frame=0,pending=[],stats={},last=null,intervals=[],sample=false;
 const basic=new WeakMap(),box=new T.BoxGeometry(1,1,1),boxMat=new T.MeshBasicMaterial({color:0x888888});
 function collect(){if(!ext||gl.isContextLost())return;if(gl.getParameter(ext.GPU_DISJOINT_EXT)){for(const p of pending)gl.deleteQuery(p.q);pending=[];return;}pending=pending.filter(p=>{if(!gl.getQueryParameter(p.q,gl.QUERY_RESULT_AVAILABLE))return true;const s=stats[p.name];if(s){s.gpu+=gl.getQueryParameter(p.q,gl.QUERY_RESULT)/1e6;s.gpuN++;}gl.deleteQuery(p.q);return false;});}
 function pass(name,fn){
  if(!active)return fn();
  const s=stats[name]??={cpu:0,n:0,gpu:0,gpuN:0,pending:false};
  const measure=sample&&timer&&!s.pending;
  let q=null;
  const start=performance.now();
  if(measure)timer.begin();
  if(sample&&ext&&pending.length<64&&!gl.isContextLost()){
   q=gl.createQuery();if(q)gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
  }
  try{return fn();}finally{
   if(measure){
    s.pending=true;
    timer.end().then(result=>{
     s.pending=false;
     if(result){s.gpu+=result.delta;s.gpuN++;}
    },()=>{s.pending=false;});
   }
   if(q){gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push({q,name});}
   s.cpu+=performance.now()-start;s.n++;
  }
 }
 function draw(roots,fn){if(!active)return fn();collect();sample=frame++%8===0;const now=performance.now();if(last!==null)intervals.push(now-last);last=now;const undo=[];try{
 if(mode==='unlit')scene.traverseVisible(o=>{if(!o.isMesh||o.material==null)return;const old=o.material;const convert=m=>{if(!m||m.isShaderMaterial||m.isRawShaderMaterial)return m;let b=basic.get(m);if(!b){b=new T.MeshBasicMaterial({color:m.color??0xffffff,map:m.map??null,alphaMap:m.alphaMap??null,alphaTest:m.alphaTest,transparent:m.transparent,opacity:m.opacity,side:m.side,depthWrite:m.depthWrite,depthTest:m.depthTest,vertexColors:m.vertexColors});basic.set(m,b);}return b;};o.material=Array.isArray(old)?old.map(convert):convert(old);undo.push(()=>o.material=old);});
 if(mode==='lowpoly')for(const root of roots){if(!root?.visible)continue;const bounds=new T.Box3().setFromObject(root);if(bounds.isEmpty())continue;const proxy=new T.Mesh(box,boxMat);bounds.getCenter(proxy.position);bounds.getSize(proxy.scale);proxy.layers.set(1);proxy.castShadow=true;scene.add(proxy);root.visible=false;undo.push(()=>{root.visible=true;scene.remove(proxy);});}
 if(mode==='noShadows'){const old=renderer.shadowMap.enabled;renderer.shadowMap.enabled=false;undo.push(()=>renderer.shadowMap.enabled=old);}
 if(mode==='noPointLights')scene.traverseVisible(o=>{if(o.isPointLight){o.visible=false;undo.push(()=>o.visible=true);}});
 if(mode==='noDamage')scene.traverseVisible(o=>{if(o.isMesh)for(const m of [o.material].flat()){const u=m?.userData?.probeScars;if(u&&!u.disabled){u.disabled=true;undo.push(()=>u.disabled=false);}}});
 return fn();}finally{for(let i=undo.length-1;i>=0;i--)undo[i]();}}
 function stop(){collect();active=false;for(const p of pending)gl.deleteQuery(p.q);pending=[];const mean=intervals.reduce((a,b)=>a+b,0)/Math.max(1,intervals.length);return {mode,frames:intervals.length,fps:mean?1000/mean:null,frameMs:mean,gpuSupported:!!(ext||timer),passes:Object.fromEntries(Object.entries(stats).map(([k,s])=>[k,{cpuMs:s.cpu/s.n,gpuMs:s.gpuN?s.gpu/s.gpuN:null,gpuSamples:s.gpuN}]))};}
 return {get active(){return active;},get bypassBatch(){return active&&(mode==='unlit'||mode==='lowpoly');},get noShadows(){return active&&mode==='noShadows';},modes,pass,draw,stop,start(next='baseline'){if(!modes.includes(next))throw Error('Unknown mode');if(active)stop();mode=next;active=true;frame=0;stats={};last=null;intervals=[];}};
}
