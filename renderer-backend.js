import {installWebGPUDebug} from './webgpu-debug.js';
import {WebGLRenderer} from 'three';
import {WebGPURenderer} from 'three/webgpu';

// Keep the reference renderer available for deterministic comparisons.
export async function createGameRenderer(mode=new URLSearchParams(location.search).get('renderer')){
 const options={antialias:false,powerPreference:'high-performance'};
 if(mode==='webgpu'){
  const renderer=new WebGPURenderer(options);
  await renderer.init();
  if(!renderer.backend.isWebGPUBackend){
   renderer.dispose();
   throw Error('Native WebGPU unavailable; use ?renderer=webgl');
  }
  installWebGPUDebug(renderer);
  return renderer;
 }
 return new WebGLRenderer(options);
}
