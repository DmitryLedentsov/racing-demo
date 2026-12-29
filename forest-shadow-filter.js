import * as T from 'three';
// r188 rotates each PCF disk by a repeating interleaved screen-space gradient.
// At high contrast that pattern is visible as thin lines on foliage and slopes.
// Use a fixed symmetric, bilinear comparison kernel for Northwood only.
export const forestShadowChunk=()=>T.ShaderChunk.shadowmap_pars_fragment.replace(
 /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;[\s\S]*?\) \* 0\.2;/,
 `// NW fixed symmetric 5 tap tent PCF (no screen-space stripe pattern)
     vec2 o = radius * 0.72;
     shadow = texture(shadowMap,vec3(shadowCoord.xy,shadowCoord.z)) * 0.36;
     shadow += 0.16 * (
       texture(shadowMap,vec3(shadowCoord.xy+vec2( o.x, o.y),shadowCoord.z))+
       texture(shadowMap,vec3(shadowCoord.xy+vec2(-o.x, o.y),shadowCoord.z))+
       texture(shadowMap,vec3(shadowCoord.xy+vec2( o.x,-o.y),shadowCoord.z))+
       texture(shadowMap,vec3(shadowCoord.xy+vec2(-o.x,-o.y),shadowCoord.z)));
    `);
export function setForestShadowFilter(m){
 if(!m||m.isNodeMaterial||m.userData.nwFixedPCF)return m;
 const prev=m.onBeforeCompile,key=m.customProgramCacheKey.bind(m);
 m.userData.nwFixedPCF=true;
 m.customProgramCacheKey=()=>key()+'|nw-fixed-pcf5';
 m.onBeforeCompile=function(s,r){prev.call(this,s,r);s.fragmentShader=s.fragmentShader.replace('#include <shadowmap_pars_fragment>',forestShadowChunk());};
 m.needsUpdate=true;return m;
}
