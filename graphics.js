import * as T from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoadOptics,LOOKS} from './optics.js?v=20261225p';
// Inspired by TLS retro_studies: alter diffuse illumination and output palette,
// but preserve shadow attenuation, specular lighting and geometric detail.
export function pixelMaterial(m,strength=.19){
 const old=m.onBeforeCompile; m.onBeforeCompile=function(s,r){old.call(this,s,r);
 const chunk=T.ShaderChunk.lights_physical_pars_fragment, needle='reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
 if(!chunk.includes(needle))return;
 s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nfloat nsB2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}\nfloat nsB4(vec2 p){p=mod(floor(p),4.);return (4.*nsB2(mod(p,2.))+nsB2(floor(p*.5))+.5)/16.;}\n');
 s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_pars_fragment>',chunk.replace(needle,'reflectedLight.directDiffuse += mix(irradiance,irradiance * (0.65+0.7*step(nsB4(gl_FragCoord.xy),clamp(dotNL,0.,1.))),'+strength.toFixed(3)+') * BRDF_Lambert( material.diffuseColor );'));
 };m.customProgramCacheKey=()=> 'nightshift-pixel-'+strength;return m;
}
export function createGraphics(renderer,scene,camera){
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.13;
 const hdr=renderer.extensions.has('EXT_color_buffer_float');const composer=new EffectComposer(renderer,new T.WebGLRenderTarget(1,1,{type:hdr?T.HalfFloatType:T.UnsignedByteType}));const basePass=new RenderPass(scene,camera);composer.addPass(basePass);const optics=new RoadOptics(renderer,scene,camera);optics.enabled=false;composer.addPass(optics);const bloom=new UnrealBloomPass(new T.Vector2(1,1),.25,.42,.90);bloom.enabled=hdr;composer.addPass(bloom);composer.addPass(new OutputPass());
 const palette=new ShaderPass({uniforms:{tDiffuse:{value:null},amount:{value:1},time:{value:0}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:`varying vec2 vUv;uniform sampler2D tDiffuse;uniform float amount,time;
 float b2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}
 float b4(vec2 p){p=mod(floor(p),4.);return (4.*b2(mod(p,2.))+b2(floor(p*.5))+.5)/16.;}
 float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
 void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;float l=dot(c,vec3(.2126,.7152,.0722));
 float noise=(hash(floor(gl_FragCoord.xy))-.5)*(.008+.025*(1.-smoothstep(.15,.82,l)));
 float threshold=b4(gl_FragCoord.xy);vec3 quant=floor(clamp(c+noise,0.,1.)*63.+threshold)/63.;
 vec2 p=(vUv-.5)*vec2(1.,.8);float vignette=1.-.24*smoothstep(.22,.72,length(p));
 gl_FragColor=vec4(mix(c,quant,amount*.78)*mix(1.,vignette,amount),1.);}`});
 palette.material.toneMapped=false;composer.addPass(palette);
 let style=1,lookIndex=0,fallback=false;const fogDensity=scene.fog?.density||.006;function setLook(i){lookIndex=Number.isInteger(i)&&i>=0&&i<LOOKS.length?i:0;const l=LOOKS[lookIndex];optics.look=l;optics.enabled=lookIndex!==0;basePass.enabled=!optics.enabled;bloom.strength=l.bloom;renderer.toneMappingExposure=l.exposure;if(scene.fog)scene.fog.density=fogDensity*l.fog;fallback=false;}
 function resize(){const w=innerWidth,h=innerHeight;const target=style===0?Math.min(h,1000):style===2?900:650;const ratio=Math.min(1,target/h);renderer.setPixelRatio(1);renderer.setSize(Math.max(1,Math.floor(w*ratio)),Math.max(1,Math.floor(h*ratio)),false);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';composer.setPixelRatio(1);composer.setSize(Math.floor(w*ratio),Math.floor(h*ratio));camera.aspect=w/h;camera.updateProjectionMatrix();renderer.domElement.style.imageRendering=style===0?'auto':'pixelated';}
 return {resize,setStyle(s){style=Number(s);palette.uniforms.amount.value=style===0?0:style===2?.55:1;resize();},setLook,cycleLook(){setLook((lookIndex+1)%LOOKS.length);},setFocus(p,dt){optics.setFocus(p,dt);},get lookIndex(){return lookIndex;},get info(){return {look:LOOKS[lookIndex].name,focus:optics.focus,depth:optics.enabled,fallback,hdr};},render(dt){try{composer.render(dt);}catch(e){if(!optics.enabled)throw e;console.warn('Optical preset fallback',e);setLook(0);fallback=true;renderer.setRenderTarget(null);composer.render(dt);}}};
}