import {installWebGPUDebug} from './webgpu-debug.js';
import {WebGLRenderer} from 'three';
import {WebGPURenderer} from 'three/webgpu';

const storageKey='nightshift-renderer';
const gpuErrorKey='nightshift-last-webgpu-error';
function lastGPUError(){
 try{return JSON.parse(sessionStorage.getItem(gpuErrorKey));}catch{return null;}
}
function gpuDiagnostics(renderer){
 const device=renderer.backend.device,info=device.adapterInfo;
 const adapter=info?{vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description}:null;
 const state={adapter,lastError:lastGPUError(),errorCount:0};
 function record(type,message){
  state.errorCount++;
  message=String(message).slice(0,2000);
  if(state.lastError?.type===type&&state.lastError.message===message)return;
  state.lastError={type,message,time:new Date().toISOString()};
  console.error('[WebGPU]',type,message);
  try{sessionStorage.setItem(gpuErrorKey,JSON.stringify(state.lastError));}catch{}
 }
 device.addEventListener('uncapturederror',event=>record(event.error?.constructor?.name??'GPUError',event.error?.message));
 renderer.webgpuDiagnostics=state;
 return record;
}
export function preferredRenderer(){
 let saved;
 try{saved=localStorage.getItem(storageKey);}catch{}
 const mode=new URLSearchParams(location.search).get('renderer')??saved;
 return mode==='webgpu'?'webgpu':'webgl';
}
export function saveRenderer(mode){
 try{localStorage.setItem(storageKey,mode);}catch{}
}
export function rendererAPI(renderer){return renderer.isWebGPURenderer?'WebGPU':'WebGL 2';}
export async function createGameRenderer(mode=preferredRenderer()){
 const options={antialias:false,alpha:false,powerPreference:'high-performance'};
 if(mode==='webgpu'&&globalThis.navigator?.gpu){
  let renderer;
  try{
   renderer=new WebGPURenderer(options);
   await renderer.init();
   if(renderer.backend.isWebGPUBackend){
    installWebGPUDebug(renderer);
    const record=gpuDiagnostics(renderer);
    // A native adapter can disappear after initialization, for example when
    // the browser resets its GPU process. Reload once on the reference API.
    const onLost=renderer.onDeviceLost.bind(renderer);
    renderer.onDeviceLost=info=>{
     onLost(info);
     if(info.reason==='destroyed')return;
     record('device lost',info.message);
     const url=new URL(location.href);
     url.searchParams.set('renderer','webgl');url.searchParams.set('rendererFallback','1');
     location.replace(url.href);
    };
    return renderer;
   }
  }catch(error){console.warn('WebGPU initialization failed:',error);}
  try{renderer?.dispose();}catch{}
 }
 const renderer=new WebGLRenderer(options);
 renderer.webgpuFallback=mode==='webgpu';
 const error=lastGPUError();
 if(error)renderer.webgpuDiagnostics={adapter:null,lastError:error,errorCount:0};
 return renderer;
}
