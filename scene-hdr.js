import * as T from 'three';
import {CubeRenderTarget} from 'three/webgpu';

// Capture the loaded world before any vehicle or contact shadow is created.
// Keep linear radiance (including values above 1) for the material's PMREM.
export function captureSceneHDR(renderer,scene,position,size=512){
 if(!renderer.isWebGPURenderer&&!renderer.extensions.has('EXT_color_buffer_float'))throw Error('Half-float HDR render targets unavailable');
 const Target=renderer.isWebGPURenderer?CubeRenderTarget:T.WebGLCubeRenderTarget;
 const target=new Target(size,{type:T.HalfFloatType,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,generateMipmaps:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:true});
 const probe=new T.CubeCamera(.15,850,target);
 probe.position.copy(position);probe.updateMatrixWorld(true);
 const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace?.()??0,mip=renderer.getActiveMipmapLevel?.()??0;
 const tone=renderer.toneMapping,exposure=renderer.toneMappingExposure,auto=renderer.autoClear;
 try{
  renderer.toneMapping=T.NoToneMapping;renderer.toneMappingExposure=1;renderer.autoClear=true;
  probe.update(renderer,scene);
  target.texture.name='Nightshift startup scene HDR';
  target.texture.needsPMREMUpdate=true;
  return target;
 }catch(error){target.dispose();throw error;}
 finally{renderer.toneMapping=tone;renderer.toneMappingExposure=exposure;renderer.autoClear=auto;renderer.setRenderTarget(previous,face,mip);}
}
