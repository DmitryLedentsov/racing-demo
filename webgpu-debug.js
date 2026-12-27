// Opt-in diagnostics: ?renderer=webgpu&gpuDebug=1[&gpuStage=raw|beauty|output]
export function installWebGPUDebug(renderer){
 const params=new URLSearchParams(location.search);
 if(!params.has('gpuDebug'))return;
 const device=renderer.backend.device, seen=new Set(), errors=[];
 const debug={stage:params.get('gpuStage')||'full',last:'init',frames:0,errors,
  report(stage,error){
   const message=error?.message||String(error),key=stage+': '+message;
   if(seen.has(key))return;seen.add(key);errors.push({stage,message});
   console.error('[GPU DEBUG]',stage,message,error);
  },
  run(stage,fn){
   this.last=stage;
   // Scope only the first two frames to avoid continuous GPU diagnostic overhead.
   const scoped=this.frames<2;
   if(scoped)for(const type of ['validation','out-of-memory','internal'])device.pushErrorScope(type);
   try{return fn();}catch(error){this.report(stage,error);throw error;}
   finally{if(scoped)for(const type of ['internal','out-of-memory','validation'])device.popErrorScope().then(error=>{if(error)this.report(stage+' / '+type,error);}).catch(error=>this.report(stage+' / scope',error));}
  }
 };
 renderer.webgpuDebug=debug;window.webgpuDebug=debug;
 device.addEventListener('uncapturederror',e=>debug.report('uncaptured (last CPU stage: '+debug.last+')',e.error));
 device.lost.then(info=>debug.report('device lost',info.reason+': '+info.message));
 window.addEventListener('error',e=>debug.report('window error / '+debug.last,e.error||e.message));
 window.addEventListener('unhandledrejection',e=>debug.report('unhandled rejection / '+debug.last,e.reason));
 console.info('[GPU DEBUG] enabled',debug.stage,[...device.features]);
}
