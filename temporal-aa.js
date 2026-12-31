import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

// Prefixes of this low-discrepancy pattern are centred independently, including 2x.
function radicalInverse(n,base){
 let result=0;
 for(let f=1/base;n>0;f/=base){
  result+=f*(n%base);
  n=Math.floor(n/base);
 }
 return result;
}
export function jitterPattern(n){
 const points=Array.from({length:n},(_,i)=>new T.Vector2(radicalInverse(i+1,2),radicalInverse(i+1,3)));
 const centre=points.reduce((sum,v)=>sum.add(v),new T.Vector2()).divideScalar(n);
 return points.map(p=>p.sub(centre));
}

const vertexShader=`
 varying vec2 vUv;
 void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

// Store stable (unjittered) object motion, including wheel spin and steering.
// A signed square-root encoding preserves small motions on RGBA8 devices.
function motionMaterial(){
 return new T.ShaderMaterial({
  uniforms:{oldMVP:{value:new T.Matrix4()},pixel:{value:new T.Vector2()},jitter:{value:new T.Vector2()},valid:{value:false}},
  vertexShader:`
   uniform mat4 oldMVP;
   varying vec4 previous;
   void main(){
    previous=oldMVP*vec4(position,1.);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   uniform bool valid;
   uniform vec2 jitter,pixel;
   varying vec4 previous;
   void main(){
    if(!valid||previous.w<=0.){gl_FragColor=vec4(0.);return;}
    vec2 motion=previous.xy/previous.w*.5+.5-(gl_FragCoord.xy*pixel-jitter);
    vec2 encoded=(128.+127.*sign(motion)*sqrt(abs(motion)))/255.;
    gl_FragColor=vec4(encoded,log2(1.+previous.w)/10.,1.);
   }`,
  blending:T.NoBlending
 });
}

const resolveShader=`
 varying vec2 vUv;
 uniform sampler2D currentColor,currentDepth,historyColor,historyDepth;
 uniform vec2 pixel,jitter;
 uniform float nearPlane,farPlane,weight;
 uniform mat4 reprojection;
 #ifdef CARS
  uniform sampler2D velocity;
  uniform vec4 carBounds;
 #endif
 float distanceAt(float d){
  return nearPlane*farPlane/(farPlane-d*(farPlane-nearPlane));
 }
 void main(){
  vec4 c=texture2D(currentColor,vUv);
  float d=texture2D(currentDepth,vUv).r;
  gl_FragDepth=d;
  gl_FragColor=c;
  if(weight<=0.)return;
  #ifdef CARS
   // The current colour and depth above are also the exact result for
   // empty neighbourhoods. Keep writing both so history never goes stale.
   if(gl_FragCoord.x<carBounds.x||gl_FragCoord.y<carBounds.y||
      gl_FragCoord.x>carBounds.z||gl_FragCoord.y>carBounds.w)return;
  #endif

  // Clamp history to current local colours. A nearby covered point supplies
  // motion for subpixel silhouettes, even if this jitter missed the vehicle.
  vec4 lo=c,hi=c;
  vec2 source=vUv;
  float coverage=c.a;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   if(x==0&&y==0)continue;
   vec2 uv=vUv+vec2(float(x),float(y))*pixel;
   vec4 tap=texture2D(currentColor,uv);
   lo=min(lo,tap);hi=max(hi,tap);
   #ifdef CARS
    if(tap.a>coverage){source=uv;coverage=tap.a;}
   #endif
  }
  vec2 oldUV;
  float expected;
  #ifdef CARS
   if(coverage<=0.)return;
   vec4 flow=texture2D(velocity,source);
   if(flow.a<.5)return;
   vec2 v=(flow.xy*255.-128.)/127.;
   oldUV=vUv+sign(v)*v*v;
   expected=exp2(flow.z*10.)-1.;
   if(c.a==0.)gl_FragDepth=texture2D(currentDepth,source).r;
  #else
   vec4 prev=reprojection*vec4((vUv-jitter)*2.-1.,d*2.-1.,1.);
   if(prev.w<=0.)return;
   oldUV=prev.xy/prev.w*.5+.5+jitter;
   expected=distanceAt(clamp(prev.z/prev.w*.5+.5,0.,1.));
  #endif
  if(any(lessThan(oldUV,vec2(0.)))||any(greaterThan(oldUV,vec2(1.))))return;
  float oldZ=distanceAt(texture2D(historyDepth,oldUV).r);
  vec4 old=texture2D(historyColor,oldUV);
  float tolerance=max(.12,expected*.05);
  #ifdef CARS
   // An empty history pixel is valid for a newly covered silhouette.
   if(old.a>.02&&abs(oldZ-expected)>tolerance)return;
  #else
   if(abs(oldZ-expected)>tolerance)return;
  #endif
  float speed=length((oldUV-vUv)/pixel);
  float blend=weight*(1.-.65*smoothstep(2.,40.,speed));
  gl_FragColor=mix(c,clamp(old,lo,hi),blend);
 }
