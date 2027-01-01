import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {uniform,uniformTexture,texture,textureSize,uv,vec2,vec3,vec4,float,ivec2,Loop,Fn,If,smoothstep,mix} from 'three/tsl';
import {updateVolume,volumeGLSL} from './volumetric-preview.js?v=volume-edge2';

// Scatter and extinction remain independent of beauty color. Most of the
// image is integrated once at half resolution; near surfaces and depth
// discontinuities receive a short, depth-exact integration in the composite.
export function createVolumeRenderer(renderer,volume,supportsHDR=true){
 const node=renderer.isWebGPURenderer===true,Target=node?T.RenderTarget:T.WebGLRenderTarget;
 const target=new Target(1,1,{type:supportsHDR?T.HalfFloatType:T.UnsignedByteType,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
 volume.result=target.texture;
 const holder=node?uniform:val=>({value:val});
 const u={volMap:node?uniformTexture(volume.map):holder(volume.map),volWorld:holder(new T.Matrix4()),volInv:holder(new T.Matrix4()),volClip:holder(new T.Vector2(1,0)),volStrength:holder(0),volExposure:holder(1)};
 volume.integrationUniforms=u;
 let depth=null,material=null;
 const quad=node?new QuadMesh(null):new FullScreenQuad(null);
 function setDepth(next){
  if(depth===next&&material)return;
  depth=next;material?.dispose();
  if(node)material=nodeVolumeMaterial(volume,depth,u);
  else{
   u.volDepth={value:depth};
   material=new T.ShaderMaterial({uniforms:u,depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:volumeGLSL(volume)+'\n varying vec2 vUv;void main(){gl_FragColor=pvIntegrate(vUv);}'});
  }
  quad.material=material;
 }
 function setSize(w,h){const width=Math.ceil(w/2),height=Math.ceil(h/2);target.setSize(width,height);volume.stats.buffer=[width,height];volume.stats.renderScale=.5;}
 function render(camera,source,output,dt){
  updateVolume(volume,camera,u,dt);
  output.volStrength.value=source&&volume.enabled?u.volStrength.value:0;
  output.volExposure.value=u.volExposure.value;output.volNearFar.value.set(camera.near,camera.far);
  volume.stats.active=output.volStrength.value>0;volume.stats.exposure=u.volExposure.value;
  if(!volume.stats.active)return;
  setDepth(source);renderer.setRenderTarget(target);
  quad.render(renderer);
 }
 return {target,setSize,render};
}
function depthAt(depth,at){
 const size=vec2(textureSize(depth,0));
 return depth.load(ivec2(at.mul(size).floor().clamp(vec2(0),size.sub(1)))).r;
}
function viewPoint(u,at,raw){
 const h=u.volInv.mul(vec4(at.flipY().mul(2).sub(1),raw.mul(u.volClip.x).add(u.volClip.y),1)).toVar();
 return h.xyz.div(h.w);
}
function integrateNode(volume,u,p,steps){
 const map=u.volMap,l=volume.layout;
 return Fn(()=>{
  const dir=u.volWorld.mul(vec4(p.normalize(),0)).xyz.toVar(),eye=u.volWorld.mul(vec4(0,0,0,1)).xyz.toVar();
  const step=p.length().min(110).div(steps).toVar(),tr=float(1).toVar(),light=vec3(0).toVar();
  const fieldAt=pos=>{
   const q=pos.sub(vec2(l.minX,l.minZ)).div(l.pitch).sub(.5).clamp(vec2(0),vec2(l.nx-1,l.nz-1)).toVar();
   const slab=q.y.div(l.band).floor(),pixel=vec2(slab.mod(l.cols).mul(l.nx).add(q.x),slab.div(l.cols).floor().mul(l.band+2).add(q.y.mod(l.band)).add(1));
   return map.sample(pixel.add(.5).div(vec2(l.width,l.height))).level(0);
  };
  const decode=packed=>packed.dot(vec2(65280,255)).div(65535).mul(256).sub(128);
  const phase=dir.dot(vec3(67,66,-34).normalize()).max(0).pow(3).mul(6.2).add(.09);
  Loop({start:0,end:steps},({i})=>{
   const dist=float(i).add(.5).mul(step).toVar(),q=eye.add(dir.mul(dist)).toVar();
   const ground=decode(fieldAt(q.xz).rg),height=q.y.sub(ground).max(0).toVar();
   const projected=q.xz.sub(vec2(67,-34).div(66).mul(q.y));
   const blocker=decode(fieldAt(projected).ba),softness=dist.mul(.012).min(1.4).add(.35).add(step.mul(.16).min(1.15));
   const sun=mix(.07,1,smoothstep(softness.negate(),softness,q.y.sub(blocker)));
   let density;
   if(volume.rendering==='baked')density=height.mul(-.075).exp().mul(.005);
   else {const grain=q.x.mul(3.1).add(q.z.mul(2.7).sin()).sin().mul(q.y.mul(3.7).add(q.x.mul(1.9).sin()).sin()).mul(q.z.mul(3.3).add(q.y.mul(2.1).sin()).sin());
    const detail=smoothstep(18,65,dist).oneMinus().mul(smoothstep(.20,.75,step).oneMinus());
    density=height.mul(-.075).exp().mul(mix(.24,smoothstep(.15,.75,grain),detail).mul(.009).add(.0028));}
   const a=density.mul(step).mul(u.volStrength).negate().exp().oneMinus().toVar();
   light.addAssign(vec3(.021,.027,.034).add(vec3(1,.79,.49).mul(sun).mul(phase).mul(3.8)).mul(tr).mul(a));tr.mulAssign(a.oneMinus());
  });return vec4(light,tr);
 })();
}
function nodeVolumeMaterial(volume,depth,u){
 const d=texture(depth),fragment=Fn(()=>{
  const at=uv(),p=viewPoint(u,at,depthAt(d,at)).toVar();
  return integrateNode(volume,u,p,volume.steps);
 })();
 const m=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false});m.fragmentNode=fragment;return m;
}
// A foreground hit can be absent from all four low-resolution samples. The
// old neutral fallback removed scattering at those pixels and left dark dots
// against bright shafts. Repair low-confidence samples with the same field
// evaluated along the actual full-resolution ray. Capped path lengths also
// keep sky and distant silhouettes compatible when both exceed the fog range.
const NEAR=10,NEAR_BLEND=16,NEAR_STEPS=6;
const repairSteps=volume=>Math.max(NEAR_STEPS,Math.min(16,volume.steps));
export const volumeCompositeGLSL=volume=>volumeGLSL(volume)+`
 uniform sampler2D volResult;uniform float volExposure;uniform vec2 volNearFar;
 float pvLinear(float z){return volNearFar.x*volNearFar.y/max(.00001,volNearFar.y-z*(volNearFar.y-volNearFar.x));}
 vec3 pvVolume(vec3 color,vec2 uv){
  if(volStrength<=0.)return color;
  vec3 viewPos=pvViewPoint(uv,texture2D(volDepth,uv).r);
  float rayLength=length(viewPos),center=min(rayLength,110.);
  vec4 integrated;
  if(center<=${NEAR}.)integrated=pvIntegrateRay(viewPos,${NEAR_STEPS});
  else{
   vec2 size=vec2(textureSize(volResult,0)),p=uv*size-.5,base=floor(p),f=fract(p);
   float scale=rayLength/max(.001,abs(viewPos.z)),sum=0.;integrated=vec4(0.);
   for(int y=0;y<2;y++)for(int x=0;x<2;x++){
    vec2 at=(clamp(base+vec2(float(x),float(y)),vec2(0.),size-1.)+.5)/size;
    float d=min(110.,pvLinear(texture2D(volDepth,at).r)*scale),w=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y);
    w/=pow(1.+abs(d-center)/(.25+center*.035),4.);
    integrated+=texture2D(volResult,at)*w;sum+=w;
   }
   integrated/=max(sum,1.e-8);
   float repair=max(1.-smoothstep(.025,.30,sum),1.-smoothstep(${NEAR}.,${NEAR_BLEND}.,center));
   if(repair>.001){
    vec4 exact=pvIntegrateRay(viewPos,center<${NEAR_BLEND}.?${NEAR_STEPS}:${repairSteps(volume)});
    integrated=mix(integrated,exact,repair);
   }
  }
  return color*clamp(integrated.a,0.,1.)*volExposure+integrated.rgb*sqrt(volExposure);
 }
`;
export function compositeVolumeNode(color,depth,result,nearFar,exposure,volume,strength){
 const u={...volume.integrationUniforms,volStrength:strength},at=uv(),viewPos=viewPoint(u,at,depthAt(depth,at)).toVar(),rayLength=viewPos.length().toVar(),center=rayLength.min(110).toVar();
 const integrated=vec4(0).toVar();
 If(center.lessThanEqual(NEAR),()=>{integrated.assign(integrateNode(volume,u,viewPos,NEAR_STEPS));}).Else(()=>{
  const size=vec2(textureSize(result,0)),p=at.mul(size).sub(.5).toVar(),base=p.floor(),f=p.fract();
  const linear=z=>nearFar.x.mul(nearFar.y).div(nearFar.y.sub(z.mul(nearFar.y.sub(nearFar.x))).max(.00001));
  const scale=rayLength.div(viewPos.z.abs().max(.001)).toVar(),total=float(0).toVar();
  for(const y of [0,1])for(const x of [0,1]){
   const sample=base.add(vec2(x,y)).clamp(vec2(0),size.sub(1)).add(.5).div(size).toVar();
   const d=linear(depthAt(depth,sample)).mul(scale).min(110),w=(x?f.x:f.x.oneMinus()).mul(y?f.y:f.y.oneMinus()).div(d.sub(center).abs().div(center.mul(.035).add(.25)).add(1).pow(4));
   integrated.addAssign(result.sample(sample).level(0).mul(w));total.addAssign(w);
  }
  integrated.divAssign(total.max(1.e-8));
  const repair=smoothstep(.025,.30,total).oneMinus().max(smoothstep(NEAR,NEAR_BLEND,center).oneMinus()).toVar();
  If(repair.greaterThan(.001),()=>{
   const exact=vec4(0).toVar();
   If(center.lessThan(NEAR_BLEND),()=>{exact.assign(integrateNode(volume,u,viewPos,NEAR_STEPS));}).Else(()=>{exact.assign(integrateNode(volume,u,viewPos,repairSteps(volume)));});
   integrated.assign(mix(integrated,exact,repair));
  });
 });
 return color.mul(integrated.a.clamp(0,1)).mul(exposure).add(integrated.rgb.mul(exposure.sqrt()));
}
