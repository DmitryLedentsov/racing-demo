import {createVehicleAO} from './vehicle-ao.js';
import * as T from 'three';
import {createNodeGraphics} from './graphics-node.js?v=render4';
import {SceneAA,aaOptions} from './scene-aa.js?v=render23';
import {RoadBloom} from './bloom.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
export {outputNodeMaterial,displayNodeMaterial} from './postprocess-materials.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoadOptics,LOOKS} from './optics.js?v=20261226b';
export {pixelMaterial} from './world-shaders.js?v=render23';
export function createGraphics(renderer,scene,camera,setWorldStyle){
 if(renderer.isWebGPURenderer)return createNodeGraphics(renderer,scene,camera);
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.13;
 const supportsHDR=renderer.extensions.has('EXT_color_buffer_float');
 let hdr=supportsHDR,resolutionScale=1,bloomMode='auto',resolutionMode='legacy',renderWidth=1,renderHeight=1;
 // Fixed roles avoid copying a resolved frame into a ping-pong buffer.
 // WebGLRenderer allocates each target lazily, only when it is first bound.
 const type=hdr?T.HalfFloatType:T.UnsignedByteType;
 const color=new T.WebGLRenderTarget(1,1,{type});
 const display=new T.WebGLRenderTarget(1,1,{type,depthBuffer:false});
 const optics=new RoadOptics(renderer,scene,camera);optics.enabled=false;
 const aa=new SceneAA(renderer,scene,camera,hdr,optics);
 const ao=createVehicleAO(renderer,scene,camera);
 const output=new OutputPass(),bloom=new RoadBloom(output,hdr);
 output.material.depthTest=output.material.depthWrite=false;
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
 palette.material.toneMapped=false;
 palette.material.depthTest=palette.material.depthWrite=false;
 palette.renderToScreen=true;
 let style=1,lookIndex=0,fallback=false;const fogDensity=scene.fog?.density||.006;function setLook(i){lookIndex=Number.isInteger(i)&&i>=0&&i<LOOKS.length?i:0;const l=LOOKS[lookIndex];optics.look=l;optics.enabled=lookIndex!==0;aa.reset();bloom.strength=l.bloom;renderer.toneMappingExposure=l.exposure;if(scene.fog)scene.fog.density=fogDensity*l.fog;fallback=false;}
 function updateScaling(){
  const all=aa.cars==='fxaa'&&aa.world==='fxaa';
  palette.uniforms.fxaaScope.value=all?1:aa.cars==='fxaa'?2:aa.world==='fxaa'?3:0;
  palette.enabled=style!==0||palette.uniforms.fxaaScope.value!==0;
  renderer.domElement.style.imageRendering=style===0||aa.cars!=='off'||aa.world!=='off'?'auto':'pixelated';
 }
 function resize(){
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
  const target=style===0?1000:style===2?900:650,ratio=resolutionScale*(resolutionMode==='native'?Math.min(2,Math.max(1,globalThis.devicePixelRatio||1)):Math.min(1,target/h));
  const width=Math.max(1,Math.floor(w*ratio)),height=Math.max(1,Math.floor(h*ratio));
  renderWidth=width;renderHeight=height;renderer.setSize(width,height,false);
  renderer.domElement.style.width=renderer.domElement.style.height='100%';
  for(const pass of [color,display,aa,optics,bloom,ao])pass.setSize(width,height);
  palette.uniforms.resolution.value.set(1/width,1/height);
  camera.aspect=w/h;camera.updateProjectionMatrix();updateScaling();
 }
 function setAA(cars,world=cars){
  aa.setModes(cars,world);
  updateScaling();
 }
 function setStyle(s){
  style=Number(s);setWorldStyle?.(style);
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
  for(const target of [color,display]){
   target.dispose();target.texture.type=type;
  }
  optics.beauty.dispose();optics.beauty.texture.type=type;optics.invalidate();
  setBloom(bloomMode);
  return true;
 }
 function setResolution(scale){
  resolutionScale=scale;
  aa.reset();resize();
 }
 function renderFrame(dt){
  const previous=renderer.getRenderTarget();
  try{
   // In the depth-aware path AA writes to optics.beauty or to color.
   // In the shared MSAA path it returns its own resolved color texture.
   let source=aa.render(renderer,null,color,dt)??color;
   if(optics.enabled){optics.render(renderer,color);source=color;}
   source=ao.render(source);
   if(bloom.enabled)bloom.render(renderer,null,source);
   output.renderToScreen=!palette.enabled;
   output.render(renderer,display,source);
   if(palette.enabled)palette.render(renderer,null,display);
  }finally{renderer.setRenderTarget(previous);}
 }
 function render(dt){
  try{renderFrame(dt);}
  catch(e){
   renderer.setRenderTarget(null);
   if(e.message==='Unsupported AA framebuffer'){
    console.warn('AA framebuffer fallback',e);
    setAA('fxaa');api.onAAFallback?.();
   }else if(optics.enabled&&e.message==='Optics depth framebuffer incomplete'){
    console.warn('Optical preset fallback',e);setLook(0);fallback=true;
   }else throw e;
   renderFrame(dt);
  }
 }
 const api={
  resize,setStyle,setAA,setLook,render,setResolution,setHDR,setBloom,supportsHDR,
  setResolutionMode(mode){resolutionMode=mode==='native'?'native':'legacy';aa.reset();resize();},
  get aaOptions(){return aa.options;},
  supportsVehicleAO:true,setVehicleAO(a,s){ao.setMode(a,s);aa.reset();},
  setVehicles(roots){aa.classify(roots);ao.setVehicles(roots);},resetAA(){aa.reset();},
  cycleLook(){setLook((lookIndex+1)%LOOKS.length);},
  setFocus(p,dt){optics.setFocus(p,dt);},
  get lookIndex(){return lookIndex;},
  get info(){return {look:LOOKS[lookIndex].name,focus:optics.focus,depth:optics.enabled,fallback,hdr,bloom:bloom.enabled,resolutionScale,resolutionMode,renderWidth,renderHeight,
   directMSAA:aa.directMSAA,aa:aa.cars===aa.world?aa.cars:'mixed',cars:aa.cars,world:aa.world,history:aa.frames};}
 };
 return api;
}
