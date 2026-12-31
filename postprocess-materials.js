import {compositeVolumeNode} from './volume-render.js?v=volume-half1';
import {speedMotionNode} from './speed-motion.js';
import {WATER_IOR,WATER_F0,LENS_BEND,LENS_REFLECT,LENS_ENV_MIX,LENS_BLUR} from './lens-optics.js';
import {Vector2,Vector3,Matrix4,DataTexture} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {texture,uniformTexture,uniform,uv,vec2,vec3,vec4,float,ivec2,Loop,Break,smoothstep,luminance,textureSize,Fn,If,max,abs,mix,clamp,sqrt,dot,refract,reflect,screenCoordinate,screenSize,acesFilmicToneMapping,sRGBTransferOETF} from 'three/tsl';

import {fxaa} from 'three/addons/tsl/display/FXAANode.js';

// Fullscreen filters retain the original sample positions and coefficients.
function material(fragmentNode,uniforms){
 const m=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false});
 m.fragmentNode=fragmentNode;m.uniforms=uniforms;return m;
}
export function bloomNodeFilters(near,mid,far){
 const v=uv(),source=texture(near),stepUV=uniform(new Vector2());
 const vehicleAO=uniformTexture(mid),useAO=uniform(false);
 const extract=material(Fn(()=>{
  const c=sceneColor(source,vehicleAO,useAO).rgb;
  return vec4(c.mul(smoothstep(.90,.91,luminance(c))),1);
 })(),{source,vehicleAO,useAO});
 const downSource=texture(near),d=stepUV,e=vec2(d.x,d.y.negate());
 const taps=(tex,d,e)=>tex.sample(v.add(d)).rgb.add(tex.sample(v.sub(d)).rgb).add(tex.sample(v.add(e)).rgb).add(tex.sample(v.sub(e)).rgb);
 const down=material(vec4(downSource.sample(v).rgb.mul(4).add(taps(downSource,d,e)).mul(.125),1),{source:downSource,stepUV});
 const smallBlur=texture(near),mediumBlur=texture(mid),wideBlur=texture(far);
 const blur=(tex,r)=>{const d=float(r).div(vec2(textureSize(tex,0)));return taps(tex,d,vec2(d.x,d.y.negate())).mul(.25);};
 const combined=material(vec4(blur(smallBlur,.5).mul(.34).add(blur(mediumBlur,.85).mul(.26)).add(blur(wideBlur,1.35).mul(.40)),1),{smallBlur,mediumBlur,wideBlur});
 return {extract,down,mix:combined};
}

// Depth-aware optics: identical eight taps, circle of confusion and grade.
export function opticsNodeMaterial(u){
 const beauty=texture(u.beauty.value),depthMap=texture(u.depthMap.value);
 const n={beauty,depthMap};
 for(const [key,entry] of Object.entries(u))if(!(key in n))n[key]=uniform(entry.value);
 const v=uv(),{pixel,nearPlane,farPlane,focus,amount,radius,grade,miniature,gradeTint,haze}=n;
 const zAt=p=>nearPlane.mul(farPlane).div(max(.00001,farPlane.sub(depthMap.sample(p).r.mul(farPlane.sub(nearPlane)))));
 const coc=Fn(([z])=>{
  const nearBlur=float(1).sub(smoothstep(max(.25,focus.mul(.22)),max(.5,focus.sub(3.4)),z));
  const farBlur=smoothstep(focus.add(3),focus.mul(1.95).add(4),z).toVar();
  If(miniature.greaterThan(.5),()=>{farBlur.mulAssign(float(1).sub(smoothstep(max(28,focus.mul(2.8)),max(70,focus.mul(5.4)),z)));});
  return z.greaterThan(farPlane.mul(.40)).select(float(0),max(nearBlur,farBlur).mul(amount));
 });
 const fragment=Fn(()=>{
  const z=zAt(v).toVar(),b=coc(z).toVar(),sharp=beauty.sample(v).rgb.toVar(),col=sharp.toVar();
  If(b.greaterThan(.005),()=>{
   const r=pixel.mul(radius).mul(sqrt(b)),sum=sharp.toVar(),total=float(1).toVar();
   for(const [x,y] of [[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]]){
    const p=clamp(v.add(r.mul(vec2(x,y))),pixel.mul(.5),vec2(1).sub(pixel.mul(.5)));
    const sz=zAt(p).toVar();
    const similar=float(1).sub(smoothstep(max(.25,z.mul(.045)),max(1,z.mul(.17)),abs(sz.sub(z))));
    const w=similar.mul(smoothstep(0,max(.001,b.mul(.6)),coc(sz))).toVar();
    sum.addAssign(beauty.sample(p).rgb.mul(w));total.addAssign(w);
   }
   col.assign(mix(sharp,sum.div(total),b.mul(.9)));
  });
  const lum=dot(col,vec3(.2126,.7152,.0722));
  col.assign(mix(col,mix(vec3(lum),col,1.10).mul(gradeTint),grade));
  const distanceHaze=smoothstep(12,85,z).mul(float(1).sub(smoothstep(180,340,z))).mul(haze);
  return vec4(max(mix(col,vec3(.048,.060,.094),distanceHaze),vec3(0)),1);
 })();
 return material(fragment,n);
}

