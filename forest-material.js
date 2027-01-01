import * as T from 'three';
import {dummyValeRoadLayers,valeRoadGLSL,valeSurfaceNode,valeMaskNode,valePoolNode,valeSnowNode,valePackedNode,valeRoadNodes} from './vale-road-material.js';
import {groundLayerGLSL,nodeGroundLayers,dummyGroundLayers} from './forest-ground-layers.js?v=gpu2';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {localLighting} from './lighting-nodes.js';
import {attribute,uv,texture,vec2,vec3,vec4,mat3,mix,sin,smoothstep,reference,positionWorld,cameraPosition,normalMap,max,Fn,If,float,normalWorldGeometry,cameraViewMatrix,output,property} from 'three/tsl';

export const terrainQualityState=()=>({detail:1,relief:1,wetReflections:1,shadowStrength:0,ssrMask:0,clock:0,debug:0});
export function createForestTerrain(tex,weather,nodeMaterials,mobile=false,quality=terrainQualityState()){
 if(!tex.nwColorLayers||!tex.nwDataLayers)tex={...tex,...dummyGroundLayers()};
 if(!tex.valeRoadColor||!tex.valeRoadMasks)tex={...tex,...dummyValeRoadLayers()};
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
  for(const name of ['ground','verge']){
   u['forest_'+name]={value:tex[name]};u['forest_'+name+'_nr']={value:tex[name+'_nr']};
  }
  u.forestHeight={value:tex.terrain_height};
  u.nwColorLayers={value:tex.nwColorLayers};u.nwDataLayers={value:tex.nwDataLayers};
  for(const name of ['valeRoadColor','valeRoadData','valeRoadMasks'])u[name]={value:tex[name]};
  u.forestCover={get value(){return weather.cover;}};
  for(const name of ['detail','relief','wetReflections','shadowStrength','ssrMask','clock','debug'])u['nw_'+name]={get value(){return quality[name]??0;}};
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 surfaceBlend; attribute float forestShade,valeTrackOffset,valeRoadWidth,valeDeformation; attribute vec4 valeRutInfo; varying vec4 fRutInfo; varying float fTrackOffset,fRoadWidth,fDeformation; varying vec3 fBlend; varying vec3 fWorld; varying float fShade;')
   .replace('#include <begin_vertex>','#include <begin_vertex>\nfBlend=surfaceBlend; fShade=forestShade; fTrackOffset=valeTrackOffset; fRoadWidth=valeRoadWidth; fDeformation=valeDeformation; fRutInfo=valeRutInfo; fWorld=(modelMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
  varying vec3 fBlend; varying vec3 fWorld; varying float fShade,fTrackOffset,fRoadWidth,fDeformation; varying vec4 fRutInfo; uniform float forestCover,nw_ssrMask,nw_clock,nw_debug;
  #define nw_detail NW_DETAIL
  #define nw_relief NW_RELIEF
  #define nw_wetReflections NW_WETREFLECTIONS
  #define nw_shadowStrength NW_SHADOWSTRENGTH
  uniform sampler2D forest_ground,forest_verge,forestHeight;
  uniform sampler2D forest_ground_nr,forest_verge_nr;
  ${groundLayerGLSL}
  ${valeRoadGLSL}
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
   float roadDistance=abs(fTrackOffset)-fRoadWidth;
   float fRoad=1.-smoothstep(-.32,1.12,roadDistance+.14*sin(fWorld.x*2.7+fWorld.z*1.9)+.12*sin(fWorld.z*3.1));
   float fBank=clamp(fBlend.b,0.,1.);
   vec2 trackUV=vec2(fTrackOffset,fWorld.z),trackDx=dFdx(trackUV),trackDy=dFdy(trackUV);
   float pixel=max(length(trackDx),length(trackDy));
   vec4 traffic=vec4(0.);if(roadDistance<2.5)traffic=vrMask(fTrackOffset,fWorld.z);
   vec4 roadTypes=vrSurface(fWorld.z,fTrackOffset);
   float worn=traffic.r*fRoad,tread=traffic.g*fRoad;
   float rut=smoothstep(.001,.028,fDeformation)*fRoad;
   float fineTread=1.-smoothstep(.035,.13,pixel),liveTread=0.;
   if(rut>.001&&fineTread>.001){
    vec2 direction=fRutInfo.xy/max(.001,length(fRutInfo.xy));
    float a=dot(fWorld.xz,direction)*52.3598776+(1.-rut)*.95;
    float wave=sin(a)*fRutInfo.z+cos(a)*fRutInfo.w;
    liveTread=rut*(smoothstep(-.32,.32,wave)-.47)*fineTread;
   }
   // Relief mapping is confined to the near viewing cone. Off costs zero
   // height raymarch samples. UVs, not the collision mesh, are displaced.
   vec3 dxW=dFdx(fWorld),dyW=dFdy(fWorld);
   float eyeDistance=distance(cameraPosition,fWorld);
   float reliefFade=(1.-smoothstep(20.,46.,eyeDistance))*nw_relief*(1.-fRoad);
   float microHeight=.5;
   if(reliefFade>.005){
    int layer=fBank>.54?3:2;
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
   // Road and verge use photographic materials. The same surveyed width and
   // longitudinal material transition determine the wheel's contact surface.
   float nwPatch=sin(fWorld.x*.67+sin(fWorld.z*.41)*1.5)*sin(fWorld.z*.76+fWorld.x*.31);
   fBank=clamp(fBank+nwPatch*.24*nw_detail,0.,1.);
   vec3 newGradient=vec3(0.);
   float wet=max(forestCover,0.),newRelief=(1.-smoothstep(14.,42.,eyeDistance))*nw_relief;
   float close=(1.-smoothstep(30.,100.,eyeDistance));
   vec3 V=normalize(cameraPosition-fWorld);
   vec2 surfaceView=clamp(V.xz/max(.33,abs(V.y)),vec2(-2.),vec2(2.));
   if(fRoad>.001){
    VRMaterial road=vrRoad(roadTypes,traffic,wet,fWorld.xz,dxW.xz,dyW.xz,trackUV,trackDx,trackDy,surfaceView,newRelief,close);
    fColor+=vec4(road.color,1.)*fRoad;fData+=road.data.rgb*fRoad;
   }
   float shoulderW=(1.-fRoad)*(1.-smoothstep(.35,2.8,roadDistance))*(.48+.38*nw_detail);
   if(shoulderW>.001){
    VRMaterial shoulder=vrShoulder(fWorld.xz,dxW.xz,dyW.xz,surfaceView,newRelief,fBank);
    fColor+=vec4(shoulder.color,1.)*shoulderW;fData+=shoulder.data.rgb*shoulderW;
   }
   float fw=1.-fRoad-shoulderW;
   if(fw>.001){
    if(nw_detail<.001){
     vec4 a=textureGrad(forest_ground,fUV*.88,fDx*.88,fDy*.88),b=textureGrad(forest_verge,fUV*1.08,fDx*1.08,fDy*1.08);
     vec3 an=textureGrad(forest_ground_nr,fUV*.88,fDx*.88,fDy*.88).rgb,bn=textureGrad(forest_verge_nr,fUV*1.08,fDx*1.08,fDy*1.08).rgb;
     fColor+=mix(a,b,fBank)*fw;fData+=mix(an,bn,fBank)*fw;
    }else{
     vec3 N=normalize(transpose(mat3(viewMatrix))*normalize(vNormal));if(N.y<0.)N=-N;
     vec3 weights=nwWeights(N),surfaceView3=V/max(.38,dot(N,V));
     float patchMask=.5+.5*sin(fWorld.x*.49+fWorld.z*.29)*sin(fWorld.z*.61-fWorld.x*.43);
     float nearLayer=1.-smoothstep(35.,90.,eyeDistance),rock=smoothstep(.13,.48,1.-N.y)*.95;
     float shoulder=smoothstep(.57,.84,fBank)*nearLayer*(1.-rock)*.85;
     float roots=step(.5,nw_detail)*smoothstep(.38,.72,1.-fShade)*smoothstep(.55,.88,patchMask)*nearLayer*.55*(1.-rock)*(1.-shoulder);
     float leaves=smoothstep(.24,.72,patchMask)*.90*(1.-rock)*(1.-shoulder);
     NWLayer a;
     if(rock>.94)a=nwLayerPrepared(6,2.65,fWorld,N,weights,surfaceView3,dxW,dyW,newRelief);
     else{
      a=nwLayerPrepared(2,2.,fWorld,N,weights,surfaceView3,dxW,dyW,newRelief);
      if(leaves>.002)a=nwMix(a,nwLayerPrepared(3,2.,fWorld,N,weights,surfaceView3,dxW,dyW,newRelief),leaves);
      if(roots>.004)a=nwMix(a,nwLayerPrepared(4,1.8,fWorld,N,weights,surfaceView3,dxW,dyW,newRelief),roots);
      if(shoulder>.002)a=nwMix(a,nwLayerPrepared(5,1.25,fWorld,N,weights,surfaceView3,dxW,dyW,newRelief),shoulder);
      if(rock>.002)a=nwMix(a,nwLayerPrepared(6,2.65,fWorld,N,weights,surfaceView3,dxW,dyW,newRelief),rock);
     }
     fColor+=vec4(a.color,1.)*fw;fData+=vec3(.5,.5,a.rough)*fw;newGradient+=a.gradient*fw;
    }
   }
   float lum=dot(fColor.rgb,vec3(.2126,.7152,.0722));
   vec3 tint=mix(mix(vec3(.86,.85,.77),vec3(1.0,.94,.83),nw_detail),mix(vec3(1.06,1.0,.94),vec3(1.),roadTypes.z),fRoad);
   float macro=.87+.13*sin(fWorld.x*.17+fWorld.z*.12)*sin(fWorld.z*.15-fWorld.x*.11);
   float canopy=mix(1.,smoothstep(.06,.98,fShade),nw_shadowStrength<0.? .24:mix(.68,.57,nw_shadowStrength));
   fColor.rgb=mix(vec3(lum),fColor.rgb,.96)*tint*macro*canopy*mix(1.,.75+.40*microHeight,reliefFade);
   fColor.rgb*=(1.-.30*wet)*(1.-worn*(.055+.065*wet)-tread*.10-rut*(.14+.12*wet)-liveTread*.32);
   fColor.rgb*=mix(vec3(.94,.97,.99),vec3(.86,.90,.93),fRoad);
   float fPool=vrPool(traffic.b,wet)*fRoad;
   vec4 puddleData=vec4(.5,.5,.12,.5);
   if(fPool>.001){
    VRMaterial water=vrLayer(12,1.9,fWorld.xz+vec2(nw_clock*.042,nw_clock*.018),dxW.xz,dyW.xz,vec2(0.),0.);
    puddleData=water.data;
    // Dark wet ground visible through the water and uneven photographed
    // roughness. The environment reflection remains a separate PBR response.
    fColor.rgb=mix(fColor.rgb,fColor.rgb*.38+water.color*.025,fPool*.66);
    if(nw_wetReflections<1.){
     float grazing=1.-abs(normalize(cameraPosition-fWorld).y);
     vec3 reflection=vec3(.084,.115,.124)*(.26+.74*pow(grazing,3.))*mix(.65,1.,fShade);
     fColor.rgb=mix(fColor.rgb,reflection,fPool*.56*(1.-nw_wetReflections));
    }
   }
   if(forestCover<0.){
    float snow=mix(sqrt(-forestCover),vrSnow(forestCover,traffic.r),fRoad);
    VRMaterial s=vrSnowMaterial(fWorld.xz,dxW.xz,dyW.xz,trackUV,trackDx,trackDy,surfaceView,newRelief,vrPacked(traffic.r,roadTypes.z)*fRoad,traffic.g*fRoad*close);
    fColor.rgb=mix(fColor.rgb,s.color*mix(.72,1.,fShade),snow);fData=mix(fData,s.data.rgb,snow);newGradient*=1.-snow;
   }
   diffuseColor*=fColor;
  `)
  .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
   reflectedLight.indirectDiffuse*=mix(1.,mix(.35,1.,fShade),nw_detail*(nw_shadowStrength<0.? .25:1.));
  `)
  .replace('#include <roughnessmap_fragment>',`float roughnessFactor=mix(clamp(fData.b*(1.-.33*wet)*(1.-rut*.20-worn*.10),.35,1.),mix(.29,.035+.10*puddleData.b,nw_wetReflections),fPool);`)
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
   vec2 fN=(fData.rg*2.-1.)*(1.13+reliefFade*.58);
   vec3 fMapN=vec3(fN,sqrt(max(.002,1.-dot(fN,fN))));
   vec3 groundNormal=normalize(tbn*fMapN+mat3(viewMatrix)*newGradient*1.35);
   vec2 waterN=(puddleData.rg*2.-1.)*.09;
   vec3 waterNormal=normalize(mat3(viewMatrix)*vec3(waterN.x,1.,waterN.y));
   normal=normalize(mix(groundNormal,waterNormal,fPool*.94));
  `);
 };
 m.customProgramCacheKey=()=> 'pinevale-pbr-v9-photo-road-'+(mobile?'mobile':'pc');
 return m;
}
function nodeTerrain(tex,weather,mobile,quality){
 const m=new MeshStandardNodeMaterial({roughness:.92,metalness:0});m.name='Pinevale terrain PBR (TSL)';
 const sourceBlend=attribute('surfaceBlend','vec3'),baseUV=uv(),{x,z}=positionWorld;
 const offset=attribute('valeTrackOffset','float'),width=attribute('valeRoadWidth','float'),distance=offset.abs().sub(width);
 const roadWeight=smoothstep(-.32,1.12,distance.add(sin(x.mul(2.7).add(z.mul(1.9))).mul(.14)).add(sin(z.mul(3.1)).mul(.12))).oneMinus().toVar();
 const types=valeSurfaceNode(z,offset).toVar();
 const traffic=Fn(()=>{const out=vec4(0).toVar();If(distance.lessThan(2.5),()=>{out.assign(valeMaskNode(tex,z,offset));});return out;})().toVar();
 const cover=reference('cover','float',weather),wet=cover.max(0),detail=reference('detail','float',quality),relief=reference('relief','float',quality),wetRefl=reference('wetReflections','float',quality),shadowStrength=reference('shadowStrength','float',quality);
 const eyeDistance=cameraPosition.sub(positionWorld).length(),near=smoothstep(14,42,eyeDistance).oneMinus().mul(relief),close=smoothstep(30,100,eyeDistance).oneMinus();
 const nwPatch=sin(x.mul(.67).add(sin(z.mul(.41)).mul(1.5))).mul(sin(z.mul(.76).add(x.mul(.31))));
 const bank=sourceBlend.b.add(nwPatch.mul(.24).mul(detail)).clamp(),shade=attribute('forestShade','float');
 const shoulderW=roadWeight.oneMinus().mul(smoothstep(.35,2.8,distance).oneMinus()).mul(detail.mul(.38).add(.48));
 const forestW=roadWeight.add(shoulderW).oneMinus();
 const roadSampler=valeRoadNodes(tex,types,traffic,wet,offset,near,close,roadWeight),road=roadSampler.road().toVar();
 const shoulder=Fn(()=>{
  const color=vec3(0).toVar(),data=vec3(0).toVar();
  If(shoulderW.greaterThan(.001),()=>{
   const a=roadSampler.layer(6,2.6),b=roadSampler.layer(7,1.8),w=bank.mul(.75);
   color.assign(mix(a.color,b.color,w));data.assign(mix(a.data.rgb,b.data.rgb,w));
  });return mat3(color,data,vec3(0));
 })().toVar();
 // Keep the existing slope-aware forest-floor palette beyond the new verge.
 const layers=nodeGroundLayers(tex,detail,relief,vec3(0,0,bank),shade,wet).toVar(),coverage=layers[2].y.clamp(0,1);
 const legacyColor=mix(texture(tex.ground,baseUV.mul(.88)).rgb,texture(tex.verge,baseUV.mul(1.08)).rgb,bank);
 const legacyData=mix(texture(tex.ground_nr,baseUV.mul(.88)).rgb,texture(tex.verge_nr,baseUV.mul(1.08)).rgb,bank);
 const forestColor=legacyColor.mul(coverage.oneMinus()).add(layers[0]),forestData=legacyData.mul(coverage.oneMinus()).add(vec3(coverage.mul(.5),coverage.mul(.5),layers[2].x));
 const color=road[0].mul(roadWeight).add(shoulder[0].mul(shoulderW)).add(forestColor.mul(forestW));
 const data=road[1].mul(roadWeight).add(shoulder[1].mul(shoulderW)).add(forestData.mul(forestW));
 const worn=traffic.r.mul(roadWeight),tread=traffic.g.mul(roadWeight),rut=smoothstep(.001,.028,attribute('valeDeformation','float')).mul(roadWeight);
 const footprint=vec2(offset.dFdx(),z.dFdx()).length().max(vec2(offset.dFdy(),z.dFdy()).length()),fine=smoothstep(.035,.13,footprint).oneMinus();
 const info=attribute('valeRutInfo','vec4'),direction=info.xy.div(info.xy.length().max(.001));
 const phase=positionWorld.xz.dot(direction).mul(52.3598776).add(rut.oneMinus().mul(.95)),wave=sin(phase).mul(info.z).add(phase.cos().mul(info.w));
 const liveTread=rut.mul(smoothstep(-.32,.32,wave).sub(.47)).mul(fine);
 const lum=color.dot(vec3(.2126,.7152,.0722));
 const tint=mix(mix(vec3(.86,.85,.77),vec3(1,.94,.83),detail),mix(vec3(1.06,1,.94),vec3(1),types.z),roadWeight);
 const macro=sin(x.mul(.17).add(z.mul(.12))).mul(sin(z.mul(.15).sub(x.mul(.11)))).mul(.13).add(.87);
 const canopy=mix(1,smoothstep(.06,.98,shade),shadowStrength.lessThan(0).select(.24,mix(.68,.57,shadowStrength)));
 const base=mix(vec3(lum),color,.96).mul(tint).mul(macro).mul(canopy).mul(wet.mul(-.30).add(1)).mul(worn.mul(wet.mul(.065).add(.055)).negate().add(1).sub(tread.mul(.10)).sub(rut.mul(wet.mul(.12).add(.14))).sub(liveTread.mul(.32))).mul(mix(vec3(.94,.97,.99),vec3(.86,.90,.93),roadWeight));
 const pool=valePoolNode(traffic.b,wet).mul(roadWeight).toVar();
 const clock=reference('clock','float',quality);
 const wetPhoto=Fn(()=>{
  const color=vec3(0).toVar(),data=vec3(.5,.5,.12).toVar();
  If(pool.greaterThan(.001),()=>{const water=roadSampler.layer(12,1.9,roadSampler.p.add(vec2(clock.mul(.042),clock.mul(.018))),roadSampler.dx,roadSampler.dy,float(0));color.assign(water.color);data.assign(water.data.rgb);});
  return mat3(color,data,vec3(0));
 })().toVar();
 const wetBase=mix(base,base.mul(.38).add(wetPhoto[0].mul(.025)),pool.mul(.66));
 const grazing=cameraPosition.sub(positionWorld).normalize().y.abs().oneMinus();
 const reflection=vec3(.084,.115,.124).mul(grazing.pow(3).mul(.70).add(.30)).mul(mix(.65,1,shade));
 const rainy=mix(wetBase,reflection,pool.mul(.56).mul(wetRefl.oneMinus()));
 const snowFactor=mix(cover.negate().max(0).sqrt(),valeSnowNode(cover,traffic.r),roadWeight).toVar();
 const surface=Fn(()=>{
  const c=rainy.toVar(),d=data.toVar();
  If(cover.lessThan(0),()=>{
   const a=roadSampler.layer(8,3.5),b=roadSampler.layer(9,2.8,roadSampler.p,roadSampler.dx,roadSampler.dy,near.mul(.4));
   const packed=valePackedNode(traffic.r,types.z).mul(roadWeight),sc=mix(a.color,b.color,packed).toVar(),sd=mix(a.data.rgb,b.data.rgb,packed).toVar();
   const trail=traffic.g.mul(roadWeight).mul(close).mul(.85);
   If(trail.greaterThan(.001),()=>{const t=roadSampler.layer(10,2.2,roadSampler.track,roadSampler.tdx,roadSampler.tdy,float(0));sc.assign(mix(sc,t.color,trail));sd.assign(mix(sd,t.data.rgb,trail));});
   c.assign(mix(c,sc.mul(mix(.72,1,shade)),snowFactor));d.assign(mix(d,sd,snowFactor));
  });return mat3(c,d,vec3(0));
 })().toVar();
 m.colorNode=vec4(surface[0],1);
 m.roughnessNode=mix(surface[1].b.mul(wet.mul(-.33).add(1)).mul(rut.mul(-.20).sub(worn.mul(.10)).add(1)).clamp(.35,1),mix(.29,wetPhoto[1].b.mul(.10).add(.035),wetRefl),pool);
 const n=surface[1].rg.mul(2).sub(1).mul(1.13);
 const legacyNormal=normalMap(vec3(n.mul(.5).add(.5),max(.002,n.dot(n).oneMinus()).sqrt().mul(.5).add(.5)),vec2(1));
 const groundNormal=legacyNormal.add(cameraViewMatrix.mul(vec4(layers[1].mul(forestW).mul(snowFactor.oneMinus()),0)).xyz.mul(1.35)).normalize();
 const waterN=wetPhoto[1].rg.mul(2).sub(1).mul(.09),waterNormal=cameraViewMatrix.mul(vec4(vec3(waterN.x,1,waterN.y),0)).xyz.normalize();
 m.normalNode=mix(groundNormal,waterNormal,pool.mul(.94)).normalize();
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