`;

export function colorDepthTarget(width,height,type,samples=0){
 return new T.WebGLRenderTarget(width,height,{
  type,samples,depthTexture:new T.DepthTexture(width,height,T.UnsignedIntType)
 });
}

// Bound the 3x3 car filter while the existing velocity pass visits its
// draw list. Project the eight corners with the current jitter. For geometry
// crossing the eye plane or lacking rigid bounds use the full screen.
class CarCoverage{
 constructor(width,height){
  this.w=width;this.h=height;
  this.rect=new T.Vector4();this.clip=new T.Matrix4();
 }
 reset(){this.full=false;this.rect.set(this.w,this.h,0,0);}
 include(camera,geometry,object){
  if(this.full)return;
  if(!object.isMesh||object.isInstancedMesh||object.isSkinnedMesh||object.isBatchedMesh||
     geometry.morphAttributes.position||object.material?.displacementMap){
   this.full=true;return;
  }
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox,rect=this.rect;
  const m=this.clip.multiplyMatrices(camera.projectionMatrix,object.modelViewMatrix).elements;
  for(let i=0;i<8;i++){
   const x=i&1?max.x:min.x,y=i&2?max.y:min.y,z=i&4?max.z:min.z;
   const w=m[3]*x+m[7]*y+m[11]*z+m[15];
   if(!(w>0)){this.full=true;return;}
   const u=((m[0]*x+m[4]*y+m[8]*z+m[12])/w+1)*this.w*.5;
   const v=((m[1]*x+m[5]*y+m[9]*z+m[13])/w+1)*this.h*.5;
   rect.x=Math.min(rect.x,u-2);rect.y=Math.min(rect.y,v-2);
   rect.z=Math.max(rect.z,u+2);rect.w=Math.max(rect.w,v+2);
  }
 }
 finish(){if(this.full)this.rect.set(0,0,this.w,this.h);}
}

export class TemporalAA{
 constructor(width,height,type,count,cars){
  this.pattern=jitterPattern(count);
  this.pixel=new T.Vector2(1/width,1/height);
  this.jitter=new T.Vector2();
  this.prevVP=new T.Matrix4();
  this.front=colorDepthTarget(width,height,type);
  this.back=colorDepthTarget(width,height,type);
  if(cars){
   this.velocity=new T.WebGLRenderTarget(width,height,{type,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
   this.coverage=new CarCoverage(width,height);
   this.motion=motionMaterial();
   this.motion.uniforms.pixel.value=this.pixel;
   this.motion.uniforms.jitter.value=this.jitter;
   this.motion.onBeforeRender=(_renderer,_scene,camera,geometry,object)=>{
    this.coverage.include(camera,geometry,object);
    const u=this.motion.uniforms,prev=this.previous.get(object);
    u.valid.value=!!prev;
    if(prev)u.oldMVP.value.multiplyMatrices(this.prevVP,prev);
    this.motion.uniformsNeedUpdate=true;
    let matrix=this.next.get(object);
    if(!matrix){matrix=new T.Matrix4();this.next.set(object,matrix);}
    matrix.copy(object.matrixWorld);
   };
  }
  this.resolve=new T.ShaderMaterial({
   defines:cars?{CARS:1}:{},
   uniforms:{
    currentColor:{value:null},currentDepth:{value:null},historyColor:{value:null},historyDepth:{value:null},
    carBounds:{value:this.coverage?.rect},velocity:{value:this.velocity?.texture||null},reprojection:{value:new T.Matrix4()},
    jitter:{value:this.jitter},pixel:{value:this.pixel},weight:{value:0},nearPlane:{value:0},farPlane:{value:0}
   },
   vertexShader,fragmentShader:resolveShader,depthFunc:T.AlwaysDepth,blending:T.NoBlending
  });
  this.quad=new FullScreenQuad(this.resolve);
  this.reset();
 }
 reset(){
  this.frame=0;
  if(this.motion){this.previous=new WeakMap();this.next=new WeakMap();}
 }
 begin(camera,projection){
  this.jitter.copy(this.pattern[this.frame%this.pattern.length]).multiply(this.pixel);
  camera.projectionMatrix.copy(projection);
  const p=camera.projectionMatrix.elements;
  p[8]-=2*this.jitter.x;p[9]-=2*this.jitter.y;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 }
 accumulate(renderer,scene,camera,stableVP,input){
  if(this.motion){
   this.coverage.reset();
   const saved=scene.overrideMaterial;
   try{
    scene.overrideMaterial=this.motion;
    renderer.setRenderTarget(this.velocity);
    renderer.render(scene,camera);
   }finally{scene.overrideMaterial=saved;}
   this.coverage.finish();
   [this.previous,this.next]=[this.next,this.previous];
  }
  const u=this.resolve.uniforms;
  u.currentColor.value=input.texture;u.currentDepth.value=input.depthTexture;
  u.historyColor.value=this.front.texture;u.historyDepth.value=this.front.depthTexture;
  u.nearPlane.value=camera.near;u.farPlane.value=camera.far;
  u.reprojection.value.copy(stableVP).invert().premultiply(this.prevVP);
  u.weight.value=1-1/Math.min(this.frame+1,this.pattern.length);
  renderer.setRenderTarget(this.back);
  this.quad.render(renderer);
  [this.front,this.back]=[this.back,this.front];
  this.prevVP.copy(stableVP);
  this.frame++;
  return this.front.texture;
 }
 dispose(){
  this.front.dispose();this.back.dispose();this.velocity?.dispose();
  this.resolve.dispose();this.motion?.dispose();this.quad.dispose();
 }
}
