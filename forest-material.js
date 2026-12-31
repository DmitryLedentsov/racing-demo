import * as T from 'three';
import {valeTracksGLSL,valeTrackNodes} from './vale-tracks.js?v=arc1';
import {groundLayerGLSL,nodeGroundLayers,dummyGroundLayers} from './forest-ground-layers.js?v=gpu2';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {localLighting} from './lighting-nodes.js';
import {attribute,uv,texture,vec2,vec3,vec4,mix,sin,smoothstep,reference,positionWorld,cameraPosition,normalMap,max,Fn,If,float,normalWorldGeometry,cameraViewMatrix,output,property} from 'three/tsl';

// Four repeatable layers. The normal data stores tangent-space R,G and
// roughness in B; texture colour space is deliberately linear for these maps.
const scales=[.72,.55,.88,1.08];
export const terrainQualityState=()=>({detail:1,relief:1,wetReflections:1,shadowStrength:0,ssrMask:0,clock:0,debug:0});
export function createForestTerrain(tex,weather,nodeMaterials,mobile=false,quality=terrainQualityState()){
 if(!tex.nwColorLayers||!tex.nwDataLayers)tex={...tex,...dummyGroundLayers()};
 if(nodeMaterials)return nodeTerrain(tex,weather,mobile,quality);
 const m=new T.MeshStandardMaterial({map:tex.gravel,normalMap:tex.gravel_nr,roughness:.92,metalness:0});
 m.name='Pinevale terrain PBR';m.userData.depthPrepass='solid';
 // Quality controls have a small finite set of values. Specialize the
 // expensive terrain program only when a control changes, so the driver
 // can remove unused material layers and relief paths at compile time.
 const qualityKeys=['detail','relief','wetReflections','shadowStrength'],specialized=[];
 function specialize(){
  if(qualityKeys.every((key,i)=>specialized[i]===Number(quality[key]??0)))return;
  m.defines??={};
  for(let i=0;i<qualityKeys.length;i++){
   const key=qualityKeys[i],value=specialized[i]=Number(quality[key]??0);
   m.defines['NW_'+key.toUpperCase()]=Number.isInteger(value)?value+'.0':String(value);
  }
  m.needsUpdate=true;
 }
 m.userData.specializeTerrain=specialize;m.onBeforeRender=specialize;specialize();
 m.onBeforeCompile=s=>{
  const u=s.uniforms;
  for(const name of ['gravel','mud','ground','verge']){
   u['forest_'+name]={value:tex[name]};u['forest_'+name+'_nr']={value:tex[name+'_nr']};
  }
  u.forestHeight={value:tex.terrain_height};
  u.nwColorLayers={value:tex.nwColorLayers};u.nwDataLayers={value:tex.nwDataLayers};
  u.forestCover={get value(){return weather.cover;}};
  for(const name of ['detail','relief','wetReflections','shadowStrength','ssrMask','clock','debug'])u['nw_'+name]={get value(){return quality[name]??0;}};
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 surfaceBlend; attribute float forestShade,valeTrackOffset,valeDeformation; attribute vec4 valeRutInfo; varying vec4 fRutInfo; varying float fTrackOffset,fDeformation; varying vec3 fBlend; varying vec3 fWorld; varying float fShade;')
   .replace('#include <begin_vertex>','#include <begin_vertex>\nfBlend=surfaceBlend; fShade=forestShade; fTrackOffset=valeTrackOffset; fDeformation=valeDeformation; fRutInfo=valeRutInfo; fWorld=(modelMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
  varying vec3 fBlend; varying vec3 fWorld; varying float fShade,fTrackOffset,fDeformation; varying vec4 fRutInfo; uniform float forestCover,nw_ssrMask,nw_clock,nw_debug;
  #define nw_detail NW_DETAIL
  #define nw_relief NW_RELIEF
  #define nw_wetReflections NW_WETREFLECTIONS
  #define nw_shadowStrength NW_SHADOWSTRENGTH
  uniform sampler2D forest_gravel,forest_mud,forest_ground,forest_verge,forestHeight;
  uniform sampler2D forest_gravel_nr,forest_mud_nr,forest_ground_nr,forest_verge_nr;
  ${groundLayerGLSL}
  ${valeTracksGLSL}
  // All four channels are actual Poly Haven displacement maps.
  float nwHeight(vec2 p,vec2 dx,vec2 dy,int layer){
   float scale=layer==0?.72:layer==1?.55:layer==2?.88:1.08;
   vec4 h=textureGrad(forestHeight,p*scale,dx*scale,dy*scale);
   return layer==0?h.r:layer==1?h.g:layer==2?h.b:clamp((h.a-32./255.)/.875,0.,1.);
  }`)
  .replace('#include <map_fragment>',`
   vec2 fUV=vMapUv;
   vec2 fDx=dFdx(fUV),fDy=dFdy(fUV);
   vec4 fColor=vec4(0.);vec3 fData=vec3(0.);
   float fRoad=clamp(fBlend.r,0.,1.), fMud=clamp(fBlend.g,0.,1.), fBank=clamp(fBlend.b,0.,1.);
   vec2 trackUV=vec2(fTrackOffset/2.5,fWorld.z/2.7),trackDx=dFdx(trackUV),trackDy=dFdy(trackUV);
   float pixel=max(length(vec2(dFdx(fTrackOffset),dFdx(fWorld.z))),length(vec2(dFdy(fTrackOffset),dFdy(fWorld.z))));
   vec3 traffic=vec3(0.);if(fRoad>.001)traffic=valeTracks(fTrackOffset,fWorld.z,pixel)*fRoad;
   float worn=traffic.x,tread=traffic.y,rutLip=traffic.z;
   float rut=smoothstep(.001,.028,fDeformation)*fRoad;
   float fineTread=1.-smoothstep(.035,.13,pixel),liveTread=0.;
   if(rut>.001&&fineTread>.001){
    vec2 direction=fRutInfo.xy/max(.001,length(fRutInfo.xy));
    float a=dot(fWorld.xz,direction)*52.3598776+(1.-rut)*.95;
    float wave=sin(a)*fRutInfo.z+cos(a)*fRutInfo.w;
    liveTread=rut*(smoothstep(-.32,.32,wave)-.47)*fineTread;
   }
   fMud=max(fMud*.27,max(worn*.78,rut*.92));
   // Relief mapping is confined to the near viewing cone. Off costs zero
   // height raymarch samples. UVs, not the collision mesh, are displaced.
   vec3 dxW=dFdx(fWorld),dyW=dFdy(fWorld);
   float eyeDistance=distance(cameraPosition,fWorld);
   float reliefFade=(1.-smoothstep(20.,46.,eyeDistance))*nw_relief*(1.-nw_detail*(1.-fRoad));
   float microHeight=.5;
   if(reliefFade>.005){
    int layer=fRoad>.52?(fMud>.63?1:0):(fBank>.54?3:2);
    vec3 V=normalize(cameraPosition-fWorld);
    vec3 reliefCross=cross(dxW,dyW);
    vec3 N=dot(reliefCross,reliefCross)>1.e-16?normalize(reliefCross):vec3(0.,1.,0.);
    if(N.y<0.)N=-N;
    vec2 shift=clamp(V.xz/max(.33,dot(N,V))*.025*reliefFade,vec2(-.055),vec2(.055));
    microHeight=nwHeight(fUV,fDx,fDy,layer);
    if(nw_relief<.7||nw_detail>.5){fUV+=shift*(microHeight-.5);}
    else{
     // Six layers and linear intersection refinement avoid visible depth steps.
     vec2 q=fUV+shift*.5,prev=q;float ray=0.,h=nwHeight(q,fDx,fDy,layer),prevH=h;
     for(int i=0;i<6;i++){
      if(ray>=1.-h)break;
      prev=q;prevH=h;q-=shift/6.;ray+=1./6.;h=nwHeight(q,fDx,fDy,layer);
     }
     float after=ray-(1.-h),before=(1.-prevH)-(ray-1./6.);
     fUV=mix(q,prev,clamp(after/max(.0001,after+before),0.,1.));microHeight=h;
    }
   }
   // Height-weighted edges break the ribbon of gravel with fine stones/soil.
   float nwPatch=sin(fWorld.x*.67+sin(fWorld.z*.41)*1.5)*sin(fWorld.z*.76+fWorld.x*.31);
   if(nw_detail>.5&&fRoad>0.&&fRoad<1.){
    float h=nwHeight(fUV,fDx,fDy,3);
    fRoad=clamp(fRoad+(h-.48)*.55*sin(fRoad*3.14159),0.,1.);
   }
   fBank=clamp(fBank+nwPatch*.24*nw_detail,0.,1.);
   vec3 newGradient=vec3(0.);
   if(nw_detail<.001){
   // Sample only contributing surfaces; explicit gradients across mixed pixels.
   if(fRoad>0.){
    vec4 a=textureGrad(forest_gravel,fUV*.72,fDx*.72,fDy*.72);
    vec4 b=textureGrad(forest_mud,trackUV,trackDx,trackDy);
    vec3 an=textureGrad(forest_gravel_nr,fUV*.72,fDx*.72,fDy*.72).rgb;
    vec3 bn=textureGrad(forest_mud_nr,trackUV,trackDx,trackDy).rgb;
    vec4 stone=textureGrad(forest_verge,fUV*1.08,fDx*1.08,fDy*1.08);
    vec3 stoneN=textureGrad(forest_verge_nr,fUV*1.08,fDx*1.08,fDy*1.08).rgb;
    float grit=mix(.20+.22*(1.-fMud),.25+.24*(1.-fMud),nw_detail);
    fColor+=mix(mix(a,stone,grit),b,fMud*mix(.78,.44,nw_detail))*fRoad;
    fData+=mix(mix(an,stoneN,grit),bn,fMud*mix(.78,.44,nw_detail))*fRoad;
   }
   if(fRoad<1.){
    vec4 a=textureGrad(forest_ground,fUV*.88,fDx*.88,fDy*.88);
    vec4 b=textureGrad(forest_verge,fUV*1.08,fDx*1.08,fDy*1.08);
    vec3 an=textureGrad(forest_ground_nr,fUV*.88,fDx*.88,fDy*.88).rgb;
    vec3 bn=textureGrad(forest_verge_nr,fUV*1.08,fDx*1.08,fDy*1.08).rgb;
    float bankMix=mix(fBank,clamp(fBank*.72+.10*nwPatch,0.,.85),nw_detail);
    fColor+=mix(a,b,bankMix)*(1.-fRoad);fData+=mix(an,bn,bankMix)*(1.-fRoad);
   }
   }else{
   // Only the relevant old reference textures are sampled. The new
   // palette uses texture arrays and streams the same fixed sampler count.
   float wetGround=max(forestCover,0.);
   float roadReplace=clamp(nw_detail*(.78-.40*wetGround)-worn*.35,0.,.78);
   float oldRoad=fRoad*(1.-roadReplace);
   if(oldRoad>.001){
    vec4 a=textureGrad(forest_gravel,fUV*.72,fDx*.72,fDy*.72);
    vec3 an=textureGrad(forest_gravel_nr,fUV*.72,fDx*.72,fDy*.72).rgb;
    float muddy=fMud*mix(.36,.88,wetGround);
    if(muddy>.002){
     a=mix(a,textureGrad(forest_mud,trackUV,trackDx,trackDy),muddy);
     an=mix(an,textureGrad(forest_mud_nr,trackUV,trackDx,trackDy).rgb,muddy);
    }
    fColor+=a*oldRoad;fData+=an*oldRoad;
   }
   float newRelief=(1.-smoothstep(14.,32.,eyeDistance))*nw_relief;
   if(nw_detail>.001){
    vec3 N=normalize(transpose(mat3(viewMatrix))*normalize(vNormal)),V=normalize(cameraPosition-fWorld);
    if(N.y<0.)N=-N;
    vec3 weights=nwWeights(N),surfaceView=V/max(.38,dot(N,V));
    float rw=fRoad*roadReplace;
    if(rw>.001){
     NWLayer a=nwLayerPrepared(0,3.0,fWorld,N,weights,surfaceView,dxW,dyW,newRelief);
     // Keep the new dry dirt in the wheel tracks, and actual wet Muddy
     // Tracks from the original palette in rain.
     float dirt=clamp(fMud*(1.-wetGround)*.86,0.,1.);
     if(dirt>.002)a=nwMix(a,nwLayerPrepared(1,2.1,fWorld,N,weights,surfaceView,dxW,dyW,newRelief),dirt);
     fColor+=vec4(a.color,1.)*rw;fData+=vec3(.5,.5,a.rough)*rw;newGradient+=a.gradient*rw;
    }
    float fw=1.-fRoad;
    if(fw>.001){
     float patchMask=.5+.5*sin(fWorld.x*.49+fWorld.z*.29)*sin(fWorld.z*.61-fWorld.x*.43);
     float nearLayer=1.-smoothstep(35.,90.,eyeDistance);
     float rock=smoothstep(.13,.48,1.-N.y)*.95;
     float shoulder=smoothstep(.57,.84,fBank)*nearLayer*(1.-rock)*.85;
     float roots=step(.5,nw_detail)*smoothstep(.38,.72,1.-fShade)*smoothstep(.55,.88,patchMask)*nearLayer*.55*(1.-rock)*(1.-shoulder);
     float leaves=smoothstep(.24,.72,patchMask)*.90*(1.-rock)*(1.-shoulder);
     NWLayer a;
     if(rock>.94)a=nwLayerPrepared(6,2.65,fWorld,N,weights,surfaceView,dxW,dyW,newRelief);
     else{
      a=nwLayerPrepared(2,2.0,fWorld,N,weights,surfaceView,dxW,dyW,newRelief);
      if(leaves>.002)a=nwMix(a,nwLayerPrepared(3,2.0,fWorld,N,weights,surfaceView,dxW,dyW,newRelief),leaves);
      if(roots>.004)a=nwMix(a,nwLayerPrepared(4,1.8,fWorld,N,weights,surfaceView,dxW,dyW,newRelief),roots);
      if(shoulder>.002)a=nwMix(a,nwLayerPrepared(5,1.25,fWorld,N,weights,surfaceView,dxW,dyW,newRelief),shoulder);
      if(rock>.002)a=nwMix(a,nwLayerPrepared(6,2.65,fWorld,N,weights,surfaceView,dxW,dyW,newRelief),rock);
     }
     fColor+=vec4(a.color,1.)*fw;fData+=vec3(.5,.5,a.rough)*fw;newGradient+=a.gradient*fw;
    }
   }
   }
   // The terrain texture was photographed brown. Neutralise the saturated
   // orange cast and give the gravel/forest a cool, rain-soaked palette.
   // Actual photo texture, reused at a finer scale for small aggregate.
   // Fade with distance to avoid sparkle and unnecessary far sampling.
   float fNear=(1.-smoothstep(16.,46.,eyeDistance))*nw_detail*fRoad;
   if(fNear>.001){
    vec3 chips=textureGrad(forest_verge,fUV*3.1,fDx*3.1,fDy*3.1).rgb;
    float detail=dot(chips,vec3(.2126,.7152,.0722));
    fColor.rgb*=mix(1.,.78+detail*1.2,fNear*(.30+.16*fRoad));
    ${mobile?"":"vec2 chipsN=textureGrad(forest_verge_nr,fUV*3.1,fDx*3.1,fDy*3.1).rg; fData.rg=mix(fData.rg,clamp(fData.rg+(chipsN-.5)*.62,0.,1.),fNear*.62);"}
   }
   float lum=dot(fColor.rgb,vec3(.2126,.7152,.0722));
   vec3 tint=mix(mix(vec3(.86,.85,.77),vec3(1.0,.94,.83),nw_detail),vec3(1.08,1.01,.91),fRoad);
   float macro=.87+.13*sin(fWorld.x*.17+fWorld.z*.12)*sin(fWorld.z*.15-fWorld.x*.11);
   float canopy=mix(1.,smoothstep(.06,.98,fShade),nw_shadowStrength<0.? .24:mix(.68,.57,nw_shadowStrength));
   fColor.rgb=mix(vec3(lum),fColor.rgb,.96)*tint*macro*canopy*mix(1.,.75+.40*microHeight,reliefFade);
   float wet=max(forestCover,0.);
   fColor.rgb*=(1.-.30*wet)*(1.-worn*(.10+.09*wet)-(tread-worn*fineTread*.30)*.34-rut*(.14+.12*wet)-liveTread*.32+rutLip*.035);
   fColor.rgb*=mix(vec3(.94,.97,.99),vec3(.86,.90,.93),fRoad);
   float fPool=0.;
   if(wet>=.01&&fRoad>0.){
   float basin=sin(.91*fWorld.x+.38*fWorld.z)+sin(.61*fWorld.z-.47*fWorld.x)+.38*sin(2.07*fWorld.x-.82*fWorld.z);
   float shore=.10*sin(fWorld.x*9.1+fWorld.z*2.7)*sin(fWorld.z*7.9-fWorld.x*3.1)+.055*sin(fWorld.x*17.+fWorld.z*13.);
   fPool=smoothstep(-.02,.52,basin-1.86+wet*.93+shore+rut*.62+worn*.16)*fRoad;
   if(fPool>0.&&nw_wetReflections<1.){
   float fGrazing=1.-abs(normalize(cameraPosition-fWorld).y);
   vec3 fReflection=vec3(.084,.115,.124)*(.30+.70*pow(fGrazing,3.))*mix(.65,1.,fShade);
   fColor.rgb=mix(fColor.rgb,fReflection,fPool*.56*(1.-nw_wetReflections));
   }}
   if(forestCover<0.)fColor.rgb=mix(fColor.rgb,vec3(.76,.83,.88)*(.75+lum*.25),sqrt(-forestCover)*.93);
   diffuseColor*=fColor;
  `)
  .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
   reflectedLight.indirectDiffuse*=mix(1.,mix(.35,1.,fShade),nw_detail*(nw_shadowStrength<0.? .25:1.));
  `)
  .replace('#include <roughnessmap_fragment>',`float roughnessFactor=mix(clamp(fData.b*(1.-.33*wet)*(1.-rut*.20-worn*.10),.35,1.),mix(.29,.085,nw_wetReflections),fPool);`)
  .replace('#include <opaque_fragment>',`
   if(nw_debug>1.5){
    float shadowView=1.;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
     DirectionalLightShadow nwS=directionalLightShadows[0];
     shadowView=getShadow(directionalShadowMap[0],nwS.shadowMapSize,nwS.shadowIntensity,nwS.shadowBias,nwS.shadowRadius,vDirectionalShadowCoord[0]);
    #endif
    outgoingLight=vec3(shadowView);
   }
   #include <opaque_fragment>
   if(nw_ssrMask>.5)gl_FragColor.a=1.-fPool*.9;
  `)
  .replace('#include <normal_fragment_maps>',`
   vec2 fN=(fData.rg*2.-1.)*mix(1.13+reliefFade*.58,.22,fPool);
   if(nw_wetReflections>.5&&fPool>.001){
    float ripple=sin(fWorld.x*19.+fWorld.z*13.+nw_clock*3.)*sin(fWorld.z*22.-nw_clock*4.);
    fN+=vec2(ripple,ripple*.72)*fPool*.034;
   }
   vec3 fMapN=vec3(fN,sqrt(max(.002,1.-dot(fN,fN))));
   normal=normalize(tbn*fMapN+mat3(viewMatrix)*newGradient*mix(1.35,.20,fPool));
  `);
 };
 m.customProgramCacheKey=()=> 'pinevale-pbr-v8-'+(mobile?'mobile':'pc');
 return m;
}
function nodeTerrain(tex,weather,mobile,quality){
 const m=new MeshStandardNodeMaterial({roughness:.92,metalness:0});m.name='Pinevale terrain PBR (TSL)';
 const sourceBlend=attribute('surfaceBlend','vec3'),baseUV=uv(),{x,z}=positionWorld;
 const relief=reference('relief','float',quality),reliefFade=smoothstep(20,46,cameraPosition.sub(positionWorld).length()).oneMinus().mul(relief);
 // Explicit distance mip on the node raymarch avoids derivative use inside
 // non-uniform WebGPU branching. The final color/normal samples remain mipmapped.
 const heightMip=cameraPosition.sub(positionWorld).length().mul(.11).max(1).log2().clamp(0,3);
 const surfaceN=normalWorldGeometry;
 const layer=sourceBlend.r.greaterThan(.52).select(sourceBlend.g.greaterThan(.63).select(1,0),sourceBlend.b.greaterThan(.54).select(3,2));
 const hscale=layer.equal(0).select(.72,layer.equal(1).select(.55,layer.equal(2).select(.88,1.08)));
 const ht=q=>{const h=texture(tex.terrain_height,q.mul(hscale)).level(heightMip).toVar();return layer.equal(0).select(h.r,layer.equal(1).select(h.g,layer.equal(2).select(h.b,h.a.sub(32/255).div(.875).clamp(0,1))));};
 const reliefUV=Fn(()=>{
  const p=baseUV.toVar(),micro=float(.5).toVar();
  If(reliefFade.greaterThan(.005),()=>{
   const V=cameraPosition.sub(positionWorld).normalize(),g=surfaceN,n=g.y.lessThan(0).select(g.negate(),g);
   const shift=V.xz.div(V.dot(n).max(.33)).mul(.025).mul(reliefFade).clamp(-.055,.055);
   micro.assign(ht(p));
   If(relief.lessThan(.7),()=>{p.addAssign(shift.mul(micro.sub(.5)));}).Else(()=>{
    const q=p.add(shift.mul(.5)).toVar(),prev=q.toVar(),ray=float(0).toVar(),h=ht(q).toVar(),before=h.toVar();
    for(let i=0;i<6;i++)If(ray.lessThan(h.oneMinus()),()=>{prev.assign(q);before.assign(h);q.subAssign(shift.div(6));ray.addAssign(1/6);h.assign(ht(q));});
    const a=ray.sub(h.oneMinus()),b=before.oneMinus().sub(ray.sub(1/6));
    p.assign(mix(q,prev,a.div(a.add(b).max(.0001)).clamp(0,1)));micro.assign(h);
   });
  });
  return vec3(p,micro);
 })().toVar();
 const p=reliefUV.xy;
 const detail=reference('detail','float',quality),wetRefl=reference('wetReflections','float',quality),shadowStrength=reference('shadowStrength','float',quality);
 const nwPatch=sin(x.mul(.67).add(sin(z.mul(.41)).mul(1.5))).mul(sin(z.mul(.76).add(x.mul(.31))));
 const edge=texture(tex.verge,p.mul(1.08)).g.sub(.48).mul(.55).mul(sourceBlend.r.mul(Math.PI).sin()).mul(detail);
 const offset=attribute('valeTrackOffset','float');
 // Keep derivatives outside divergent branches. The forest floor needs no
 // tire pattern, and the grooves disappear below the pixel footprint.
 const footprint=vec2(offset.dFdx(),z.dFdx()).length().max(vec2(offset.dFdy(),z.dFdy()).length());
 const fineTread=smoothstep(.035,.13,footprint).oneMinus().toVar();
 const traffic=Fn(()=>{
  const result=vec3(0).toVar();
  If(sourceBlend.r.greaterThan(.001),()=>{
   const {wear,lug,lip}=valeTrackNodes(offset,z,fineTread);
   result.assign(vec3(wear,lug,lip).mul(sourceBlend.r));
  });
  return result;
 })().toVar();
 const worn=traffic.x,tread=traffic.y,lip=traffic.z;
 const rut=smoothstep(.001,.028,attribute('valeDeformation','float')).mul(sourceBlend.r);
 const info=attribute('valeRutInfo','vec4'),direction=info.xy.div(info.xy.length().max(.001));
 const phase=positionWorld.xz.dot(direction).mul(52.3598776).add(rut.oneMinus().mul(.95));
 const wave=sin(phase).mul(info.z).add(phase.cos().mul(info.w));
 const liveTread=rut.mul(smoothstep(-.32,.32,wave).sub(.47)).mul(fineTread);
 const blend=vec3(sourceBlend.r.add(edge).clamp(),sourceBlend.g.mul(.27).max(worn.mul(.78)).max(rut.mul(.92)),sourceBlend.b.add(nwPatch.mul(.24).mul(detail)).clamp());
 const trackUV=vec2(offset.div(2.5),z.div(2.7));
 const sample=(name,i)=>texture(tex[name],name==='mud'||name==='mud_nr'?trackUV:p.mul(scales[i]));
 const bankMix=mix(blend.b,blend.b.mul(.72).add(nwPatch.mul(.10)).clamp(0,.85),detail);
 const weights=(a,b,c,d)=>mix(mix(c,d,bankMix),mix(mix(a,d,mix(blend.g.oneMinus().mul(.22).add(.20),blend.g.oneMinus().mul(.24).add(.25),detail)),b,blend.g.mul(mix(.78,.44,detail))),blend.r);
 const legacyColor=weights(sample('gravel',0),sample('mud',1),sample('ground',2),sample('verge',3)).rgb;
 const shade=attribute('forestShade','float'),near=smoothstep(16,46,cameraPosition.sub(positionWorld).length()).oneMinus().mul(detail).mul(blend.r);
 const cover=reference('cover','float',weather),wet=cover.max(0);
 const layers=nodeGroundLayers(tex,detail,relief,blend,shade,wet).toVar(),coverage=layers[2].y.clamp(0,1);
 const blendColor=legacyColor.mul(coverage.oneMinus()).add(layers[0]);
 const chips=texture(tex.verge,p.mul(3.1)).rgb.dot(vec3(.2126,.7152,.0722));
 const color=blendColor.mul(mix(1,chips.mul(1.2).add(.78),near.mul(blend.r.mul(.16).add(.30))));
 const legacyData=weights(sample('gravel_nr',0),sample('mud_nr',1),sample('ground_nr',2),sample('verge_nr',3)).rgb;
 const data=legacyData.mul(coverage.oneMinus()).add(vec3(coverage.mul(.5),coverage.mul(.5),layers[2].x));
 const lum=color.dot(vec3(.2126,.7152,.0722));
 const tint=mix(mix(vec3(.86,.85,.77),vec3(1,.94,.83),detail),vec3(1.08,1.01,.91),blend.r);
 const macro=sin(x.mul(.17).add(z.mul(.12))).mul(sin(z.mul(.15).sub(x.mul(.11)))).mul(.13).add(.87);
 const basin=sin(x.mul(.91).add(z.mul(.38))).add(sin(z.mul(.61).sub(x.mul(.47)))).add(sin(x.mul(2.07).sub(z.mul(.82))).mul(.38));
 const shore=sin(x.mul(9.1).add(z.mul(2.7))).mul(sin(z.mul(7.9).sub(x.mul(3.1)))).mul(.10).add(sin(x.mul(17).add(z.mul(13))).mul(.055));
 const pool=Fn(()=>{
  const value=float(0).toVar();
  If(wet.greaterThan(.01).and(blend.r.greaterThan(0)),()=>{
   value.assign(smoothstep(-.02,.52,basin.sub(1.86).add(wet.mul(.93)).add(shore).add(rut.mul(.62)).add(worn.mul(.16))).mul(blend.r));
  });
  return value;
 })().toVar();
 const grazing=cameraPosition.sub(positionWorld).normalize().y.abs().oneMinus();
 const reflection=vec3(.084,.115,.124).mul(grazing.pow(3).mul(.70).add(.30)).mul(mix(.65,1,shade));
 const base=mix(vec3(lum),color,.96).mul(tint).mul(macro).mul(mix(1,smoothstep(.06,.98,shade),shadowStrength.lessThan(0).select(.24,mix(.68,.57,shadowStrength)))).mul(wet.mul(-.30).add(1)).mul(worn.mul(wet.mul(.09).add(.10)).negate().add(1).sub(tread.sub(worn.mul(fineTread).mul(.30)).mul(.34)).sub(rut.mul(wet.mul(.12).add(.14))).sub(liveTread.mul(.32)).add(lip.mul(.035))).mul(mix(vec3(.94,.97,.99),vec3(.86,.90,.93),blend.r)).mul(mix(1,reliefUV.z.mul(.40).add(.75),reliefFade));
 const rainy=mix(base,reflection,pool.mul(.56).mul(wetRefl.oneMinus()));
 m.colorNode=vec4(mix(rainy,vec3(.76,.83,.88).mul(lum.mul(.25).add(.75)),cover.negate().max(0).sqrt().mul(.93)),1);
 m.roughnessNode=mix(data.b.mul(wet.mul(-.33).add(1)).mul(rut.mul(-.20).sub(worn.mul(.10)).add(1)).clamp(.35,1),mix(.29,.085,wetRefl),pool);
 const rg=mobile?data.rg:mix(data.rg,data.rg.add(texture(tex.verge_nr,p.mul(3.1)).rg.sub(.5).mul(.62)).clamp(0,1),near.mul(.62));
 const clock=reference('clock','float',quality),ripple=sin(x.mul(19).add(z.mul(13)).add(clock.mul(3))).mul(sin(z.mul(22).sub(clock.mul(4))));
 const n=rg.mul(2).sub(1).mul(mix(reliefFade.mul(.58).add(1.13),.22,pool)).add(vec2(ripple,ripple.mul(.72)).mul(pool).mul(.034).mul(wetRefl));
 const legacyNormal=normalMap(vec3(n.mul(.5).add(.5),max(.002,n.dot(n).oneMinus()).sqrt().mul(.5).add(.5)),vec2(1));
 m.normalNode=legacyNormal.add(cameraViewMatrix.mul(vec4(layers[1],0)).xyz.mul(mix(1.35,.20,pool))).normalize();
 const shadowView=property('float','pinevaleShadowView');
 const original=m.setupLightingModel.bind(m);
 m.setupLightingModel=builder=>{
  const model=localLighting(original(builder)),direct=model.direct.bind(model),indirect=model.indirect.bind(model);
  shadowView.assign(1);
  model.direct=(data,b)=>{
   if(data.lightNode?.light?.userData.pinevaleSun&&data.lightNode.shadowNode&&b.object.receiveShadow)shadowView.assign(vec3(data.lightNode.shadowNode).r);
   direct(data,b);
  };
  model.indirect=b=>{
   indirect(b);
   b.context.reflectedLight.indirectDiffuse.mulAssign(mix(1,mix(.35,1,shade),detail.mul(shadowStrength.lessThan(0).select(.25,1))));
  };
  return model;
 };
 // Encode the wet-puddle coverage in the opaque beauty buffer, as in GLSL.
 const mask=reference('ssrMask','float',quality),debug=reference('debug','float',quality);
 m.outputNode=vec4(debug.greaterThan(1.5).select(vec3(shadowView),output.rgb),mask.greaterThan(.5).select(pool.mul(-.9).add(1),output.a));
 return m;
}
export function createForestSky(scene){
 const g=new T.SphereGeometry(720,64,32),p=g.attributes.position,colors=[];
 const horizon=new T.Color(0xa6babc),zenith=new T.Color(0x829aa5),dark=new T.Color(0x859b9a),c=new T.Color();
 for(let i=0;i<p.count;i++){
  const h=p.getY(i)/720,az=Math.atan2(p.getZ(i),p.getX(i));
  c.copy(horizon).lerp(zenith,T.MathUtils.smoothstep(h,0,.92));
  const cloud=.94+.06*Math.sin(az*5+h*8)*Math.cos(az*3-h*19);
  c.multiplyScalar(cloud);if(h<0)c.lerp(dark,T.MathUtils.smoothstep(-h,0,.25));colors.push(c.r,c.g,c.b);
 }
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide,depthWrite:false,fog:false,toneMapped:false});
 const mesh=new T.Mesh(g,mat);mesh.frustumCulled=false;mesh.renderOrder=100;scene.add(mesh);
 return {mesh,prepareSky(){},probeSky:{value:false}};
}