// Shared by the inline output and the post-FXAA display pass.
function applyPalette(c,amount,v){
 const b2=p=>p.x.mul(2).add(p.y.mul(3)).sub(p.x.mul(p.y).mul(4));
   const l=dot(c,vec3(.2126,.7152,.0722));
   // GLSL gl_FragCoord uses a bottom-left origin, unlike WebGPU.
   const coord=vec2(screenCoordinate.x,screenSize.y.sub(screenCoordinate.y)).floor();
   const hash=dot(coord,vec2(12.9898,78.233)).sin().mul(43758.5453).fract();
   const noise=hash.sub(.5).mul(float(.008).add(float(.025).mul(float(1).sub(smoothstep(.15,.82,l)))));
   const p=coord.mod(4),threshold=b2(p.mod(2)).mul(4).add(b2(p.mul(.5).floor())).add(.5).div(16);
   const quant=clamp(c.add(noise),0,1).mul(63).add(threshold).floor().div(63);
   const vignette=float(1).sub(smoothstep(.22,.72,v.sub(.5).mul(vec2(1,.8)).length()).mul(.24));
   return vec4(mix(c,quant,amount.mul(.78)).mul(mix(1,vignette,amount)),1);
}
// AO multiplies scene radiance before bloom, ACES and the display transfer.
// When a pass is disabled it can bind the source as a placeholder. Keep
// those bindings independent so later toggles can replace just one input.
function sceneColor(source,vehicleAO,useAO){
 const color=source.sample(uv()).toVar();
 If(useAO,()=>{color.rgb.mulAssign(vehicleAO.sample(uv()).r);});
 return color;
}
export function outputNodeMaterial(source,exposure=1.13,glow=source,ao=source,clean=false,shared=null,depthMap=null,volume=null){
 const tDiffuse=shared?.tDiffuse??uniformTexture(source),toneMappingExposure=shared?.toneMappingExposure??uniform(exposure);
 const roadGlow=shared?.roadGlow??uniformTexture(glow),glowAmount=shared?.glowAmount??uniform(0),inlinePalette=shared?.inlinePalette??uniform(0),sharpness=shared?.sharpness??uniform(0),forestGrade=shared?.forestGrade??uniform(0);
 const vehicleAO=shared?.vehicleAO??uniformTexture(ao),useAO=shared?.useAO??uniform(false),forestDebug=shared?.forestDebug??uniform(0);
 const flatLens=new DataTexture(new Uint8Array([128,128,0,0]),1,1);flatLens.needsUpdate=true;
 const lensMap=shared?.lensMap??uniformTexture(flatLens),lensEnabled=shared?.lensEnabled??uniform(false);
 const ssrEnabled=shared?.ssrEnabled??uniform(false),ssrProjection=shared?.ssrProjection??uniform(new Matrix4()),ssrInvProjection=shared?.ssrInvProjection??uniform(new Matrix4()),ssrNormal=shared?.ssrNormal??uniform(new Vector3());
 const ssrDepth=depthMap?texture(depthMap):null;
 const volResult=volume?(shared?.volResult??uniformTexture(volume.result)):null;
 const volExposure=shared?.volExposure??uniform(1),volNearFar=shared?.volNearFar??uniform(new Vector2()),volStrength=shared?.volStrength??uniform(0);
 const speedBlur=shared?.speedBlur??uniform(0),blurShutter=shared?.blurShutter??uniform(1),blurPrevious=shared?.blurPrevious??uniform(new Matrix4()),blurInverse=shared?.blurInverse??uniform(new Matrix4()),blurNearFar=shared?.blurNearFar??uniform(new Vector2());
 const fragment=Fn(()=>{
  const c=tDiffuse.sample(uv()).toVar();
  if(ssrDepth)c.rgb.assign(speedMotionNode(c.rgb,tDiffuse,ssrDepth,speedBlur,blurShutter,blurPrevious,blurInverse,blurNearFar));
  If(sharpness.greaterThan(0),()=>{
   const v=uv(),d=vec2(1).div(vec2(textureSize(tDiffuse,0)));
   const dx=vec2(d.x,0),dy=vec2(0,d.y);
   const avg=tDiffuse.sample(v.add(dx)).rgb.add(tDiffuse.sample(v.sub(dx)).rgb)
    .add(tDiffuse.sample(v.add(dy)).rgb).add(tDiffuse.sample(v.sub(dy)).rgb).mul(.25);
   const l=luminance(c.rgb).toVar();
   const gain=l.sub(luminance(avg)).div(l.add(.015)).clamp(-.28,.28);
   c.rgb.mulAssign(gain.mul(sharpness).add(1));
  });
  // The lens map is top-left oriented, like QuadMesh UVs, with RG as the
  // signed normal and alpha as coverage. Only droplets need extra HDR taps.
  If(lensEnabled,()=>{
   const v=uv(),bead=lensMap.sample(v).toVar();
   If(bead.a.greaterThan(.02),()=>{
    const sz=vec2(textureSize(tDiffuse,0)),aspect=vec2(sz.y.div(sz.x),1);
    const xy=bead.rg.mul(2).sub(1).toVar();
    xy.divAssign(max(1,xy.length().div(.999)));
    const n=vec3(xy,sqrt(max(.001,float(1).sub(dot(xy,xy))))).toVar(),ray=vec3(0,0,-1);
    const transmitted=refract(ray,n,1/WATER_IOR).toVar();
    const lever=mix(.20,1,bead.b).mul(LENS_BEND);
    const q=v.add(transmitted.xy.div(max(.35,transmitted.z.negate())).mul(lever).mul(aspect)).clamp(0,1);
    const blur=aspect.mul(LENS_BLUR).mul(mix(.5,1.3,bead.b));
    const bent=tDiffuse.sample(q).rgb.mul(.64).add(tDiffuse.sample(q.add(blur).clamp(0,1)).rgb.mul(.18)).add(tDiffuse.sample(q.sub(blur).clamp(0,1)).rgb.mul(.18));
    const fresnel=float(WATER_F0).add(float(1).sub(n.z).pow(5).mul(1-WATER_F0));
    const environment=vec2(.5).add(reflect(ray,n).xy.mul(LENS_REFLECT));
    const rq=mix(v,environment,LENS_ENV_MIX).clamp(0,1);
    const transmission=float(.985).sub(float(1).sub(n.z).pow(1.3).mul(.22));
    const water=mix(bent.mul(transmission),tDiffuse.sample(rq).rgb,fresnel);
    c.rgb.assign(mix(c.rgb,water,smoothstep(.02,.85,bead.a)));
   });
  });
  if(ssrDepth)If(ssrEnabled.and(c.a.lessThan(.96)).and(c.a.greaterThan(.08)),()=>{
   const size=vec2(textureSize(ssrDepth,0));
   const rawAt=p=>ssrDepth.load(ivec2(p.mul(size).floor().clamp(vec2(0),size.sub(1)))).r;
   const point=(p,d)=>{const h=ssrInvProjection.mul(vec4(p.flipY().mul(2).sub(1),d,1)).toVar();return h.xyz.div(h.w);};
   const raw=rawAt(uv()).toVar(),p=point(uv(),raw).toVar();
   If(p.z.negate().lessThan(45).and(raw.lessThan(.999999)),()=>{
    const n=ssrNormal.normalize(),ray=reflect(p.normalize(),n).toVar();
    const fresnel=n.dot(p.normalize().negate()).clamp(0,1).oneMinus().pow(5).mul(.98).add(.02);
    Loop({start:1,end:13},({i})=>{
     const t=float(i).pow(2).mul(.145).add(.30),q=p.add(ray.mul(t)).toVar();
     If(q.z.greaterThan(-.15),()=>{Break();});
     const clip=ssrProjection.mul(vec4(q,1)).toVar(),sampleUV=clip.xy.div(clip.w).mul(.5).add(.5).flipY().toVar();
     If(sampleUV.lessThan(vec2(.01)).any().or(sampleUV.greaterThan(vec2(.99)).any()),()=>{Break();});
     const d=rawAt(sampleUV).toVar(),delta=point(sampleUV,d).z.sub(q.z).toVar();
     If(delta.greaterThan(0).and(delta.lessThan(t.mul(.07).add(.6))).and(d.lessThan(.999999)),()=>{
      const edge=sampleUV.min(sampleUV.oneMinus()),weight=smoothstep(.01,.12,edge.x.min(edge.y)).mul(smoothstep(8,21,t).oneMinus());
      c.rgb.assign(mix(c.rgb,tDiffuse.sample(sampleUV).level(0).rgb,weight.mul(fresnel).mul(c.a.oneMinus()).mul(.82)));
      Break();
     });
    });
   });
  });
  if(volume&&ssrDepth)If(volStrength.greaterThan(0),()=>{
   c.rgb.assign(compositeVolumeNode(c.rgb,ssrDepth,volResult,volNearFar,volExposure));
  });
  If(useAO,()=>{c.rgb.mulAssign(vehicleAO.sample(uv()).r);});
  If(glowAmount.greaterThan(0),()=>{c.rgb.addAssign(roadGlow.sample(uv()).rgb.mul(glowAmount));});
  const result=vec4(sRGBTransferOETF(acesFilmicToneMapping(c.rgb,toneMappingExposure)),1).toVar();
  If(forestGrade.greaterThan(0),()=>{
   const l=luminance(result.rgb),contrast=l.sub(.5).mul(1.05).add(.5).clamp(0,1);
   const graded=result.rgb.mul(contrast.div(max(.035,l)));
   const cool=mix(graded,graded.mul(vec3(.92,1.025,1.045)),smoothstep(.20,.75,l).oneMinus().mul(.65));
   const vignette=smoothstep(.35,.76,uv().sub(.5).mul(vec2(1,.85)).length()).mul(.025).oneMinus();
   result.rgb.assign(mix(result.rgb,cool.mul(vignette).clamp(0,1),forestGrade));
  });
  If(forestDebug.greaterThan(.5),()=>{result.rgb.assign(vec3(useAO.select(vehicleAO.sample(uv()).r,1)));});
  if(!clean)If(inlinePalette.greaterThan(0),()=>{result.assign(applyPalette(result.rgb.toVar(),inlinePalette,uv()));});
  return result;
 })();
 return material(fragment,{tDiffuse,toneMappingExposure,roadGlow,glowAmount,vehicleAO,useAO,inlinePalette,sharpness,forestGrade,forestDebug,lensMap,lensEnabled,ssrEnabled,ssrProjection,ssrInvProjection,ssrNormal,speedBlur,blurShutter,blurPrevious,blurInverse,blurNearFar,...(volume?{volResult,volExposure,volNearFar,volStrength}:{})});
}

