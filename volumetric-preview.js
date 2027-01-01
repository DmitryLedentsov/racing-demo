import * as T from 'three';
import {VOLUME_QUALITY,volumeLayout,SUN_X,SUN_Z,sampleVolumeHeight} from './vale-volume-field.js';
export {VOLUME_QUALITY};

export async function createVolumetricPreview(track,quality='high',rendering='baked',particles=false){
 const layout=volumeLayout(quality),fullSteps=VOLUME_QUALITY[quality].steps;
 const steps=rendering==='baked'?Math.max(12,Math.round(fullSteps/4)):rendering==='hybrid'?Math.max(16,Math.round(fullSteps/2)):fullSteps;
 const worker=new Worker(new URL('./vale-volume-worker.js?v=depth1',import.meta.url),{type:'module',name:'Vale static volume baker'});
 let result;
 try{result=await new Promise((resolve,reject)=>{
  worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data);
  worker.onerror=e=>reject(new Error(e.message||'Vale volume worker failed'));
  worker.onmessageerror=()=>reject(new Error('Vale volume worker message failed'));
  worker.postMessage({quality,style:track.treeStyle});
 });}finally{worker.terminate();}
 const bytes=new Uint8Array(result.buffer),map=new T.DataTexture(bytes,layout.width,layout.height);
 map.magFilter=map.minFilter=T.LinearFilter;map.generateMipmaps=false;map.needsUpdate=true;
 function sunAt(x,y,z){
  const blocker=sampleVolumeHeight(bytes,layout,x-SUN_X*y,z-SUN_Z*y,2);
  return .07+.93*T.MathUtils.smoothstep(y-blocker,-.35,.65);
 }
 return {map,layout,steps,rendering,particles,enabled:true,strength:1,sunAt,exposure:1,
  stats:{quality,rendering,steps,pitch:layout.pitch,lastBakeMs:result.ms,cached:result.cached,pending:false,lastSliceMs:0,bytes:bytes.byteLength,worker:true}};
}
const sunDirection=new T.Vector3(67,66,-34).normalize(),sunAzimuth=new T.Vector2(67,-34).normalize(),view=new T.Vector3();
export function updateVolume(v,camera,u,dt=1/60){
 if(!v)return;
 camera.getWorldDirection(view);
 let target=1;
 if(v.enabled&&v.strength>0){
  const eye=camera.position,horizontal=Math.hypot(view.x,view.z);
  const facing=horizontal>.05?T.MathUtils.smoothstep((view.x*sunAzimuth.x+view.z*sunAzimuth.y)/horizontal,-.18,.92):T.MathUtils.smoothstep(view.dot(sunDirection),.05,.8);
  let lit=0;
  for(let i=1;i<=6;i++){
   const d=i*9,side=d*.12;
   for(const sign of [-1,1])lit+=v.sunAt(eye.x+view.x*d-view.z*side*sign,eye.y+view.y*d+1.5,eye.z+view.z*d+view.x*side*sign);
  }
  const toward=facing*T.MathUtils.smoothstep(view.y,-.85,-.15);
  target=1-.72*toward*(.62+.38*T.MathUtils.smoothstep(lit/12,.08,.72));
 }
 v.exposure=T.MathUtils.lerp(v.exposure,target,1-Math.exp(-Math.min(.1,dt)*(target<v.exposure?4:1.8)));
 u.volStrength.value=v.enabled?v.strength:0;u.volExposure.value=v.exposure;
 u.volWorld.value.copy(camera.matrixWorld);u.volInv.value.copy(camera.projectionMatrixInverse);
 if(u.volClip)u.volClip.value.set(camera.coordinateSystem===T.WebGLCoordinateSystem?2:1,camera.coordinateSystem===T.WebGLCoordinateSystem?-1:0);
}
export const volumeGLSL=(volume)=>{
 const {steps,rendering,layout:l}=volume;
 return `
 uniform sampler2D volMap,volDepth;uniform mat4 volWorld,volInv;uniform float volStrength;
 vec4 pvField(vec2 pos){
  vec2 p=clamp((pos-vec2(${l.minX}.,${l.minZ}.))/${l.pitch.toFixed(3)}-.5,vec2(0.),vec2(${l.nx-1}.,${l.nz-1}.));
  float slab=floor(p.y/${l.band}.);vec2 pixel=vec2(mod(slab,${l.cols}.)*${l.nx}.+p.x,floor(slab/${l.cols}.)*${l.band+2}.+mod(p.y,${l.band}.)+1.);
  return texture2D(volMap,(pixel+.5)/vec2(${l.width}.,${l.height}.));
 }
 float pvHeight(vec2 encoded){return dot(encoded,vec2(65280.,255.))/65535.*256.-128.;}
 vec3 pvViewPoint(vec2 uv,float raw){
  vec4 h=volInv*vec4(uv*2.-1.,raw*2.-1.,1.);
  return h.xyz/h.w;
 }
 vec4 pvIntegrateRay(vec3 p,int count){
  float len=min(length(p),110.);vec3 dir=normalize(mat3(volWorld)*p);
  vec3 eye=volWorld[3].xyz;float stepLen=len/float(count);float tr=1.;vec3 light=vec3(0.);
  float phase=.09+6.2*pow(max(0.,dot(dir,normalize(vec3(67.,66.,-34.)))),3.);
  ${rendering==='baked'?'':'float detailStep=1.-smoothstep(.20,.75,stepLen);'}
  // Midpoint quadrature has no alternating screen-pixel sampling phase.
  // Account for the finite integration interval when sampling sun blockers.
  for(int i=0;i<count;i++){
   float dist=(float(i)+.5)*stepLen;
   vec3 q=eye+dir*dist;
   float ground=pvHeight(pvField(q.xz).rg);
   float height=max(0.,q.y-ground);
   vec2 projected=q.xz-vec2(67.,-34.)/66.*q.y;
   float blocker=pvHeight(pvField(projected).ba);
   float softness=.35+min(1.4,dist*.012)+min(1.15,stepLen*.16);
   float sun=mix(.07,1.,smoothstep(-softness,softness,q.y-blocker));
   ${rendering==='baked'?`float density=exp(-height*.075)*.005;`:`float detail=(1.-smoothstep(18.,65.,dist))*detailStep,noise=.24;
   if(detail>0.){
    float grain=sin(q.x*3.1+sin(q.z*2.7))*sin(q.y*3.7+sin(q.x*1.9))*sin(q.z*3.3+sin(q.y*2.1));
    noise=mix(.24,smoothstep(.15,.75,grain),detail);
   }
   float density=exp(-height*.075)*(.0028+.009*noise);`}
   float a=1.-exp(-density*stepLen*volStrength);light+=tr*a*(vec3(.021,.027,.034)+vec3(1.,.79,.49)*sun*phase*3.8);tr*=1.-a;
  }return vec4(light,tr);
 }
 vec4 pvIntegrate(vec2 uv){
  if(volStrength<=0.)return vec4(0.,0.,0.,1.);
  return pvIntegrateRay(pvViewPoint(uv,texture2D(volDepth,uv).r),${steps});
 }
 `;
};
