import {createVolumeRenderer} from './volume-render.js?v=volume-half1';
import {createSpeedMotion} from './speed-motion.js';
import {createHiZ} from './hiz-depth.js';
import {createForestAO} from './forest-ao.js';
import {renderSize} from './render-resolution.js';
import {createVehicleAO} from './vehicle-ao.js?v=wg1';
import * as T from 'three';
import {QuadMesh} from 'three/webgpu';
import {SceneAA} from './scene-aa.js?v=vfx1';
import {RoadBloom} from './bloom.js?v=wg1';
import {RoadOptics,LOOKS} from './optics.js?v=wg1';
import {outputNodeMaterial,displayNodeMaterial} from './postprocess-materials.js?v=volume-half1';

export function createNodeGraphics(renderer,scene,camera,setWorldStyle){
 // The final graph already encodes ACES and sRGB; disable automatic output conversion.
 renderer.outputColorSpace=T.LinearSRGBColorSpace;
 renderer.toneMapping=T.NoToneMapping;
 const target=(type)=>new T.RenderTarget(1,1,{type,depthBuffer:false});
 const beauty=target(T.HalfFloatType);beauty.depthBuffer=true;beauty.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
 const optical=target(T.HalfFloatType),display=target(T.UnsignedByteType);
 const optics=new RoadOptics(renderer,scene,camera,true);optics.enabled=false;
 const aa=new SceneAA(renderer,scene,camera,true,optics);
 const hiz=new URLSearchParams(location.search).get('hiz')==='1'?createHiZ(renderer):null;
 let hizActive=false;
 const volume=scene.userData.volumePreview,volumePass=volume?createVolumeRenderer(renderer,volume):null,motion=createSpeedMotion();
 const baked=!!scene.userData.valeBake;
 let ssrRequested=false,ssrActive=false,worldAOActive=false,ssrDepth=null;
 const ao=baked?null:createVehicleAO(renderer,scene,camera),worldAO=baked?null:createForestAO(renderer,camera);
 const aoPlaceholder=ao?.texture??beauty.texture;
 let output=outputNodeMaterial(beauty.texture,1.13,beauty.texture,aoPlaceholder,true,null,null,volume),palette=displayNodeMaterial(display.texture,beauty.texture,true);
 output.uniforms.forestGrade.value=scene.userData.forestMap?1:0;
 const bloom=new RoadBloom(output,true,true),quad=new QuadMesh(output);
 let hdr=true,style=0,lookIndex=0,resolutionScale=1,bloomMode='auto',resolutionMode='legacy',renderWidth=0,renderHeight=0;
 const fogDensity=scene.fog?.density||.006;
 let sharpness=0;
 function setSharpness(value){
  sharpness=T.MathUtils.clamp(value,0,1);
  output.uniforms.sharpness.value=style===0?sharpness:0;
 }
 function updateScaling(){
  setSharpness(sharpness);
  const all=aa.cars==='fxaa'&&aa.world==='fxaa';
  palette.uniforms.fxaaScope.value=all?1:aa.cars==='fxaa'?2:aa.world==='fxaa'?3:0;
  renderer.domElement.style.imageRendering=style===0||aa.cars!=='off'||aa.world!=='off'?'auto':'pixelated';
 }
 function resize(){
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
  const [width,height]=renderSize(w,h,style,resolutionScale,resolutionMode);
  if(renderWidth!==width||renderHeight!==height)renderer.setSize(width,height,false);
  renderWidth=width;renderHeight=height;renderer.domElement.style.width=renderer.domElement.style.height='100%';
  for(const t of [beauty,optical,display])t.setSize(width,height);
  aa.setSize(width,height);volumePass?.setSize(width,height);optics.setSize(width,height);bloom.setSize(width,height);ao?.setSize(width,height);worldAO?.setSize(width,height);
  palette.uniforms.resolution.value.set(1/width,1/height);
  camera.aspect=w/h;camera.updateProjectionMatrix();updateScaling();
 }
 function setLook(i){
  lookIndex=style!==0&&Number.isInteger(i)&&i>=0&&i<LOOKS.length?i:0;
  const l=LOOKS[lookIndex];optics.look=l;optics.enabled=lookIndex!==0;aa.reset();bloom.strength=l.bloom;
  output.uniforms.toneMappingExposure.value=l.exposure;if(scene.fog&&!scene.userData.forestMap)scene.fog.density=fogDensity*l.fog;
 }
 function setBloom(mode){bloomMode=mode;bloom.configure(mode==='on'||(mode==='auto'&&hdr),hdr);}
 // Match the WebGL buffer API. Alpha is required for split AA and motion history.
 let packedRequested=false,packedActive=false;
 const packedSupported=renderer.hasFeature('rg11b10ufloat-renderable');
 function syncBuffers(){
  const active=packedRequested&&packedSupported&&hdr&&aa.fast&&!optics.enabled;
  if(active===packedActive)return;
  packedActive=active;
  beauty.dispose();
  // RGBFormat makes r188 emit vec3 in WGSL, dropping the source alpha
  // needed by glass and beams. Keep vec4 output and pack only the storage.
  beauty.texture.internalFormat=active?'rg11b10ufloat':null;
  beauty.texture.type=active?T.UnsignedInt101111Type:hdr?T.HalfFloatType:T.UnsignedByteType;
  bloom.setPacked(active);
 }
 function bufferInfo(){
  return {packedRequested,packedSupported,packedActive,inlineActive:style!==0&&!palette.uniforms.fxaaScope.value,
   beautyFormat:packedActive?'R11F_G11F_B10F':hdr?'RGBA16F':'RGBA8'};
 }
 function setBuffers({packed=packedRequested}={}){
  packedRequested=!!packed;syncBuffers();return bufferInfo();
 }
 function setHDR(mode){
  const next=mode==='auto';if(next===hdr)return true;hdr=next;
  syncBuffers();
  const type=hdr?T.HalfFloatType:T.UnsignedByteType;
  aa.release();aa.type=type;
  if(!packedActive){beauty.dispose();beauty.texture.type=type;}
  for(const t of [optical,optics.beauty]){t.dispose();t.texture.type=type;}
  optics.invalidate();setBloom(bloomMode);return true;
 }
 function render(dt){
  ssrActive=!baked&&ssrRequested&&(aa.fast||aa.directMSAA)&&!optics.enabled&&!packedRequested&&!!scene.userData.forestSurface?.wet&&style===0;
  scene.userData.forestSurface?.mask(ssrActive);
  syncBuffers();
  const debug=renderer.webgpuDebug,probe=renderer.renderProbe;
  const run=(name,fn)=>{
   const draw=probe?.active?()=>probe.pass(name,fn):fn;
   return debug?debug.run(name,draw):draw();
  };
  const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
  try{
   const shareDepth=!!volume||motion.needsDepth||!baked&&(ssrActive||worldAO.enabled||ao.enabled&&!aa.jittered);
   const sceneTarget=run('SceneAA / beauty',()=>aa.render(renderer,null,beauty,dt,shareDepth));
   hizActive=false;
   if(hiz&&aa.fast&&!aa.jittered&&!optics.enabled){
    hizActive=run('Hi-Z / depth pyramid',()=>hiz.render(sceneTarget));
   }else hiz?.release();
   const nextDepth=sceneTarget.depthTexture;
   if(ssrDepth!==nextDepth){
    ssrDepth=nextDepth;
    const old=output;output=outputNodeMaterial(beauty.texture,1.13,beauty.texture,aoPlaceholder,style===0,old.uniforms,ssrDepth,volume);old.dispose();
   }
   motion.update(camera,dt,output.uniforms,nextDepth);if(volume)run('volumetric half resolution',()=>volumePass.render(camera,nextDepth,output.uniforms,dt));
   const ssr=output.uniforms;ssr.ssrEnabled.value=ssrActive;
   if(ssrActive){ssr.ssrProjection.value.copy(camera.projectionMatrix);ssr.ssrInvProjection.value.copy(camera.projectionMatrixInverse);ssr.ssrNormal.value.set(0,1,0).transformDirection(camera.matrixWorldInverse);}
   let source=sceneTarget;
   if(debug?.stage==='beauty'){
    output.uniforms.tDiffuse.value=source.texture;output.uniforms.useAO.value=false;output.uniforms.inlinePalette.value=0;
    run('beauty to canvas',()=>{quad.material=output;renderer.setRenderTarget(null);quad.render(renderer);});
    return;
   }
   if(optics.enabled){run('optics',()=>optics.render(renderer,optical));source=optical;}
   // AO measures its depth and receiver passes separately. Avoid nested timers.
   const renderAO=()=>baked?null:worldAO.enabled?worldAO.render(sceneTarget.depthTexture):ao.render(shareDepth?sceneTarget.depthTexture:null);
   const aoTexture=debug?debug.run('vehicle AO',renderAO):renderAO();
   worldAOActive=!baked&&worldAO.enabled&&!!aoTexture;
   output.uniforms.useAO.value=!!aoTexture;
   output.uniforms.vehicleAO.value=aoTexture??source.texture;
   if(bloom.enabled)run('bloom',()=>bloom.render(renderer,null,source,aoTexture));
   else output.uniforms.roadGlow.value=source.texture;
   output.uniforms.tDiffuse.value=source.texture;
   const usePalette=debug?.stage!=='output'&&palette.uniforms.fxaaScope.value!==0;
   output.uniforms.inlinePalette.value=!usePalette&&debug?.stage!=='output'?palette.uniforms.amount.value:0;
   run('output / ACES',()=>{quad.material=output;renderer.setRenderTarget(usePalette?display:null);quad.render(renderer);});
   if(usePalette){palette.uniforms.carMask.value=aa.coverage||beauty.texture;run(style===0?'FXAA':'display / palette',()=>{quad.material=palette;renderer.setRenderTarget(null);quad.render(renderer);});}
  }finally{renderer.setRenderTarget(previous,face,mip);}
 }
 function setLensMap(map,enabled){if(map)output.uniforms.lensMap.value=map;output.uniforms.lensEnabled.value=!!enabled;}
 return {resize,setForestDebug(mode){output.uniforms.forestDebug.value=mode==='ao'?1:0;},setForestQuality(q){worldAO?.setLevel(q.ao,q.aoAlgorithm);ssrRequested=!baked&&q.ssr==='on'&&q.reflections==='high';output.uniforms.forestGrade.value=q.grade==='on'?.35:0;aa.reset();},setSharpness,render,setLook,setHDR,setBloom,supportsHDR:true,setBuffers,setLensMap,
  get bufferInfo(){return bufferInfo();},
  setStyle(s){const next=Number(s),clean=next===0;if(clean!==(style===0)){
   const old=output,oldPalette=palette;
   output=outputNodeMaterial(beauty.texture,1.13,beauty.texture,aoPlaceholder,clean,old.uniforms,ssrDepth,volume);
   palette=displayNodeMaterial(display.texture,beauty.texture,clean,oldPalette.uniforms);
   old.dispose();oldPalette.dispose();
  }
  style=next;if(clean)setLook(0);setWorldStyle?.(style);palette.uniforms.amount.value=style===0?0:style===2?.55:1;aa.reset();resize();},
  setAA(cars,world=cars){aa.setModes(cars,world);updateScaling();},
  setResolution(scale,mode=resolutionMode){resolutionMode=['native','balanced','fixed'].includes(mode)?mode:'legacy';resolutionScale=scale;aa.reset();resize();},
  get temporalCars(){return aa.cars.startsWith('taa');},
  supportsVehicleAO:true,setVehicleAO(algorithm,scope){ao?.setMode(algorithm,scope);aa.reset();},
  setVehicles(roots){aa.classify(roots);ao?.setVehicles(roots);},resetAA(){aa.reset();motion.reset();},setSpeedEffect:(speed,active)=>motion.set(speed,active),
  cycleLook(){if(style!==0)setLook((lookIndex+1)%LOOKS.length);},setFocus(p,dt){optics.setFocus(p,dt);},
  setResolutionMode(mode){resolutionMode=['native','balanced','fixed'].includes(mode)?mode:'legacy';aa.reset();resize();},
  get aaOptions(){return aa.options;},get lookIndex(){return lookIndex;},
  get info(){return {ssrRequested,ssrActive,worldAOActive,hizActive,hizLevels:hizActive?hiz.count:0,clean:style===0,worldAO:worldAO?.level??'off',worldAOAlgorithm:worldAO?.algorithm??'off',worldAODimensions:worldAO?.dimensions??[0,0],vehicleAO:!!ao?.enabled&&!worldAO?.enabled,inlinePalette:output.uniforms.inlinePalette.value>0,look:style===0?'Clean 3D':LOOKS[lookIndex].name,focus:optics.focus,depth:optics.enabled,fallback:false,hdr,bloom:bloom.enabled,resolutionScale,resolutionMode,renderWidth,renderHeight,sharpness:output.uniforms.sharpness.value,speedBlur:output.uniforms.speedBlur.value,directMSAA:aa.directMSAA,aa:aa.cars===aa.world?aa.cars:'mixed',cars:aa.cars,world:aa.world,history:aa.frames};}
 };
}
