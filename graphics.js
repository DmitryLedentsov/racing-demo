import {createVolumeRenderer,volumeCompositeGLSL} from './volume-render.js?v=volume-half1';
import {createSpeedMotion,speedMotionGLSL} from './speed-motion.js';
import {createForestAO} from './forest-ao.js';
import {WATER_IOR,WATER_F0,LENS_BEND,LENS_REFLECT,LENS_ENV_MIX,LENS_BLUR} from './lens-optics.js';
import {renderSize} from './render-resolution.js';
import {createVehicleAO} from './vehicle-ao.js?v=wg1';
import * as T from 'three';
import {createNodeGraphics} from './graphics-node.js?v=volume-half1';
import {SceneAA,aaOptions} from './scene-aa.js?v=vfx1';
import {RoadBloom} from './bloom.js?v=wg1';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
export {outputNodeMaterial,displayNodeMaterial} from './postprocess-materials.js?v=volume-half1';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoadOptics,LOOKS} from './optics.js?v=wg1';
export {pixelMaterial} from './world-shaders.js?v=native1';
export function createGraphics(renderer,scene,camera,setWorldStyle){
 if(renderer.isWebGPURenderer)return createNodeGraphics(renderer,scene,camera,setWorldStyle);
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.13;
 const supportsHDR=renderer.extensions.has('EXT_color_buffer_float');
 let hdr=supportsHDR,resolutionScale=1,bloomMode='auto',resolutionMode='legacy',renderWidth=0,renderHeight=0;
 // Fixed roles avoid copying a resolved frame into a ping-pong buffer.
 // WebGLRenderer allocates each target lazily, only when it is first bound.
 const type=hdr?T.HalfFloatType:T.UnsignedByteType;
 const color=new T.WebGLRenderTarget(1,1,{type,depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType)});
 color.depthTexture.minFilter=color.depthTexture.magFilter=T.NearestFilter;
 const display=new T.WebGLRenderTarget(1,1,{type,depthBuffer:false});
 // Explicit sized internal format: Three allocates render targets with texStorage2D.
 // Probe through Three itself, not just the extension string.
 let packedRequested=false,packedSupported=null,packedActive=false;
 const packedFormat=T.RGBFormat??T.RGBAFormat;
 function targetFormat(target,packed,type){
  const t=target.texture,format=packed?packedFormat:T.RGBAFormat,internal=packed?'R11F_G11F_B10F':null;
  if(t.type===type&&t.format===format&&t.internalFormat===internal)return;
  target.dispose();t.type=type;t.format=format;t.internalFormat=internal;
 }
 function probePacked(){
  if(!supportsHDR)return false;
  const old=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
  const test=new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType,format:packedFormat,internalFormat:'R11F_G11F_B10F',depthTexture:new T.DepthTexture(4,4,T.UnsignedIntType)});
  try{renderer.setRenderTarget(test);const gl=renderer.getContext();return gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;}
  catch(e){console.warn('Packed HDR unavailable',e);return false;}
  finally{renderer.setRenderTarget(old,face,mip);test.dispose();}
 }
 const optics=new RoadOptics(renderer,scene,camera);optics.enabled=false;
 const aa=new SceneAA(renderer,scene,camera,hdr,optics);
 let ssrRequested=false,ssrActive=false,worldAOActive=false;
 // Pinevale chooses its lighting path at page load. Avoid allocating
 // unused screen-space targets, depth passes and fullscreen shader code.
 const baked=!!scene.userData.valeBake;
 const ao=baked?null:createVehicleAO(renderer,scene,camera);
 const worldAO=baked?null:createForestAO(renderer,camera);
 const output=new OutputPass(),bloom=new RoadBloom(output,hdr);
 // Apply AO in linear HDR before adding bloom and tone mapping.
 const flatLens=new T.DataTexture(new Uint8Array([128,128,0,0]),1,1);flatLens.needsUpdate=true;
 Object.assign(output.uniforms,{vehicleAO:{value:null},useAO:{value:false},sharpness:{value:0},sourceStep:{value:new T.Vector2()},ssrDepth:{value:null},ssrProjection:{value:new T.Matrix4()},ssrInvProjection:{value:new T.Matrix4()},ssrNormal:{value:new T.Vector3()},ssrEnabled:{value:false},lensMap:{value:flatLens},lensEnabled:{value:false}});
 output.material.fragmentShader=output.material.fragmentShader
  .replace('uniform sampler2D tDiffuse,roadGlow;', 'uniform sampler2D tDiffuse,roadGlow,vehicleAO; uniform bool useAO; uniform float sharpness; uniform vec2 sourceStep; uniform sampler2D ssrDepth; uniform mat4 ssrProjection,ssrInvProjection; uniform vec3 ssrNormal; uniform bool ssrEnabled;\n')
  .replace('gl_FragColor = texture2D( tDiffuse, vUv );',`$&
   // Five-tap unsharp mask in scene linear space. Limit relative gain
   // so bright HDR lights cannot produce black rings or hue inversions.
   if(sharpness>0.){
    vec2 d=sourceStep;
    vec3 avg=.25*(texture2D(tDiffuse,vUv+vec2(d.x,0.)).rgb+texture2D(tDiffuse,vUv-vec2(d.x,0.)).rgb
                +texture2D(tDiffuse,vUv+vec2(0.,d.y)).rgb+texture2D(tDiffuse,vUv-vec2(0.,d.y)).rgb);
    vec3 c=gl_FragColor.rgb;
    const vec3 weights=vec3(.2126,.7152,.0722);
    float l=dot(c,weights),a=dot(avg,weights);
    float gain=clamp((l-a)/(.015+l),-.28,.28);
    gl_FragColor.rgb=c*(1.+sharpness*gain);
   }
   if(lensEnabled){
    vec4 bead=texture2D(lensMap,vec2(vUv.x,1.-vUv.y));
    if(bead.a>.02){
     // The canvas is top-left oriented, while vUv is bottom-left.
     vec2 aspect=vec2(sourceStep.x/sourceStep.y,1.);
     vec2 xy=(bead.rg*2.-1.)*vec2(1.,-1.);
     xy/=max(1.,length(xy)/.999);
     vec3 n=vec3(xy,sqrt(max(.001,1.-dot(xy,xy))));
     vec3 ray=vec3(0.,0.,-1.);
     vec3 transmitted=refract(ray,n,0.7501875468867217);
     // Virtual image distance scales with the size of the water bead.
     float lever=0.063*mix(.20,1.,bead.b);
     vec2 q=clamp(vUv+transmitted.xy/max(.35,-transmitted.z)*lever*aspect,0.,1.);
     vec2 blur=aspect*0.0013*mix(.5,1.3,bead.b);
     vec3 bent=texture2D(tDiffuse,q).rgb*.64+texture2D(tDiffuse,clamp(q+blur,0.,1.)).rgb*.18+texture2D(tDiffuse,clamp(q-blur,0.,1.)).rgb*.18;
     // Schlick Fresnel, with the live scene as a screen-space environment proxy.
     float f=0.020373187841971414+(1.-0.020373187841971414)*pow(1.-n.z,5.);
     vec2 rq=clamp(vUv+reflect(ray,n).xy*0.105*aspect,0.,1.);
     vec3 reflected=texture2D(tDiffuse,rq).rgb;
     float transmission=.985-.22*pow(1.-n.z,1.3);
     vec3 water=mix(bent*transmission,reflected,f);
     gl_FragColor.rgb=mix(gl_FragColor.rgb,water,smoothstep(.02,.85,bead.a));
    }
   }
   #if ${baked?0:1}
   if(ssrEnabled && gl_FragColor.a<.96 && gl_FragColor.a>.08){
     float raw=texture2D(ssrDepth,vUv).r;
     vec4 h=ssrInvProjection*vec4(vUv*2.-1.,raw*2.-1.,1.);
     vec3 p=h.xyz/h.w;
     if(-p.z<45. && raw<.999999){
      vec3 n=normalize(ssrNormal),ray=reflect(normalize(p),n);
      float fresnel=.02+.98*pow(1.-clamp(dot(n,-normalize(p)),0.,1.),5.);
      vec3 hitColor=vec3(0.);float weight=0.;
      // March only actual puddle fragments, no extra geometry/colour pass.
      for(int i=1;i<=12;i++){
       float t=.30+float(i*i)*.145;vec3 q=p+ray*t;
       if(q.z>-.15)break;
       vec4 clip=ssrProjection*vec4(q,1.);vec2 uv=clip.xy/clip.w*.5+.5;
       if(any(lessThan(uv,vec2(.01)))||any(greaterThan(uv,vec2(.99))))break;
       float d=texture2D(ssrDepth,uv).r;
       vec4 s=ssrInvProjection*vec4(uv*2.-1.,d*2.-1.,1.);
       float delta=s.z/s.w-q.z;
       if(delta>0. && delta<.6+t*.07 && d<.999999){
        hitColor=texture2D(tDiffuse,uv).rgb;
        float edge=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
        weight=smoothstep(.01,.12,edge)*(1.-smoothstep(8.,21.,t));break;
       }
      }
      gl_FragColor.rgb=mix(gl_FragColor.rgb,hitColor,weight*fresnel*(1.-gl_FragColor.a)*.82);
     }
   }
   if(useAO)gl_FragColor.rgb*=texture2D(vehicleAO,vUv).r;
   #endif
   `);
 output.material.depthTest=output.material.depthWrite=false;
 // Same display effect as the palette pass, after OutputPass tone mapping and OETF.
 Object.assign(output.uniforms,{inlinePalette:{value:0},forestGrade:{value:scene.userData.forestMap?1:0},forestDebug:{value:0}});
 const paletteFunctions=`
 #ifndef NS_CLEAN_DISPLAY
 float nsB2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}
 float nsB4(vec2 p){p=mod(floor(p),4.);return (4.*nsB2(mod(p,2.))+nsB2(floor(p*.5))+.5)/16.;}
 float nsHash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
 vec4 applyPalette(vec3 c,float amount){
  float l=dot(c,vec3(.2126,.7152,.0722));
  float noise=(nsHash(floor(gl_FragCoord.xy))-.5)*(.008+.025*(1.-smoothstep(.15,.82,l)));
  vec3 quant=floor(clamp(c+noise,0.,1.)*63.+nsB4(gl_FragCoord.xy))/63.;
  vec2 p=(vUv-.5)*vec2(1.,.8);float vignette=1.-.24*smoothstep(.22,.72,length(p));
  return vec4(mix(c,quant,amount*.78)*mix(1.,vignette,amount),1.);
 }
 #endif
 `;
 const volume=scene.userData.volumePreview,volumePass=volume?createVolumeRenderer(renderer,volume,supportsHDR):null,motion=createSpeedMotion();
 Object.assign(output.uniforms,{speedBlur:{value:0},blurShutter:{value:1},blurPrevious:{value:new T.Matrix4()},blurInverse:{value:new T.Matrix4()},blurNearFar:{value:new T.Vector2()},blurDepth:{value:color.depthTexture}});
 output.material.fragmentShader=output.material.fragmentShader.replace(/void\s+main\s*\(/,speedMotionGLSL+'\nvoid main(').replace('gl_FragColor = texture2D( tDiffuse, vUv );','gl_FragColor = texture2D( tDiffuse, vUv ); gl_FragColor.rgb=applySpeedMotion(gl_FragColor.rgb,vUv);');
 if(volume){
  Object.assign(output.uniforms,{volResult:{value:volume.result},volDepth:{value:color.depthTexture},volExposure:{value:1},volNearFar:{value:new T.Vector2()},volStrength:{value:0}});
  output.material.fragmentShader=output.material.fragmentShader.replace(/void\s+main\s*\(/,volumeCompositeGLSL+'\nvoid main(').replace('gl_FragColor.rgb=applySpeedMotion(gl_FragColor.rgb,vUv);','gl_FragColor.rgb=pvVolume(applySpeedMotion(gl_FragColor.rgb,vUv),vUv);');
 }
 const outputGLSL=output.material.fragmentShader;
 const mainEnd=outputGLSL.lastIndexOf('}');
 output.material.fragmentShader=outputGLSL.slice(0,mainEnd)+`
 if(forestGrade>0.){
  // Subtle cinematic contrast and cool shadows in the existing output pass.
  // No extra render target, blur, temporal filter, or screen-space raymarch.
  vec3 c=gl_FragColor.rgb; float l=dot(c,vec3(.2126,.7152,.0722));
  float contrast=clamp((l-.5)*1.05+.5,0.,1.);
  c*=contrast/max(.035,l);
  c=mix(c,c*vec3(.92,1.025,1.045),(1.-smoothstep(.20,.75,l))*.65);
  float v=1.-.025*smoothstep(.35,.76,length((vUv-.5)*vec2(1.,.85)));
  gl_FragColor.rgb=mix(gl_FragColor.rgb,clamp(c*v,0.,1.),forestGrade);
 }
 #if ${baked?0:1}
 if(forestDebug>.5)gl_FragColor.rgb=vec3(useAO?texture2D(vehicleAO,vUv).r:1.);
 #endif
 #ifndef NS_CLEAN_DISPLAY
 if(inlinePalette>0.)gl_FragColor=applyPalette(gl_FragColor.rgb,inlinePalette);
 #endif
 `+outputGLSL.slice(mainEnd);
 output.material.fragmentShader=output.material.fragmentShader.replace(/void\s+main\s*\(/,'uniform float inlinePalette; uniform float forestGrade; uniform float forestDebug; uniform sampler2D lensMap; uniform bool lensEnabled;\n'+paletteFunctions+'void main(');

 // RawShaderMaterial does not receive Three's GLSL3 compatibility macros.
 // Convert both stages after all OutputPass/Bloom/volume shader injections.
 if(volume){
  output.material.glslVersion=T.GLSL3;
  output.material.vertexShader=output.material.vertexShader
   .replace(/\battribute\b/g,'in').replace(/\bvarying\b/g,'out');
  output.material.fragmentShader='precision highp float;\nlayout(location=0) out highp vec4 nsOutputColor;\n'+output.material.fragmentShader
   .replace(/\bvarying\b/g,'in').replace(/\btexture2D\b/g,'texture').replace(/\bgl_FragColor\b/g,'nsOutputColor');
  output.material.needsUpdate=true;
 }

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
 ${paletteFunctions}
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
 #ifndef NS_CLEAN_DISPLAY
 if(amount>0.)gl_FragColor=applyPalette(gl_FragColor.rgb,amount);
 #endif
 }`});
 palette.material.onBeforeRender=()=>{palette.uniforms.carMask.value=aa.coverage;};
 palette.material.toneMapped=false;
 palette.material.depthTest=palette.material.depthWrite=false;
 palette.renderToScreen=true;
 let style=0,lookIndex=0,fallback=false;const fogDensity=scene.fog?.density||.006;function setLook(i){lookIndex=style!==0&&Number.isInteger(i)&&i>=0&&i<LOOKS.length?i:0;const l=LOOKS[lookIndex];optics.look=l;optics.enabled=lookIndex!==0;aa.reset();bloom.strength=l.bloom;renderer.toneMappingExposure=l.exposure;if(scene.fog&&!scene.userData.forestMap)scene.fog.density=fogDensity*l.fog;fallback=false;}
 let sharpness=0;
 function setSharpness(value){
  sharpness=T.MathUtils.clamp(value,0,1);
  output.uniforms.sharpness.value=style===0?sharpness:0;
 }
 function updateScaling(){
  setSharpness(sharpness);
  const all=aa.cars==='fxaa'&&aa.world==='fxaa';
  palette.uniforms.fxaaScope.value=all?1:aa.cars==='fxaa'?2:aa.world==='fxaa'?3:0;
  palette.enabled=style!==0||palette.uniforms.fxaaScope.value!==0;
  renderer.domElement.style.imageRendering=style===0||aa.cars!=='off'||aa.world!=='off'?'auto':'pixelated';
 }
 // Only dynamic lighting creates screen-space AO targets.
 const resizePasses=[color,display,aa,optics,bloom];
 if(!baked)resizePasses.push(ao,worldAO);
 function resize(){
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
  const [width,height]=renderSize(w,h,style,resolutionScale,resolutionMode);
  if(renderWidth!==width||renderHeight!==height)renderer.setSize(width,height,false);
  renderWidth=width;renderHeight=height;
  renderer.domElement.style.width=renderer.domElement.style.height='100%';
  for(const pass of resizePasses)pass.setSize(width,height);volumePass?.setSize(width,height);
  palette.uniforms.resolution.value.set(1/width,1/height);
  output.uniforms.sourceStep.value.copy(palette.uniforms.resolution.value);
  camera.aspect=w/h;camera.updateProjectionMatrix();updateScaling();
 }
 function setAA(cars,world=cars){
  aa.setModes(cars,world);
  updateScaling();
 }
 function setStyle(s){
  style=Number(s);setWorldStyle?.(style);
  for(const m of [output.material,palette.material]){m.defines??={};if(style===0)m.defines.NS_CLEAN_DISPLAY=1;else delete m.defines.NS_CLEAN_DISPLAY;m.needsUpdate=true;}
  if(style===0)setLook(0);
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
  packedActive=false;bloom.setPacked(false);
  const type=hdr?T.HalfFloatType:T.UnsignedByteType;
  aa.release();aa.type=type;aa.options=formats;
  for(const target of [color,display]){
   targetFormat(target,false,type);
  }
  optics.beauty.dispose();optics.beauty.texture.type=type;optics.invalidate();
  setBloom(bloomMode);
  return true;
 }
 function setResolution(scale,mode=resolutionMode){
  resolutionMode=['native','balanced','fixed'].includes(mode)?mode:'legacy';
  resolutionScale=scale;
  aa.reset();resize();
 }
 function syncBuffers(){
  // Keep alpha-bearing split/TAA/MSAA targets and optics on their original formats.
  const active=packedRequested&&hdr&&aa.fast&&!optics.enabled&&packedSupported===true;
  if(active===packedActive)return;
  packedActive=active;
  targetFormat(color,active,hdr?T.HalfFloatType:T.UnsignedByteType);
  bloom.setPacked(active);
  aa.reset();
 }
 function setBuffers({packed=packedRequested}={}){
  packedRequested=!!packed;
  if(packedRequested&&packedSupported===null)packedSupported=probePacked();
  syncBuffers();return bufferInfo();
 }
 function bufferInfo(){return {packedRequested,packedSupported,packedActive,inlineActive:palette.enabled&&palette.uniforms.fxaaScope.value===0,beautyFormat:color.texture.internalFormat??(hdr?'RGBA16F':'RGBA8')};}
 renderer.domElement.addEventListener('webglcontextrestored',()=>{packedSupported=null;packedActive=false;targetFormat(color,false,hdr?T.HalfFloatType:T.UnsignedByteType);bloom.setPacked(false);if(packedRequested)packedSupported=probePacked();});
 function renderFrame(dt){
  ssrActive=ssrRequested&&(aa.fast||aa.directMSAA)&&!optics.enabled&&!packedRequested&&!!scene.userData.forestSurface?.wet&&style===0;
  scene.userData.forestSurface?.mask(ssrActive);
  syncBuffers();
  const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
  try{
   // In the depth-aware path AA writes to optics.beauty or to color.
   // In the shared MSAA path it returns its own resolved color texture.
   const pass=(name,fn)=>renderer.renderProbe?renderer.renderProbe.pass(name,fn):fn();
   const shareDepth=!!volume||motion.needsDepth||!baked&&(ssrActive||worldAO.enabled||ao.enabled&&!aa.jittered);
   const beauty=pass('scene/AA',()=>aa.render(renderer,null,color,dt,shareDepth));
   motion.update(camera,dt,output.uniforms,beauty.depthTexture);output.uniforms.blurDepth.value=beauty.depthTexture;
   if(volume){output.uniforms.volDepth.value=beauty.depthTexture;pass('volumetric half resolution',()=>volumePass.render(camera,beauty.depthTexture,output.uniforms,dt));}
   let source=beauty;
   const ssr=output.uniforms;ssr.ssrEnabled.value=ssrActive;ssr.ssrDepth.value=ssrActive?beauty.depthTexture:null;
   if(ssrActive){ssr.ssrProjection.value.copy(camera.projectionMatrix);ssr.ssrInvProjection.value.copy(camera.projectionMatrixInverse);ssr.ssrNormal.value.set(0,1,0).transformDirection(camera.matrixWorldInverse);}
   if(optics.enabled){pass('optics',()=>optics.render(renderer,color,beauty));source=color;}
   // Optics changes color only. Jittered layers need a separate stable depth pass.
   const aoTexture=baked?null:worldAO.enabled?pass('Northwood AO / shared depth',()=>worldAO.render(beauty.depthTexture)):ao.render(shareDepth?beauty.depthTexture:null);
   worldAOActive=!baked&&worldAO.enabled&&!!aoTexture;output.uniforms.vehicleAO.value=aoTexture;output.uniforms.useAO.value=!!aoTexture;
   if(bloom.enabled)pass('bloom',()=>bloom.render(renderer,null,source,aoTexture));
   const inline=palette.enabled&&palette.uniforms.fxaaScope.value===0;
   output.uniforms.inlinePalette.value=inline?palette.uniforms.amount.value:0;
   output.renderToScreen=!palette.enabled||inline;
   pass('output',()=>output.render(renderer,display,source));
   if(palette.enabled&&!inline)pass(style===0?'FXAA':'palette',()=>palette.render(renderer,null,display));
  }finally{renderer.setRenderTarget(previous,face,mip);}
 }
 function render(dt){
  try{renderFrame(dt);}
  catch(e){
   if(e.message==='Unsupported AA framebuffer'){
    console.warn('AA framebuffer fallback',e);
    setAA('fxaa');api.onAAFallback?.();
   }else if(optics.enabled&&e.message==='Optics depth framebuffer incomplete'){
    console.warn('Optical preset fallback',e);setLook(0);fallback=true;
   }else throw e;
   renderFrame(dt);
  }
 }
 function setLensMap(map,enabled){if(map)output.uniforms.lensMap.value=map;output.uniforms.lensEnabled.value=!!enabled;}
 const api={
  resize,setForestDebug(mode){output.uniforms.forestDebug.value=mode==='ao'?1:0;},setForestQuality(q){worldAO?.setLevel(q.ao,q.aoAlgorithm);ssrRequested=!baked&&q.ssr==='on'&&q.reflections==='high';output.uniforms.forestGrade.value=q.grade==='on'?.35:0;aa.reset();},setStyle,setSharpness,setAA,setLook,render,setResolution,setHDR,setBloom,supportsHDR,setBuffers,setLensMap,
  get bufferInfo(){return bufferInfo();},
  setResolutionMode(mode){setResolution(resolutionScale,mode);},
  get temporalCars(){return aa.cars.startsWith('taa');},
  get aaOptions(){return aa.options;},
  supportsVehicleAO:true,setVehicleAO(a,s){ao?.setMode(a,s);aa.reset();},
  setVehicles(roots){aa.classify(roots);ao?.setVehicles(roots);},resetAA(){aa.reset();motion.reset();},setSpeedEffect:(speed,active)=>motion.set(speed,active),
  cycleLook(){if(style!==0)setLook((lookIndex+1)%LOOKS.length);},
  setFocus(p,dt){optics.setFocus(p,dt);},
  get lookIndex(){return lookIndex;},
  get info(){return {clean:style===0,ssrRequested,ssrActive,worldAOActive,worldAO:worldAO?.level??'off',worldAOAlgorithm:worldAO?.algorithm??'off',worldAODimensions:worldAO?.dimensions??[0,0],look:style===0?'Clean 3D':LOOKS[lookIndex].name,focus:optics.focus,depth:optics.enabled,fallback,hdr,bloom:bloom.enabled,resolutionScale,resolutionMode,renderWidth,renderHeight,sharpness:output.uniforms.sharpness.value,speedBlur:output.uniforms.speedBlur.value,
   directMSAA:aa.directMSAA,aa:aa.cars===aa.world?aa.cars:'mixed',cars:aa.cars,world:aa.world,history:aa.frames};}
 };
 return api;
}
