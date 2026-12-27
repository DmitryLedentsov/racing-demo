import * as T from 'three';
import {createNodeGraphics} from './graphics-node.js?v=gpudiag1';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {SceneAA,aaOptions} from './scene-aa.js?v=20261226b';
import {RoadBloom} from './bloom.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
export {outputNodeMaterial,displayNodeMaterial} from './postprocess-materials.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoadOptics,LOOKS} from './optics.js?v=20261226b';
// Inspired by TLS retro_studies: alter diffuse illumination and output palette,
// but preserve shadow attenuation, specular lighting and geometric detail.
export function pixelMaterial(m,strength=.19){
 const old=m.onBeforeCompile; m.onBeforeCompile=function(s,r){old.call(this,s,r);
 const name=m.isMeshLambertMaterial?'lights_lambert_pars_fragment':'lights_physical_pars_fragment';
 const chunk=T.ShaderChunk[name], needle='reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
 if(!chunk.includes(needle))return;
 s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nfloat nsB2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}\nfloat nsB4(vec2 p){p=mod(floor(p),4.);return (4.*nsB2(mod(p,2.))+nsB2(floor(p*.5))+.5)/16.;}\n');
 // Rough, non-metallic scenery: approximate the broad highlight at unit
 // roughness without constructing a half-vector or evaluating full GGX.
 const light=m.isMeshLambertMaterial?chunk
  .replace('float dotNL =','if(!directLight.visible)return; float dotNL =')
  .replace(needle,needle+`
   float nv=saturate(dot(geometryNormal,geometryViewDir));
   reflectedLight.directDiffuse+=irradiance*(.0064/max(.08,dotNL+nv));
  `):chunk;
 if(m.isMeshLambertMaterial&&m.emissiveMap&&m.map===m.emissiveMap){
  s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>','totalEmissiveRadiance *= sampledDiffuseColor.rgb;');
 }
 s.fragmentShader=s.fragmentShader.replace('#include <'+name+'>',light.replace(needle,'reflectedLight.directDiffuse += mix(irradiance,irradiance * (0.65+0.7*step(nsB4(gl_FragCoord.xy),clamp(dotNL,0.,1.))),'+strength.toFixed(3)+') * BRDF_Lambert( material.diffuseColor );'));
 };m.customProgramCacheKey=()=> 'nightshift-pixel-'+strength;return m;
}
export function createGraphics(renderer,scene,camera){
 if(renderer.isWebGPURenderer)return createNodeGraphics(renderer,scene,camera);
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.13;
 const supportsHDR=renderer.extensions.has('EXT_color_buffer_float');
 let hdr=supportsHDR,resolutionScale=1,bloomMode='auto';
 const composer=new EffectComposer(renderer,new T.WebGLRenderTarget(1,1,{type:hdr?T.HalfFloatType:T.UnsignedByteType}));
 const optics=new RoadOptics(renderer,scene,camera);optics.enabled=false;
 const aa=new SceneAA(renderer,scene,camera,hdr,optics);
 composer.addPass(aa);composer.addPass(optics);
 const output=new OutputPass(),bloom=new RoadBloom(output,hdr);
 composer.addPass(bloom);composer.addPass(output);
 // FXAA needs display-space contrast. Run it after OutputPass, before grain
 // and quantization, in the existing final pass to avoid another framebuffer.
 const palette=new ShaderPass({
  name:'NightshiftDisplay',
  uniforms:{...FXAAShader.uniforms,amount:{value:1},fxaaScope:{value:1},carMask:{value:null}},
  vertexShader:FXAAShader.vertexShader,
  fragmentShader:`
 #define main fxaaMain
 ${FXAAShader.fragmentShader}
 #undef main
 uniform float amount;
 uniform int fxaaScope;
 uniform sampler2D carMask;
 float b2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}
 float b4(vec2 p){p=mod(floor(p),4.);return (4.*b2(mod(p,2.))+b2(floor(p*.5))+.5)/16.;}
 float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
 void main(){
 bool filterPixel=fxaaScope==1;
 if(fxaaScope>=2){
  // Include the outside half of vehicle edges in the car mask.
  vec2 dx=vec2(resolution.x,0.),dy=vec2(0.,resolution.y);
  float mask=texture2D(carMask,vUv).a;
  mask=max(mask,max(texture2D(carMask,vUv+dx).a,texture2D(carMask,vUv-dx).a));
  mask=max(mask,max(texture2D(carMask,vUv+dy).a,texture2D(carMask,vUv-dy).a));
  filterPixel=(mask>.01)==(fxaaScope==2);
 }
 if(filterPixel)fxaaMain();else gl_FragColor=texture2D(tDiffuse,vUv);
 if(amount==0.)return;
 vec3 c=gl_FragColor.rgb;
 float l=dot(c,vec3(.2126,.7152,.0722));
 float noise=(hash(floor(gl_FragCoord.xy))-.5)*(.008+.025*(1.-smoothstep(.15,.82,l)));
 float threshold=b4(gl_FragCoord.xy);vec3 quant=floor(clamp(c+noise,0.,1.)*63.+threshold)/63.;
 vec2 p=(vUv-.5)*vec2(1.,.8);float vignette=1.-.24*smoothstep(.22,.72,length(p));
 gl_FragColor=vec4(mix(c,quant,amount*.78)*mix(1.,vignette,amount),1.);}`});
 palette.material.onBeforeRender=()=>{palette.uniforms.carMask.value=aa.coverage;};
 palette.material.toneMapped=false;composer.addPass(palette);
 let style=1,lookIndex=0,fallback=false;const fogDensity=scene.fog?.density||.006;function setLook(i){lookIndex=Number.isInteger(i)&&i>=0&&i<LOOKS.length?i:0;const l=LOOKS[lookIndex];optics.look=l;optics.enabled=lookIndex!==0;aa.reset();bloom.strength=l.bloom;renderer.toneMappingExposure=l.exposure;if(scene.fog)scene.fog.density=fogDensity*l.fog;fallback=false;}
 function updateScaling(){
  const all=aa.cars==='fxaa'&&aa.world==='fxaa';
  palette.uniforms.fxaaScope.value=all?1:aa.cars==='fxaa'?2:aa.world==='fxaa'?3:0;
  palette.enabled=style!==0||palette.uniforms.fxaaScope.value!==0;
  renderer.domElement.style.imageRendering=style===0||aa.cars!=='off'||aa.world!=='off'?'auto':'pixelated';
 }
 function resize(){
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
  const target=style===0?1000:style===2?900:650,ratio=resolutionScale*Math.min(1,target/h);
  const width=Math.max(1,Math.floor(w*ratio)),height=Math.max(1,Math.floor(h*ratio));
  renderer.setSize(width,height,false);
  renderer.domElement.style.width=renderer.domElement.style.height='100%';
  composer.setSize(width,height);
  palette.uniforms.resolution.value.set(1/width,1/height);
  camera.aspect=w/h;camera.updateProjectionMatrix();updateScaling();
 }
 function setAA(cars,world=cars){
  aa.setModes(cars,world);
  updateScaling();
 }
 function setStyle(s){
  style=Number(s);
  palette.uniforms.amount.value=style===0?0:style===2?.55:1;
  aa.reset();resize();
 }
 function setBloom(mode){
  bloomMode=mode;
  bloom.configure(mode==='on'||(mode==='auto'&&hdr),hdr);
 }
 function setHDR(mode){
  const next=mode==='auto'&&supportsHDR;
  if(next===hdr)return true;
  // Changing the framebuffer format must never overwrite the selected AA modes.
  const formats=aaOptions(renderer.getContext(),next);
  if([aa.cars,aa.world].some(id=>!formats.some(o=>o.id===id&&!o.disabled)))return false;
  hdr=next;
  const type=hdr?T.HalfFloatType:T.UnsignedByteType;
  aa.release();aa.type=type;aa.options=formats;
  const {width,height}=composer.renderTarget1;
  composer.reset(new T.WebGLRenderTarget(width,height,{type}));
  optics.beauty.dispose();optics.beauty.texture.type=type;optics.invalidate();
  setBloom(bloomMode);
  return true;
 }
 function setResolution(scale){
  resolutionScale=scale;
  aa.reset();resize();
 }
 function render(dt){
  try{composer.render(dt);}
  catch(e){
   renderer.setRenderTarget(null);
   if(e.message==='Unsupported AA framebuffer'){
    console.warn('AA framebuffer fallback',e);
    setAA('fxaa');api.onAAFallback?.();
   }else if(optics.enabled&&e.message==='Optics depth framebuffer incomplete'){
    console.warn('Optical preset fallback',e);setLook(0);fallback=true;
   }else throw e;
   composer.render(dt);
  }
 }
 const api={
  resize,setStyle,setAA,setLook,render,setResolution,setHDR,setBloom,supportsHDR,
  get aaOptions(){return aa.options;},
  setVehicles(roots){aa.classify(roots);},resetAA(){aa.reset();},
  cycleLook(){setLook((lookIndex+1)%LOOKS.length);},
  setFocus(p,dt){optics.setFocus(p,dt);},
  get lookIndex(){return lookIndex;},
  get info(){return {look:LOOKS[lookIndex].name,focus:optics.focus,depth:optics.enabled,fallback,hdr,bloom:bloom.enabled,resolutionScale,
   aa:aa.cars===aa.world?aa.cars:'mixed',cars:aa.cars,world:aa.world,history:aa.frames};}
 };
 return api;
}
