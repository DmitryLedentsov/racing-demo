import {GPUTimer} from 'three/webgpu';

// r188 resolves timestamp queries asynchronously on the renderer's next frame.
// Ignore late results if the HUD or capture has since been reset.
function nodeTimer(renderer,stride){
 if(!renderer.backend.hasTimestamp)return null;
 const timer=new GPUTimer(renderer);
 let pending=null,frame=0,sum=0,count=0;
 return {
  reset(){pending=null;frame=sum=count=0;},
  begin(){
   if(frame++%stride!==0||pending)return false;
   timer.begin();return true;
  },
  end(){
   const result=pending=timer.end();
   result.then(sample=>{
    if(pending!==result)return;
    pending=null;
    if(sample){sum+=sample.delta;count++;}
   },()=>{if(pending===result)pending=null;});
  },
  average(){const value=count?sum/count:null;sum=count=0;return value;}
 };
}

// Keep at most one query pending. Never wait for the GPU.
export function gpuTimer(renderer,stride=6){
 if(renderer?.isWebGPURenderer)return nodeTimer(renderer,stride);
 const gl=renderer?.getContext?.()??renderer;
 const ext=gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
 if(!ext)return null;
 let pending=null,frame=0,sum=0,count=0;
 function reset(){
  if(pending)gl.deleteQuery(pending);
  pending=null;sum=count=frame=0;
 }
 return {
  reset,
  begin(){
   if(frame++%stride!==0||gl.isContextLost())return false;
   if(pending){
    const ready=gl.getQueryParameter(pending,gl.QUERY_RESULT_AVAILABLE);
    if(gl.getParameter(ext.GPU_DISJOINT_EXT))reset();
    else if(!ready)return false;
    else{
     sum+=gl.getQueryParameter(pending,gl.QUERY_RESULT)/1e6;
     count++;
     gl.deleteQuery(pending);
    }
   }
   pending=gl.createQuery();
   if(!pending)return false;
   gl.beginQuery(ext.TIME_ELAPSED_EXT,pending);
   return true;
  },
  end(){gl.endQuery(ext.TIME_ELAPSED_EXT);},
  average(){
   const value=count?sum/count:null;
   sum=count=0;
   return value;
  }
 };
}

