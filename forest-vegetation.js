import * as T from 'three';
import {MeshBasicNodeMaterial,MeshStandardNodeMaterial} from 'three/webgpu';
import {attribute,materialColor,materialOpacity,materialAlphaTest,normalWorld,positionLocal,positionWorld,cameraPosition,vec3,float,reference,time,Fn,If,Discard,screenCoordinate} from 'three/tsl';
export function vegetationState(){return {foliage:1,wind:0,fade:1,treeDistance:170,billboardDistance:210,grassDistance:65,clock:0,sun:1,roadActive:0};}
// Store the settings in uniforms rather than recreating the materials on sliders.
// Wind uses local vertex height; the trunk/root stays fixed.
export function decorateVegetation(m,state,nodeMaterials,{leaf=false,grass=false,billboard=false,tree=false}={}){
 const lodBlend=tree||billboard;
 const limit=grass?'grassDistance':'billboardDistance',fade=grass||tree||billboard;
 if(nodeMaterials&&m.isNodeMaterial){
  if(leaf&&!billboard){
   const f=reference('foliage','float',state),wind=reference('wind','float',state),sun=reference('sun','float',state);
   m.emissiveNode=materialColor.rgb.mul(normalWorld.dot(vec3(.67,.66,-.34)).negate().max(0).mul(.09).add(.008).mul(f).mul(sun));
   const p=positionLocal;const bend=p.y.max(0).pow(1.35).mul(grass?.065:.045).mul(wind);
   m.positionNode=p.add(vec3(time.mul(1.5).add(p.x.mul(4)).sin().mul(bend),0,time.mul(1.1).add(p.z.mul(2)).cos().mul(bend).mul(.6)));
  }
  if(fade){
   const distance=positionWorld.xz.sub(cameraPosition.xz).length(),maxD=reference(limit,'float',state).max(1).mul(grass?attribute('forestRoadDistance','float').smoothstep(8,32).mul(reference('roadActive','float',state)).mul(-.65).add(1):1),active=reference('fade','float',state);
   const ratio=distance.div(maxD),f=ratio.smoothstep(.82,1.05).mul(active);
   // Stable world-space stochastic cutout, not screen-space PSX dithering.
   const hash3=v=>Fn(()=>{const q=v.mul(.1031).fract().toVar();q.addAssign(q.dot(q.yzx.add(33.33)));return q.x.add(q.y).mul(q.z).fract();})();
   const n=hash3(positionWorld.mul(29).floor());
   let keep=n.greaterThan(f).select(1,0);
   if(lodBlend){const lod=attribute('forestLodMix','vec2'),h=hash3(vec3(screenCoordinate.xy.floor(),.73));
    const mask=lod.y.lessThan(.5).select(1,lod.y.lessThan(1.5).select(h.greaterThanEqual(lod.x).select(1,0),h.lessThan(lod.x).select(1,0)));
    keep=keep.mul(mask);
   }
   m.opacityNode=materialOpacity.mul(keep);
   if(!m.alphaTest)m.alphaTest=.01;
  }
  return m;
 }
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey.bind(m);
 m.customProgramCacheKey=()=>key()+'|nw-vegetation-v4-'+[leaf,grass,billboard,tree].join(':');
 m.onBeforeCompile=function(s,r){
  previous.call(this,s,r);
  for(const name of ['foliage','wind','fade','clock','sun','roadActive',limit])s.uniforms['nw_'+name]={get value(){return state[name];}};
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 nwPosition; uniform float nw_wind,nw_clock,nw_foliage;'+(lodBlend?'\nattribute vec2 forestLodMix; varying vec2 nwLodMix;':'')+(grass?'\nattribute float forestRoadDistance; varying float nwRoadDistance;':''));
  if(leaf&&!billboard){
   if(m.userData.valeLeaves)s.vertexShader='attribute float valeBend;\n'+s.vertexShader;
   else s.vertexShader=s.vertexShader.replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
    objectNormal=normalize(mix(objectNormal,normalize(vec3(objectNormal.x,.45+abs(objectNormal.y),objectNormal.z)),nw_foliage*.45));`);
   s.vertexShader=s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    float nwBend=${m.userData.valeLeaves?'valeBend':`pow(max(position.y,0.),1.35)*${grass?'.065':'.045'}`}*nw_wind;
    float nwPhase=0.;
    #ifdef USE_INSTANCING
     nwPhase=instanceMatrix[3].x*.51+instanceMatrix[3].z*.33;
    #endif
    transformed.x+=sin(nw_clock*1.5+nwPhase+position.x*4.)*nwBend;
    transformed.z+=cos(nw_clock*1.1+nwPhase+position.z*2.)*nwBend*.6;`);
  }
  s.vertexShader=s.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
   vec4 nwP=vec4(transformed,1.);
   #ifdef USE_INSTANCING
    nwP=instanceMatrix*nwP;
   #endif
   nwPosition=(modelMatrix*nwP).xyz;
   ${lodBlend?'nwLodMix=forestLodMix;':''}
   ${grass?'nwRoadDistance=forestRoadDistance;':''}`);
  s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
   varying vec3 nwPosition; uniform float nw_foliage,nw_sun,nw_fade,nw_${limit};
   ${lodBlend?'varying vec2 nwLodMix;':''}
   ${grass?'varying float nwRoadDistance; uniform float nw_roadActive;':''}
   float nwHash3(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}`);
  if(fade)s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
   if(nw_fade>.5){
    float nwD=length(nwPosition.xz-cameraPosition.xz)/max(1.,nw_${limit} ${grass?'*(1.-.65*smoothstep(8.,32.,nwRoadDistance)*nw_roadActive)':''});
    float nwF=smoothstep(.82,1.05,nwD);
    if(nwF>0. && nwHash3(floor(nwPosition*29.))<nwF)discard;
   }
   ${lodBlend?'if(nwLodMix.y>.5){float h=nwHash3(vec3(floor(gl_FragCoord.xy),.73));if(nwLodMix.y<1.5?h<nwLodMix.x:h>=nwLodMix.x)discard;}':''}`);
  if(leaf&&!billboard)s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
    #if NUM_DIR_LIGHTS > 0
     float nwTransmission=max(0.,-dot(normal,directionalLights[0].direction));
     totalEmissiveRadiance+=diffuseColor.rgb*(.008+.09*nwTransmission)*nw_foliage*nw_sun;
    #endif`);
 };
 return m;
}
