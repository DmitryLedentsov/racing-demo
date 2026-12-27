import {oldschoolGraphics} from './graphics-mode.js?v=integration2';
import {originalPixelMaterial} from './world-shaders-oldschool.js?v=integration2';
import {ShaderChunk} from 'three';

// Three r188 computes normalization and falloff before checking visibility.
// Positions are in view space. A distance of zero means unlimited range.
// Leave the stock chunks intact if a later Three version changes these hooks.
function localLights(source){
 for(const light of ['pointLight','spotLight']){
  const vector='vec3 lVector = '+light+'.position - geometryPosition;';
  source=source.replace(vector,vector+`
   if(${light}.color == vec3(0.0) ||
      (${light}.distance > 0.0 && dot(lVector,lVector) >= ${light}.distance * ${light}.distance)){
    light.color=vec3(0.0);
    light.direction=vec3(0.0);
    light.visible=false;
    return;
   }`);
 }
 return source;
}
const lights=localLights(ShaderChunk.lights_pars_begin);
function guardDirect(chunk,model){
 const signature=new RegExp('void RE_Direct_'+model+'\\s*\\([^)]*\\)\\s*\\{');
 return chunk.replace(signature,'$&\n if(!directLight.visible)return;');
}
const physical=guardDirect(ShaderChunk.lights_physical_pars_fragment,'Physical');
const lambert=guardDirect(ShaderChunk.lights_lambert_pars_fragment,'Lambert');
const diffuse='reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
function retroLambert(strength){
 return `
 float nsB2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}
 float nsB4(vec2 p){p=mod(floor(p),4.);return (4.*nsB2(mod(p,2.))+nsB2(floor(p*.5))+.5)/16.;}
 `+lambert.replace(diffuse,`
  float dither=0.65+0.7*step(nsB4(gl_FragCoord.xy),dotNL);
  reflectedLight.directDiffuse+=mix(irradiance,irradiance*dither,${strength.toFixed(3)})*BRDF_Lambert(material.diffuseColor);
  float nv=saturate(dot(geometryNormal,geometryViewDir));
  reflectedLight.directDiffuse+=irradiance*(.0064/max(.08,dotNL+nv));
 `);
}

// Use a material define so Clean and retro variants have separate cache keys,
// including when an imported model adds damage and lamp hooks afterwards.
export function setClean(material,clean){
 if(Boolean(material.defines?.NS_CLEAN)===clean)return;
 material.defines??={};
 if(clean)material.defines.NS_CLEAN=1;
 else delete material.defines.NS_CLEAN;
 material.needsUpdate=true;
}
export function pixelMaterial(material,strength=.19){
 if(material.isNodeMaterial)return material;
 if(oldschoolGraphics())return originalPixelMaterial(material,strength);
 const previous=material.onBeforeCompile;
 const isLambert=material.isMeshLambertMaterial;
 const reuseMap=isLambert&&!!material.map&&material.map===material.emissiveMap;
 const retro=isLambert?retroLambert(strength):null;
 material.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  let source=shader.fragmentShader.replace('#include <lights_pars_begin>',lights);
  if(isLambert){
   source=source.replace('#include <lights_lambert_pars_fragment>',this.defines?.NS_CLEAN?lambert:retro);
   if(reuseMap)source=source.replace('#include <emissivemap_fragment>','totalEmissiveRadiance *= sampledDiffuseColor.rgb;');
  }else{
   source=source.replace('#include <lights_physical_pars_fragment>',physical);
  }
  shader.fragmentShader=source;
 };
 material.customProgramCacheKey=()=> 'nightshift-light-v2-'+strength+'-'+reuseMap;
 return material;
}
