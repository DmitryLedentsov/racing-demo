import * as T from 'three';
import {MeshBasicNodeMaterial,MeshStandardNodeMaterial} from 'three/webgpu';
import {attribute,diffuseColor,materialOpacity,normalWorld,positionGeometry,positionLocal,cameraPosition,vec2,vec3,vec4,float,reference,referenceAttribute,modelWorldMatrix,varying,Fn,screenCoordinate,screenSize,smoothstep} from 'three/tsl';
export function vegetationState(){return {foliage:1,wind:0,fade:1,treeDistance:170,billboardDistance:210,grassDistance:65,fernDistance:50,clock:0,sun:1,roadActive:0};}
// Store the settings in uniforms rather than recreating the materials on sliders.
// Wind uses local vertex height; the trunk/root stays fixed.
export function decorateVegetation(m,state,nodeMaterials,{leaf=false,grass=false,fern=false,billboard=false,tree=false,distanceFade=grass||tree||billboard}={}){
 const lodBlend=tree||billboard;
 const limit=fern?'fernDistance':grass?'grassDistance':'billboardDistance',fade=distanceFade;
 if(nodeMaterials&&m.isNodeMaterial){
  const instanceMatrix=referenceAttribute('instanceMatrix','mat4');
  if(leaf&&!billboard){
   const f=reference('foliage','float',state),wind=reference('wind','float',state),sun=reference('sun','float',state);
   const transmission=normalWorld.dot(vec3(.67,.66,-.34).normalize()).negate().max(0).mul(.14);
   m.pinevaleTransmission=sunVisibility=>diffuseColor.rgb.mul(transmission.mul(sunVisibility).add(.014).mul(f).mul(sun));
   m.emissiveNode=m.pinevaleTransmission(float(1));
   // NodeMaterial applies instancing before positionNode. Compute the bend
   // in the original model's local space, then transform just the offset.
   m.positionNode=Fn(builder=>{
    const p=positionGeometry,clock=reference('clock','float',state),matrix=builder.object.isInstancedMesh?instanceMatrix:null;
    const phase=matrix?matrix[3].x.mul(.51).add(matrix[3].z.mul(.33)):float(0);
    const amplitude=builder.hasGeometryAttribute('valeBend')?attribute('valeBend','float'):p.y.max(0).pow(1.35).mul(grass?.065:.045);
    const bend=amplitude.mul(wind),offset=vec3(clock.mul(1.5).add(phase).add(p.x.mul(4)).sin().mul(bend),0,clock.mul(1.1).add(phase).add(p.z.mul(2)).cos().mul(bend).mul(.6));
    return positionLocal.add(matrix?matrix.mul(vec4(offset,0)).xyz:offset);
   })();
  }
  if(fade){
   const worldPoint=p=>varying(Fn(builder=>{const matrix=builder.object.isInstancedMesh?instanceMatrix:null,local=vec4(p,1);return modelWorldMatrix.mul(matrix?matrix.mul(local):local).xyz;})());
   const root=worldPoint(vec3(0)),staticPosition=worldPoint(positionGeometry);
   const distance=root.xz.sub(cameraPosition.xz).length(),maxD=reference(limit,'float',state).max(1).mul(grass?attribute('forestRoadDistance','float').smoothstep(8,32).mul(reference('roadActive','float',state)).mul(-.65).add(1):1),active=reference('fade','float',state);
   const ratio=distance.div(maxD),f=ratio.smoothstep(.80,1.05).mul(active);
   const density=float(1).sub(distance.smoothstep(28,66).mul(.45)).sub(distance.smoothstep(55,105).mul(.29)).sub(distance.smoothstep(92,155).mul(.14)).sub(distance.smoothstep(145,215).mul(.06));
   // Stable world-space stochastic cutout, not screen-space PSX dithering.
   const hash3=v=>Fn(()=>{const q=v.mul(.1031).fract().toVar();q.addAssign(q.dot(q.yzx.add(33.33)));return q.x.add(q.y).mul(q.z).fract();})();
   const n=hash3(staticPosition.mul(29).floor());
   let survival=f.oneMinus();
   if(grass){const rank=attribute('forestGrassRank','float');const thinning=rank.lessThan(0).select(1,density.greaterThan(.999).select(1,smoothstep(rank.sub(.05),rank.add(.05),density)));survival=survival.mul(thinning);}
   let keep=n.lessThanEqual(survival).select(1,0);
   if(lodBlend){const lod=attribute('forestLodMix','vec2'),h=hash3(vec3(vec2(screenCoordinate.x,screenSize.y.sub(screenCoordinate.y)).floor(),.73));
    const mask=lod.y.lessThan(.5).select(1,lod.y.lessThan(1.5).select(h.greaterThanEqual(lod.x).select(1,0),h.lessThan(lod.x).select(1,0)));
    keep=keep.mul(mask);
   }
   m.opacityNode=materialOpacity.mul(keep);
   if(!m.alphaTest)m.alphaTest=.01;
  }
  return m;
 }
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey.bind(m);
 m.userData.depthPrepass='cutout';m.userData.depthOccluder=leaf||grass||billboard;
 const vertexFade=fade&&(grass||billboard);
 const survival=`
  float nwSurvival(vec3 root,float road,float rank){
   float nwDistance=length(root.xz-cameraPosition.xz),nwKeep=1.;
   if(nw_fade>.5){
    float nwD=nwDistance/max(1.,nw_${limit} ${grass?'*(1.-.65*smoothstep(8.,32.,road)*nw_roadActive)':''});
    nwKeep=1.-smoothstep(.80,1.05,nwD);
   }
   ${grass?`if(rank>=0.){
    float density=1.-.45*smoothstep(28.,66.,nwDistance)-.29*smoothstep(55.,105.,nwDistance)-.14*smoothstep(92.,155.,nwDistance)-.06*smoothstep(145.,215.,nwDistance);
    if(density<.999)nwKeep*=smoothstep(rank-.05,rank+.05,density);
   }`:''}
   return nwKeep;
  }`;
 m.customProgramCacheKey=()=>key()+'|nw-vegetation-v6-'+[leaf,grass,fern,billboard,tree,fade].join(':');
 m.onBeforeCompile=function(s,r){
  previous.call(this,s,r);
  for(const name of ['foliage','wind','fade','clock','sun','roadActive',limit])s.uniforms['nw_'+name]={get value(){return state[name];}};
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 nwPosition,nwRoot,nwStatic; uniform float nw_wind,nw_clock,nw_foliage;'+(lodBlend?'\nattribute vec2 forestLodMix; varying vec2 nwLodMix;':'')+(grass?'\nattribute float forestRoadDistance,forestGrassRank; varying float nwRoadDistance,nwGrassRank;':'')+(vertexFade?`\n#ifdef USE_INSTANCING\nflat varying float nwInstanceKeep;uniform float nw_fade,nw_${limit};${grass?'uniform float nw_roadActive;':''}\n${survival}\n#endif\n`:''));
  if(leaf&&!billboard){
   if(m.userData.valeLeaves)s.vertexShader='attribute float valeBend;\n'+s.vertexShader;
   else s.vertexShader=s.vertexShader.replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
    objectNormal=normalize(mix(objectNormal,normalize(vec3(objectNormal.x,.45+abs(objectNormal.y),objectNormal.z)),nw_foliage*.45));`);
   s.vertexShader=s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    if(nw_wind!=0.){
    float nwBend=${m.userData.valeLeaves?'valeBend':`pow(max(position.y,0.),1.35)*${grass?'.065':'.045'}`}*nw_wind;
    float nwPhase=0.;
    #ifdef USE_INSTANCING
     nwPhase=instanceMatrix[3].x*.51+instanceMatrix[3].z*.33;
    #endif
    transformed.x+=sin(nw_clock*1.5+nwPhase+position.x*4.)*nwBend;
    transformed.z+=cos(nw_clock*1.1+nwPhase+position.z*2.)*nwBend*.6;
    }`);
  }
  s.vertexShader=s.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
   vec4 nwP=vec4(transformed,1.);
   #ifdef USE_INSTANCING
    nwP=instanceMatrix*nwP;
   #endif
   nwPosition=(modelMatrix*nwP).xyz;
   vec4 nwOrigin=vec4(0.,0.,0.,1.),nwBase=vec4(position,1.);
   #ifdef USE_INSTANCING
    nwOrigin=instanceMatrix*nwOrigin;nwBase=instanceMatrix*nwBase;
   #endif
   nwRoot=(modelMatrix*nwOrigin).xyz;nwStatic=(modelMatrix*nwBase).xyz;
   ${lodBlend?'nwLodMix=forestLodMix;':''}
   ${grass?'nwRoadDistance=forestRoadDistance;nwGrassRank=forestGrassRank;':''}
   ${vertexFade?`\n#ifdef USE_INSTANCING\nnwInstanceKeep=nwSurvival(nwRoot,${grass?'forestRoadDistance,forestGrassRank':'0.,-1.'});\n#endif\n`:''}`);
  s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
   varying vec3 nwPosition,nwRoot,nwStatic; uniform float nw_foliage,nw_sun,nw_fade,nw_${limit};
   ${lodBlend?'varying vec2 nwLodMix;':''}
   ${grass?'varying float nwRoadDistance,nwGrassRank; uniform float nw_roadActive;':''}
   ${vertexFade?'\n#ifdef USE_INSTANCING\nflat varying float nwInstanceKeep;\n#endif\n':''}
   ${fade?survival:''}
   float nwHash3(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}`);
  if(fade)s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
   ${vertexFade?'\n#ifdef USE_INSTANCING\nfloat nwKeep=nwInstanceKeep;\n#else\n':''}
   float nwKeep=nwSurvival(nwRoot,${grass?'nwRoadDistance,nwGrassRank':'0.,-1.'});
   ${vertexFade?'\n#endif\n':''}
   if(nwKeep<=0.|| (nwKeep<1.&&nwHash3(floor(nwStatic*29.))>nwKeep))discard;
   ${lodBlend?'if(nwLodMix.y>.5){float h=nwHash3(vec3(floor(gl_FragCoord.xy),.73));if(nwLodMix.y<1.5?h<nwLodMix.x:h>=nwLodMix.x)discard;}':''}`);
  if(leaf&&!billboard)s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
    #if NUM_DIR_LIGHTS > 0
     float nwTransmission=max(0.,-dot(normal,directionalLights[0].direction));
     totalEmissiveRadiance+=diffuseColor.rgb*(.014+.14*nwTransmission)*nw_foliage*nw_sun;
    #endif`);
 };
 return m;
}
