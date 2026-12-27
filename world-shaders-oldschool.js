import * as T from 'three';
export function originalPixelMaterial(m,strength=.19){
 const old=m.onBeforeCompile; m.onBeforeCompile=function(s,r){old.call(this,s,r);
 const chunk=T.ShaderChunk.lights_physical_pars_fragment, needle='reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
 if(!chunk.includes(needle))return;
 s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nfloat nsB2(vec2 p){return 2.*p.x+3.*p.y-4.*p.x*p.y;}\nfloat nsB4(vec2 p){p=mod(floor(p),4.);return (4.*nsB2(mod(p,2.))+nsB2(floor(p*.5))+.5)/16.;}\n');
 s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_pars_fragment>',chunk.replace(needle,'reflectedLight.directDiffuse += mix(irradiance,irradiance * (0.65+0.7*step(nsB4(gl_FragCoord.xy),clamp(dotNL,0.,1.))),'+strength.toFixed(3)+') * BRDF_Lambert( material.diffuseColor );'));
 };m.customProgramCacheKey=()=> 'nightshift-pixel-'+strength;return m;
}
