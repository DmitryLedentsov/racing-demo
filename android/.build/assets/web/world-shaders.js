import {ShaderChunk} from 'three';

// WebGL r188 unrolls the light loops. Keep the native uniforms, mapped lights,
// shadow tests and BRDFs. Cull local lights before the expensive falloff and
// skip BRDF work if neither the base nor the clearcoat faces the light.
function localLights(source){
 // Only change the two local light helpers together. Preserve the stock
 // distance function for unrelated hooks in imported materials.
 const attenuation='float getDistanceAttenuation(';
 if(!source.includes(attenuation))return source;
 let result=source.replace(attenuation,`
 float nsAttenuation(float d2,float cutoff,float decay){
  float falloff=1.0/max(decay==2.0?d2:pow(d2,0.5*decay),0.01);
  if(cutoff>0.0){
   float t=d2/(cutoff*cutoff);
   falloff*=pow2(saturate(1.0-t*t));
  }
  return falloff;
 }
 ${attenuation}`);
 for(const light of ['pointLight','spotLight']){
  const vector='vec3 lVector = '+light+'.position - geometryPosition;';
  const normalize='light.direction = normalize( lVector );';
  const distance='float lightDistance = length( lVector );';
  const falloff=`getDistanceAttenuation( lightDistance, ${light}.distance, ${light}.decay )`;
  if(![vector,normalize,distance,falloff].every(token=>result.includes(token)))return source;
  const cone=light==='spotLight'?`
   float along=dot(lVector,spotLight.direction);
   if(spotLight.coneCos>=0.0 && (along<=0.0 || along*along<spotLight.coneCos*spotLight.coneCos*nsD2))return;`:'';
  result=result.replace(vector,vector+`
   light.color=vec3(0.0);
   light.direction=vec3(0.0);
   light.visible=false;
   float nsD2=dot(lVector,lVector);
   if(${light}.color == vec3(0.0) || nsD2==0.0 ||
      (${light}.distance > 0.0 && nsD2 >= ${light}.distance * ${light}.distance))return;
   ${cone}`)
   .replace(normalize,'light.direction = lVector * inversesqrt(nsD2);')
   .replace(distance,'')
   .replace(falloff,`nsAttenuation(nsD2,${light}.distance,${light}.decay)`);
 }
 return result;
}
const lights=localLights(ShaderChunk.lights_pars_begin);
function guardDirect(chunk,model){
 const signature=new RegExp('void RE_Direct_'+model+'\\s*\\([^)]*\\)\\s*\\{');
 return chunk.replace(signature,`$&
 if(!directLight.visible)return;
 if(dot(geometryNormal,directLight.direction)<=0.0
  #ifdef USE_CLEARCOAT
   && dot(geometryClearcoatNormal,directLight.direction)<=0.0
  #endif
 )return;`);
}
// The stock atlas switches clearcoat off on trim, lenses and upholstery.
// All coat terms are multiplied by material.clearcoat at final composition.
const physical=guardDirect(ShaderChunk.lights_physical_pars_fragment,'Physical')
 .replace('clearcoatSpecularDirect += ccIrradiance', 'if(material.clearcoat>0.0)clearcoatSpecularDirect += ccIrradiance')
 .replace('clearcoatSpecularIndirect += clearcoatRadiance','if(material.clearcoat>0.0)clearcoatSpecularIndirect += clearcoatRadiance');
const maps=ShaderChunk.lights_fragment_maps.replace('clearcoatRadiance += getIBLRadiance',
 'if(material.clearcoat>0.0)clearcoatRadiance += getIBLRadiance');
const lambert=guardDirect(ShaderChunk.lights_lambert_pars_fragment,'Lambert');

// r188 rotates each of the five PCF taps by the same per-pixel angle.
// Precompute the disk once and rotate all taps with a single sin/cos pair.
function rotatedPCF(source){
 const angle='float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;';
 if(!source.includes(angle))return source;
 let result=source.replace(angle,angle+`
  vec2 rot=vec2(cos(phi),sin(phi));
  mat2 nsDisk=mat2(rot,vec2(-rot.y,rot.x));`);
 for(let i=0;i<5;i++){
  const call=`vogelDiskSample( ${i}, 5, phi )`;
  if(!result.includes(call))return source;
  const r=Math.sqrt((i+.5)/5),a=i*2.399963229728653;
  const x=(r*Math.cos(a)).toFixed(10),y=(r*Math.sin(a)).toFixed(10);
  result=result.replace(call,`(nsDisk*vec2(${x},${y}))`);
 }
 return result;
}
const shadows=rotatedPCF(ShaderChunk.shadowmap_pars_fragment);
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
 const previous=material.onBeforeCompile;
 const isLambert=material.isMeshLambertMaterial;
 const reuseMap=isLambert&&!!material.map&&material.map===material.emissiveMap;
 const retro=isLambert?retroLambert(strength):null;
 material.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  let source=shader.fragmentShader.replace('#include <lights_pars_begin>',lights)
   .replace('#include <shadowmap_pars_fragment>',shadows);
  if(isLambert){
   source=source.replace('#include <lights_lambert_pars_fragment>',this.defines?.NS_CLEAN?lambert:retro);
   if(reuseMap)source=source.replace('#include <emissivemap_fragment>','totalEmissiveRadiance *= sampledDiffuseColor.rgb;');
  }else{
   source=source.replace('#include <lights_physical_pars_fragment>',physical)
    .replace('#include <lights_fragment_maps>',maps);
  }
  shader.fragmentShader=source;
 };
 material.customProgramCacheKey=()=> 'nightshift-light-v3-'+strength+'-'+reuseMap;
 return material;
}
