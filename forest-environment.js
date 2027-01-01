import * as T from 'three';
import { exponentialHeightFogFactor,fog,uniform,positionWorld,cameraPosition,vec3,float } from 'three/tsl';
import {setForestShadowFilter} from './forest-shadow-filter.js';
import {forestFog} from './forest-quality.js';
// Procedural HDR radiance: broad skylight, warm/cool sun, multi-scale clouds.
// The solar disc is kept out of the diffuse probe to avoid double-counting the key light.
const profiles={
 clear:{horizon:[.58,.78,1.04],zenith:[.095,.27,.68],cloud:[.95,1.02,1.11],ground:[.065,.077,.050],sun:0xffebcc,intensity:2.15,ambient:.81,fog:0xaebfc8},
 rain:{horizon:[.55,.65,.71],zenith:[.31,.39,.46],cloud:[.78,.83,.88],ground:[.08,.09,.06],sun:0xd9e4ed,intensity:.70,ambient:.88,fog:0xa0b0b7},
 snow:{horizon:[.79,.86,.92],zenith:[.49,.62,.75],cloud:[1.02,1.04,1.09],ground:[.50,.54,.56],sun:0xe6ecff,intensity:.83,ambient:.78,fog:0xbbcbd5}
};
const sunDirection=new T.Vector3(.67,.66,-.34).normalize();
const clamp=T.MathUtils.clamp;
function radiance(profile,x,y,z,disc){
 const h=clamp(y,0,1),t=Math.pow(h,.62),p=profile;
 const cloudNoise=Math.sin(x*11+z*6+y*16)*.36+Math.sin(z*19-x*8+y*9)*.22+Math.sin((x+z)*36+y*17)*.09;
 const cloud=clamp((cloudNoise+(profile===profiles.clear?-.12:.46))*2.2,0,1)*clamp(y*6,0,1);
 const s=Math.max(0,x*sunDirection.x+y*sunDirection.y+z*sunDirection.z),halo=Math.pow(s,24)*.17,solar=disc&&profile===profiles.clear?Math.pow(s,1800)*16:0;
 return p.horizon.map((v,i)=>y<0?T.MathUtils.lerp(v,p.ground[i],clamp(-y*4,0,1)):T.MathUtils.lerp(T.MathUtils.lerp(v,p.zenith[i],t),p.cloud[i],cloud)+halo*[1,.83,.62][i]+solar*[1,.85,.67][i]);
}
function skyTexture(profile,disc,res=256){
 const w=res,h=w/2,data=new Uint16Array(w*h*4);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const theta=((i+.5)/w-.5)*Math.PI*2,phi=((j+.5)/h-.5)*Math.PI;
  const c=radiance(profile,Math.cos(theta)*Math.cos(phi),Math.sin(phi),Math.sin(theta)*Math.cos(phi),disc);
  const k=(j*w+i)*4;for(let n=0;n<3;n++)data[k+n]=T.DataUtils.toHalfFloat(c[n]);data[k+3]=T.DataUtils.toHalfFloat(1);
 }
 const t=new T.DataTexture(data,w,h,T.RGBAFormat,T.HalfFloatType);
 t.mapping=T.EquirectangularReflectionMapping;t.colorSpace=T.LinearSRGBColorSpace;t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;t.name=disc?'Northwood procedural HDR sky':'Northwood HDR radiance probe';return t;
}
export function createForestEnvironment(scene,sun,hemi,dome,nodeMaterials){
 let weather='clear',quality={sky:'off',atmosphere:'off'},current=null;const cache=new Map();
 const fogTint=uniform(new T.Color()),heightDensity=uniform(0);
 // WebGPU custom fog is height-dependent while preserving sky and long-distance haze.
 // WebGL uses the same formula via a narrowly scoped stock fog chunk hook (below).
 const fogHeight=uniform(0);
 const levelFog=()=>forestFog(weather,quality.atmosphere);
  if(nodeMaterials){
   // Ray-average height relative to the camera's ground level, smoothly attenuate aloft.
   const h=positionWorld.y.sub(cameraPosition.y).mul(.5).max(0);
   const factor=positionWorld.sub(cameraPosition).length().mul(heightDensity).pow(2).negate().exp().oneMinus();
   const ground=positionWorld.sub(cameraPosition).length().mul(heightDensity).mul(.48).mul(h.mul(-.17).exp()).negate().exp().oneMinus().mul(fogHeight);
   scene.fogNode=fog(fogTint,factor.oneMinus().mul(ground.oneMinus()).oneMinus());
  }
 function set(settings,mode,external=false){
  quality=settings;weather=mode==='rain'||mode==='snow'?mode:'clear';
  const p=profiles[weather],enabled=settings.sky!=='off';
  if(external){dome.visible=false;return null;}
  sun.color.set(enabled?p.sun:0xd4e3ec);sun.intensity=enabled?p.intensity:1.14;
  hemi.color.set(enabled?0xcbdde9:0xc2d1d9);hemi.groundColor.set(enabled?0x79715e:0x525743);
  hemi.intensity=enabled?(settings.sky==='high'?p.ambient*.75:p.ambient):1.22;
  const d=levelFog();scene.fog.color.set(p.fog);scene.fog.density=d;
  scene.userData.forestFogDensity=d;scene.userData.forestHeightFog=settings.atmosphere==='high';
  fogTint.value.copy(scene.fog.color);heightDensity.value=d;fogHeight.value=settings.atmosphere==='high'?1:0;
  if(enabled){
   const key=weather+'-'+settings.sky;
   if(!cache.has(key)){const res=settings.sky==='high'?512:128;cache.set(key,{sky:skyTexture(p,true,res),probe:skyTexture(p,false,res)});}
   current=cache.get(key);scene.background=current.sky;scene.environment=settings.sky==='high'?current.probe:null;
   scene.environmentIntensity=weather==='clear'?.38:.57;scene.backgroundIntensity=.88;dome.visible=false;
  }else{scene.background=null;scene.environment=null;dome.visible=true;current=null;}
  return current?.probe??null;
 }
 function setAtmosphere(profile){
  const d=quality.atmosphere==='off'?0:profile.fogDensity*(quality.atmosphere==='low'?.75:1);
  scene.fog.color.copy(profile.fogColor);scene.fog.density=d;
  scene.userData.forestFogDensity=d;scene.userData.forestHeightFog=quality.atmosphere==='high';
  fogTint.value.copy(profile.fogColor);heightDensity.value=d;fogHeight.value=quality.atmosphere==='high'?1:0;
 }
 return {set,setAtmosphere,levelFog,get probe(){return current?.probe??null;},direction:sunDirection.clone()};
}
// The stock fog shaders are still used by Backroads. Opt in per material,
// preserve the authored fog/depth pipeline, no extra fullscreen draw.
let patched=false;
export function setForestHeightFog(material,enabled){
 if(!material||material.isNodeMaterial)return;
 setForestShadowFilter(material);
 if(!patched){
  const c=T.ShaderChunk;
  c.fog_pars_vertex+='\n#if defined(USE_FOG) && defined(NS_FOREST_HEIGHT_FOG)\nvarying float nsFogY;\n#endif';
  c.fog_vertex+='\n#if defined(USE_FOG) && defined(NS_FOREST_HEIGHT_FOG)\nnsFogY=dot(mvPosition.xyz,viewMatrix[1].xyz);\n#endif';
  c.fog_pars_fragment+='\n#if defined(USE_FOG) && defined(NS_FOREST_HEIGHT_FOG)\nvarying float nsFogY;\n#endif';
  c.fog_fragment=c.fog_fragment.replace('gl_FragColor.rgb = mix',`#if defined(FOG_EXP2) && defined(NS_FOREST_HEIGHT_FOG)
   float nsGround=1.0-exp(-vFogDepth*fogDensity*.48*exp(-max(nsFogY*.5,0.)*.17));
   fogFactor=1.0-(1.0-fogFactor)*(1.0-nsGround);
  #endif
  gl_FragColor.rgb = mix`);
  patched=true;
 }
 if(!!material.defines?.NS_FOREST_HEIGHT_FOG===enabled)return;
 material.defines??={};
 if(enabled)material.defines.NS_FOREST_HEIGHT_FOG=1;else delete material.defines.NS_FOREST_HEIGHT_FOG;
 material.needsUpdate=true;
}