// Display-space FXAA and palette, matching NightshiftDisplay. The final
// target must not apply another sRGB transfer to these encoded values.
export function displayNodeMaterial(source,coverage,clean=false,shared=null){
 const tDiffuse=shared?.tDiffuse??uniformTexture(source),carMask=shared?.carMask??uniformTexture(coverage),resolution=shared?.resolution??uniform(new Vector2(1,1));
 const amount=shared?.amount??uniform(1),fxaaScope=shared?.fxaaScope??uniform(1,'int'),v=uv();
 const filtered=fxaa(tDiffuse);
 const fragment=Fn(()=>{
  const filterPixel=fxaaScope.equal(1).toVar();
  If(fxaaScope.greaterThanEqual(2),()=>{
   const dx=vec2(resolution.x,0),dy=vec2(0,resolution.y);
   const mask=carMask.sample(v).a.toVar();
   for(const p of [v.add(dx),v.sub(dx),v.add(dy),v.sub(dy)])mask.assign(max(mask,carMask.sample(p).a));
   filterPixel.assign(mask.greaterThan(.01).equal(fxaaScope.equal(2)));
  });
  const result=tDiffuse.sample(v).toVar();
  If(filterPixel,()=>{result.assign(filtered);});
  if(!clean)If(amount.notEqual(0),()=>{
   result.assign(applyPalette(result.rgb.toVar(),amount,v));
  });
  return result;
 })();
 return material(fragment,{tDiffuse,carMask,resolution,amount,fxaaScope});
}
