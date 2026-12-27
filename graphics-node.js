import * as T from 'three';
import {QuadMesh} from 'three/webgpu';
import {SceneAA} from './scene-aa.js?v=20261226b';
import {RoadBloom} from './bloom.js';
import {RoadOptics,LOOKS} from './optics.js?v=20261226b';
import {outputNodeMaterial,displayNodeMaterial} from './postprocess-materials.js';

export function createNodeGraphics(renderer,scene,camera){
 // The final graph already encodes ACES and sRGB; disable automatic output conversion.
 renderer.outputColorSpace=T.LinearSRGBColorSpace;
 renderer.toneMapping=T.NoToneMapping;
 const target=(type)=>new T.RenderTarget(1,1,{type,depthBuffer:false});
 const beauty=target(T.HalfFloatType);beauty.depthBuffer=true;
 const optical=target(T.HalfFloatType),display=target(T.UnsignedByteType);
 const optics=new RoadOptics(renderer,scene,camera,true);optics.enabled=false;
 const aa=new SceneAA(renderer,scene,camera,true,optics);
 const output=outputNodeMaterial(beauty.texture),palette=displayNodeMaterial(display.texture,beauty.texture);
 const bloom=new RoadBloom(output,true,true),quad=new QuadMesh(output);
 let hdr=true,style=1,lookIndex=0,resolutionScale=1,bloomMode='auto',resolutionMode='legacy',renderWidth=1,renderHeight=1;
 const fogDensity=scene.fog?.density||.006;
 function updateScaling(){
  const all=aa.cars==='fxaa'&&aa.world==='fxaa';
  palette.uniforms.fxaaScope.value=all?1:aa.cars==='fxaa'?2:aa.world==='fxaa'?3:0;
  renderer.domElement.style.imageRendering=style===0||aa.cars!=='off'||aa.world!=='off'?'auto':'pixelated';
 }
 function resize(){
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight),limit=style===0?1000:style===2?900:650;
  const ratio=resolutionScale*(resolutionMode==='native'?Math.min(2,Math.max(1,globalThis.devicePixelRatio||1)):Math.min(1,limit/h)),width=Math.max(1,Math.floor(w*ratio)),height=Math.max(1,Math.floor(h*ratio));
  renderWidth=width;renderHeight=height;renderer.setSize(width,height,false);renderer.domElement.style.width=renderer.domElement.style.height='100%';
  for(const t of [beauty,optical,display])t.setSize(width,height);
  aa.setSize(width,height);optics.setSize(width,height);bloom.setSize(width,height);
  palette.uniforms.resolution.value.set(1/width,1/height);
  camera.aspect=w/h;camera.updateProjectionMatrix();updateScaling();
 }
 function setLook(i){
  lookIndex=Number.isInteger(i)&&i>=0&&i<LOOKS.length?i:0;
  const l=LOOKS[lookIndex];optics.look=l;optics.enabled=lookIndex!==0;aa.reset();bloom.strength=l.bloom;
  output.uniforms.toneMappingExposure.value=l.exposure;if(scene.fog)scene.fog.density=fogDensity*l.fog;
 }
 function setBloom(mode){bloomMode=mode;bloom.configure(mode==='on'||(mode==='auto'&&hdr),hdr);}
 function setHDR(mode){
  const next=mode==='auto';if(next===hdr)return true;hdr=next;
  const type=hdr?T.HalfFloatType:T.UnsignedByteType;
  aa.release();aa.type=type;
  for(const t of [beauty,optical,optics.beauty]){t.dispose();t.texture.type=type;}
  optics.invalidate();setBloom(bloomMode);return true;
 }
 function render(dt){
  const debug=renderer.webgpuDebug,run=(name,fn)=>debug?debug.run(name,fn):fn();
  const previous=renderer.getRenderTarget();
  try{
   run('SceneAA / beauty',()=>aa.render(renderer,null,beauty,dt));
   if(debug?.stage==='beauty'){
    output.uniforms.tDiffuse.value=(optics.enabled?optics.beauty:beauty).texture;
    run('beauty to canvas',()=>{quad.material=output;renderer.setRenderTarget(null);quad.render(renderer);});
    return;
   }
   let source=beauty;
   if(optics.enabled){run('optics',()=>optics.render(renderer,optical));source=optical;}
   if(bloom.enabled)run('bloom',()=>bloom.render(renderer,null,source));
   output.uniforms.tDiffuse.value=source.texture;
   const usePalette=debug?.stage!=='output'&&(style!==0||palette.uniforms.fxaaScope.value!==0);
   run('output / ACES',()=>{quad.material=output;renderer.setRenderTarget(usePalette?display:null);quad.render(renderer);});
   if(usePalette){palette.uniforms.carMask.value=aa.coverage||beauty.texture;run('display / palette',()=>{quad.material=palette;renderer.setRenderTarget(null);quad.render(renderer);});}
  }finally{renderer.setRenderTarget(previous);}
 }
 return {resize,render,setLook,setHDR,setBloom,supportsHDR:true,
  setStyle(s){style=Number(s);palette.uniforms.amount.value=style===0?0:style===2?.55:1;aa.reset();resize();},
  setAA(cars,world=cars){aa.setModes(cars,world);updateScaling();},
  setResolution(scale){resolutionScale=scale;aa.reset();resize();},
  supportsVehicleAO:false,setVehicleAO(){},setVehicles(roots){aa.classify(roots);},resetAA(){aa.reset();},
  cycleLook(){setLook((lookIndex+1)%LOOKS.length);},setFocus(p,dt){optics.setFocus(p,dt);},
  setResolutionMode(mode){resolutionMode=mode==='native'?'native':'legacy';aa.reset();resize();},
  get aaOptions(){return aa.options;},get lookIndex(){return lookIndex;},
  get info(){return {look:LOOKS[lookIndex].name,focus:optics.focus,depth:optics.enabled,fallback:false,hdr,bloom:bloom.enabled,resolutionScale,resolutionMode,renderWidth,renderHeight,aa:aa.cars===aa.world?aa.cars:'mixed',cars:aa.cars,world:aa.world,history:aa.frames};}
 };
}
