import {Vector2} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {texture,uniformTexture,uniform,uv,vec2,vec3,vec4,float,smoothstep,luminance,textureSize,Fn,If,max,abs,mix,clamp,sqrt,dot,screenCoordinate,screenSize,acesFilmicToneMapping,sRGBTransferOETF} from 'three/tsl';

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
export function outputNodeMaterial(source,exposure=1.13,glow=source,ao=source){
 const tDiffuse=texture(source),toneMappingExposure=uniform(exposure);
 const roadGlow=uniformTexture(glow),glowAmount=uniform(0),inlinePalette=uniform(0),sharpness=uniform(0);
 const vehicleAO=uniformTexture(ao),useAO=uniform(false);
 const fragment=Fn(()=>{
  const c=tDiffuse.sample(uv()).toVar();
  If(sharpness.greaterThan(0),()=>{
   const v=uv(),d=vec2(1).div(vec2(textureSize(tDiffuse,0)));
   const dx=vec2(d.x,0),dy=vec2(0,d.y);
   const avg=tDiffuse.sample(v.add(dx)).rgb.add(tDiffuse.sample(v.sub(dx)).rgb)
    .add(tDiffuse.sample(v.add(dy)).rgb).add(tDiffuse.sample(v.sub(dy)).rgb).mul(.25);
   const l=luminance(c.rgb).toVar();
   const gain=l.sub(luminance(avg)).div(l.add(.015)).clamp(-.28,.28);
   c.rgb.mulAssign(gain.mul(sharpness).add(1));
  });
  If(useAO,()=>{c.rgb.mulAssign(vehicleAO.sample(uv()).r);});
  If(glowAmount.greaterThan(0),()=>{c.rgb.addAssign(roadGlow.sample(uv()).rgb.mul(glowAmount));});
  const result=vec4(sRGBTransferOETF(acesFilmicToneMapping(c.rgb,toneMappingExposure)),c.a).toVar();
  If(inlinePalette.greaterThan(0),()=>{result.assign(applyPalette(result.rgb.toVar(),inlinePalette,uv()));});
  return result;
 })();
 return material(fragment,{tDiffuse,toneMappingExposure,roadGlow,glowAmount,vehicleAO,useAO,inlinePalette,sharpness});
}

// Display-space FXAA and palette, matching NightshiftDisplay. The final
// target must not apply another sRGB transfer to these encoded values.
export function displayNodeMaterial(source,coverage){
 const tDiffuse=texture(source),carMask=texture(coverage),resolution=uniform(new Vector2(1,1));
 const amount=uniform(1),fxaaScope=uniform(1,'int'),v=uv();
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
  If(amount.notEqual(0),()=>{
   result.assign(applyPalette(result.rgb.toVar(),amount,v));
  });
  return result;
 })();
 return material(fragment,{tDiffuse,carMask,resolution,amount,fxaaScope});
}
