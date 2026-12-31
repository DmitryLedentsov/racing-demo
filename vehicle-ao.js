import {nodeReceiver} from './vehicle-ao-node.js';
import * as T from 'three';
export const AO_SCALE=.25, AO_SAMPLES=32, AO_RADIUS=1;
// Shade the visible receiver geometry directly into R8. Use the same
// project_vertex chunk as the beauty pass, including wheel instances.
const vertexShader=`
 void main(){
  vec3 transformed=position;
  #include <project_vertex>
 }`;
function kernel(count,spiral){
 return Array.from({length:count},(_,i)=>{
  const angle=i*(spiral?2.39996323:Math.PI/4);
  const length=spiral?Math.sqrt((i+.5)/count):1;
  return new T.Vector2(Math.cos(angle)*length,Math.sin(angle)*length);
 });
}
const depthTarget=Target=>new Target(1,1,{format:T.RedFormat,depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),minFilter:T.NearestFilter,magFilter:T.NearestFilter});
// Only jittered scenes need a separate stable depth buffer.
export function createVehicleAO(renderer,scene,camera){
 const webgpu=renderer.isWebGPURenderer===true,Target=webgpu?T.RenderTarget:T.WebGLRenderTarget;
 const white=new T.Color(0xffffff),full=depthTarget(Target);
 const ao=new Target(1,1,{format:T.RedFormat,depthBuffer:true});
 const depth=new T.MeshBasicMaterial({colorWrite:false,blending:T.NoBlending,side:T.DoubleSide,toneMapped:false});
 const excluded=m=>m.transparent||!m.depthWrite;
 const opaque=o=>o.isMesh&&(Array.isArray(o.material)?!o.material.some(excluded):!excluded(o.material));
 const changed=[],masks=[];
 function setReceiver(o){
  changed.push(o);masks.push(o.layers.mask);o.layers.enable(3);
 }
 const uniforms={depthMap:{value:full.depthTexture},directions:{value:kernel(8,false)},spiral:{value:kernel(AO_SAMPLES,true)},invProjection:{value:new T.Matrix4()},projection:{value:new T.Matrix4()},gtao:{value:true},pixel:{value:new T.Vector2(1,1)}};
 const glMaterial=webgpu?null:new T.ShaderMaterial({vertexShader,uniforms,defines:{NS_GTAO:1},side:T.DoubleSide,toneMapped:false,fragmentShader:`
 uniform vec2 directions[8],spiral[32];
 uniform sampler2D depthMap;uniform mat4 invProjection,projection;uniform vec2 pixel;const bool gtao=NS_GTAO==1;
 vec3 point(vec2 p,float d){vec4 q=invProjection*vec4(p*2.-1.,d*2.-1.,1.);return q.xyz/q.w;}
 vec3 at(vec2 p){return point(p,texture2D(depthMap,p).r);}
 void main(){
 vec2 vUv=gl_FragCoord.xy*pixel;
 float d=texture2D(depthMap,vUv).r,r=gl_FragCoord.z;
 vec3 p=point(vUv,d);
 if(r>=.999999||abs(point(vUv,r).z-p.z)>.025){gl_FragColor=vec4(1.,0.,0.,1.);return;}
 vec2 texel=pixel;
 vec3 dx=at(vUv+vec2(texel.x,0.))-p,dy=at(vUv+vec2(0.,texel.y))-p;
 vec3 dx2=p-at(vUv-vec2(texel.x,0.)),dy2=p-at(vUv-vec2(0.,texel.y));
 if(abs(dx2.z)<abs(dx.z))dx=dx2;if(abs(dy2.z)<abs(dy.z))dy=dy2;
 vec3 n=normalize(cross(dx,dy));if(n.z<0.)n=-n;
 vec2 radius=abs(vec2(projection[0][0],projection[1][1]))*.5/max(-p.z,.1);
 float occ=0.;
 if(gtao){ // 8 azimuths x 4 radial steps: horizon-based GTAO approximation.
 for(int a=0;a<8;a++){vec2 dir=directions[a];float horizon=0.;
 for(int j=1;j<=4;j++){vec2 uv=vUv+dir*radius*float(j)*.25;if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
 vec3 v=at(uv)-p;float l=length(v);if(l>.015&&l<1.)horizon=max(horizon,max(0.,dot(n,v/l)-.06)*(1.-l));}occ+=horizon/8.;}
 }else{for(int i=0;i<32;i++){vec2 uv=vUv+spiral[i]*radius;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;vec3 v=at(uv)-p;float l=length(v);if(l>.015&&l<1.)occ+=max(0.,dot(n,v/l)-.06)*(1.-l)/32.;}}
 gl_FragColor=vec4(clamp(1.-occ*1.6,.35,1.),0.,0.,1.);}`});
 // A depth binding cannot switch between single and multisampled WGSL types.
 const receivers=new Map();
 function receiver(depthMap){
  if(!webgpu)return glMaterial;
  const samples=depthMap.renderTarget?.samples||0;
  if(!receivers.has(samples))receivers.set(samples,nodeReceiver(depthMap,uniforms));
  const m=receivers.get(samples);
  m.uniforms.depthMap.value=depthMap;
  m.uniforms.gtao.value=algorithm==='gtao';
  return m;
 }
 let roots=[],scope='player',algorithm='gtao';
 function resize(w,h){for(const t of [full,ao])t.setSize(Math.max(1,Math.round(w*AO_SCALE)),Math.max(1,Math.round(h*AO_SCALE)));uniforms.pixel.value.set(1/full.width,1/full.height);}
 function render(sharedDepth=null){
  if(scope==='off'||!roots.length)return null;
  const oldTarget=renderer.getRenderTarget(),oldMask=camera.layers.mask;
  const oldOverride=scene.overrideMaterial,oldBackground=scene.background;
  const oldAuto=renderer.autoClear,oldColor=renderer.autoClearColor;
  const probe=renderer.renderProbe;
  const draw=()=>renderer.render(scene,camera);
  try{
   scene.background=null;scene.overrideMaterial=depth;
   renderer.autoClear=true;renderer.autoClearColor=false;
   uniforms.depthMap.value=sharedDepth??full.depthTexture;
   if(!sharedDepth){
    // Jittered layers need a stable projection. Exclude glass but keep children visible.
    scene.traverseVisible(o=>{
     if(o.isMesh&&(o.layers.mask&3)&&!opaque(o)){
      changed.push(o);masks.push(o.layers.mask);o.layers.mask&=~3;
     }
    });
    camera.layers.mask=3;renderer.setRenderTarget(full);
    if(probe)probe.pass('AO depth',draw);else draw();
   }
   const receive=o=>{if(opaque(o))setReceiver(o);};
   if(scope==='player')roots[0].traverseVisible(receive);
   else{
    for(const root of roots)root.traverseVisible(receive);
    for(const o of scene.children)if(o.userData.rivalWheelBatch&&o.visible)setReceiver(o);
   }
   // White outside the cars is neutral for the HDR and bloom multipliers.
   // Clear every frame, including frames with no visible receivers.
   camera.layers.set(3);scene.overrideMaterial=receiver(uniforms.depthMap.value);scene.background=white;
   renderer.autoClearColor=true;renderer.setRenderTarget(ao);
   uniforms.invProjection.value.copy(camera.projectionMatrixInverse);
   uniforms.projection.value.copy(camera.projectionMatrix);
   uniforms.gtao.value=algorithm==='gtao';
   if(probe)probe.pass('AO receivers',draw);else draw();
   return ao.texture;
  }finally{
   while(changed.length)changed.pop().layers.mask=masks.pop();
   camera.layers.mask=oldMask;scene.overrideMaterial=oldOverride;scene.background=oldBackground;
   renderer.autoClear=oldAuto;renderer.autoClearColor=oldColor;renderer.setRenderTarget(oldTarget);
  }
 }
 return {
  get texture(){return ao.texture;},
  get enabled(){return scope!=='off'&&roots.length>0;},
  setSize:resize,render,setVehicles(v){roots=v;},setMode(a,s){
   if(glMaterial&&algorithm!==a){glMaterial.defines.NS_GTAO=a==='gtao'?1:0;glMaterial.needsUpdate=true;}
   algorithm=a;scope=s;
  }
 };
}
