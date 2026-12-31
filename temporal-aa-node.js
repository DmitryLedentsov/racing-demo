import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {Fn,If,uniform,texture,uniformTexture,uv,vec2,vec4,float,bool,min,max,abs,mix,clamp,smoothstep,length,sign,exp2,log2,sqrt,positionLocal,screenCoordinate,varying} from 'three/tsl';
import {jitterPattern} from './temporal-aa.js?v=20261226b';

export function nodeColorDepthTarget(w,h,type,samples=0){
 return new T.RenderTarget(w,h,{type,samples,colorSpace:T.LinearSRGBColorSpace,depthTexture:new T.DepthTexture(w,h,T.UnsignedIntType)});
}

// QuadMesh addresses texture rows from the top. Clip space, the encoded
// velocity and the projection jitter still use a positive upward Y axis.
export class NodeTemporalAA{
 constructor(w,h,type,count,cars){
  this.pattern=jitterPattern(count);this.pixel=new T.Vector2(1/w,1/h);this.jitter=new T.Vector2();this.previousJitter=new T.Vector2();this.prevVP=new T.Matrix4();
  this.front=nodeColorDepthTarget(w,h,type);this.back=nodeColorDepthTarget(w,h,type);
  const pixel=uniform(this.pixel),jitter=uniform(this.jitter),previousJitter=uniform(this.previousJitter);
  if(cars){
   this.velocity=new T.RenderTarget(w,h,{type,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
   const oldMVP=uniform(new T.Matrix4()).onObjectUpdate(({object})=>{
    const prev=this.previous.get(object);
    let next=this.next.get(object);if(!next){next=new T.Matrix4();this.next.set(object,next);}next.copy(object.matrixWorld);
    return prev?new T.Matrix4().multiplyMatrices(this.prevVP,prev):new T.Matrix4().makeScale(0,0,0);
   });
   const valid=uniform(false).onObjectUpdate(({object})=>this.previous.has(object));
   const previous=varying(oldMVP.mul(vec4(positionLocal,1)));
   this.motion=new MeshBasicNodeMaterial({blending:T.NoBlending,toneMapped:false});
   this.motion.fragmentNode=Fn(()=>{
    const result=vec4(0).toVar();
    If(valid.and(previous.w.greaterThan(0)),()=>{
     const p=vec2(screenCoordinate.x.mul(pixel.x),float(1).sub(screenCoordinate.y.mul(pixel.y)));
     const motion=previous.xy.div(previous.w).mul(.5).add(.5).sub(p.sub(jitter));
     const encoded=sign(motion).mul(sqrt(abs(motion))).mul(127).add(128).div(255);
     result.assign(vec4(encoded,log2(previous.w.add(1)).div(10),1));
    });return result;
   })();
  }
  const currentColor=uniformTexture(this.back.texture),currentDepth=uniformTexture(this.back.depthTexture),historyColor=uniformTexture(this.front.texture),historyDepth=uniformTexture(this.front.depthTexture);
  const velocity=cars?texture(this.velocity.texture):null;
  const near=uniform(.1),far=uniform(850),weight=uniform(0),reprojection=uniform(new T.Matrix4());
  this.nodes={currentColor,currentDepth,historyColor,historyDepth,near,far,weight,reprojection};
  const v=uv(),distanceAt=d=>near.mul(far).div(far.sub(d.mul(far.sub(near))));
  // Depth output is separate from the colour graph, including silhouette fill.
  this.resolve=new MeshBasicNodeMaterial({depthFunc:T.AlwaysDepth,blending:T.NoBlending,toneMapped:false});
  this.resolve.depthNode=Fn(()=>{
   const d=currentDepth.sample(v).r.toVar();
   if(cars)If(weight.greaterThan(0).and(currentColor.sample(v).a.equal(0)),()=>{
    const best=float(0).toVar(),p=v.toVar();
    for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
     if(!x&&!y)continue;const q=v.add(vec2(x,y).mul(pixel)),a=currentColor.sample(q).a;
     If(a.greaterThan(best),()=>{best.assign(a);p.assign(q);});
    }
    If(best.greaterThan(0).and(velocity.sample(p).a.greaterThanEqual(.5)),()=>{d.assign(currentDepth.sample(p).r);});
   });return d;
  })();
  this.resolve.fragmentNode=Fn(()=>{
   const c=currentColor.sample(v).toVar(),d=currentDepth.sample(v).r,result=vec4(c).toVar('resolvedColor');
   If(weight.greaterThan(0),()=>{
    const lo=vec4(c).toVar('minimumColor'),hi=vec4(c).toVar('maximumColor'),source=v.toVar(),coverage=c.a.toVar();
    for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
     if(!x&&!y)continue;const q=v.add(vec2(x,y).mul(pixel)),tap=currentColor.sample(q).toVar();
     lo.assign(min(lo,tap));hi.assign(max(hi,tap));
     if(cars)If(tap.a.greaterThan(coverage),()=>{source.assign(q);coverage.assign(tap.a);});
    }
    const oldUV=v.toVar(),expected=float(0).toVar(),valid=bool(false).toVar();
    if(cars){
     const flow=velocity.sample(source),motion=flow.xy.mul(255).sub(128).div(127);
     valid.assign(coverage.greaterThan(0).and(flow.a.greaterThanEqual(.5)));
     // Motion is unjittered; the stored history is at the preceding sample offset.
     const historyOffset=previousJitter.sub(jitter);
     oldUV.assign(v.add(sign(motion).mul(motion).mul(motion).add(historyOffset).mul(vec2(1,-1))));expected.assign(exp2(flow.z.mul(10)).sub(1));
    }else{
     // WebGPU clip depth is [0,1], unlike the legacy [-1,1] range.
     const prev=reprojection.mul(vec4(v.flipY().sub(jitter).mul(2).sub(1),d,1)).toVar();
     valid.assign(prev.w.greaterThan(0));oldUV.assign(prev.xy.div(prev.w).mul(.5).add(.5).add(previousJitter).flipY());
     expected.assign(distanceAt(clamp(prev.z.div(prev.w),0,1)));
    }
    If(valid.and(oldUV.x.greaterThanEqual(0)).and(oldUV.y.greaterThanEqual(0)).and(oldUV.x.lessThanEqual(1)).and(oldUV.y.lessThanEqual(1)),()=>{
     const old=historyColor.sample(oldUV).toVar(),oldZ=distanceAt(historyDepth.sample(oldUV).r);
     const match=abs(oldZ.sub(expected)).lessThanEqual(max(.12,expected.mul(.05)));
     If(cars?old.a.lessThanEqual(.02).or(match):match,()=>{
      const speed=length(oldUV.sub(v).div(pixel));
      const bounded=clamp(old,lo,hi).toVar();
      if(cars){
       // Car history is associated alpha. Clamp coverage and radiance together
       // so a transparent history pixel cannot add light to the world layer.
       const coverageScale=bounded.a.div(max(old.a,.00001));
       bounded.rgb.assign(clamp(old.rgb.mul(coverageScale),lo.rgb,hi.rgb));
      }
      const historyWeight=clamp(weight.mul(float(1).sub(smoothstep(2,40,speed).mul(.65))),0,1);
      result.assign(clamp(mix(c,bounded,historyWeight),lo,hi));
     });
    });
   });
   if(cars)If(result.a.lessThanEqual(0),()=>{result.assign(vec4(0));});
   return result;
  })();
  this.quad=new QuadMesh(this.resolve);this.reset();
 }
 reset(){this.frame=0;this.previousJitter.set(0,0);this.previous=new WeakMap();this.next=new WeakMap();}
 begin(camera,projection){
  this.jitter.copy(this.pattern[this.frame%this.pattern.length]).multiply(this.pixel);
  camera.projectionMatrix.copy(projection);const p=camera.projectionMatrix.elements;
  p[8]-=2*this.jitter.x;p[9]-=2*this.jitter.y;camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 }
 accumulate(renderer,scene,camera,stableVP,input){
  if(this.motion){const saved=scene.overrideMaterial;try{scene.overrideMaterial=this.motion;renderer.setRenderTarget(this.velocity);renderer.render(scene,camera);}finally{scene.overrideMaterial=saved;}this.previous=this.next;this.next=new WeakMap();}
  const n=this.nodes;n.currentColor.value=input.texture;n.currentDepth.value=input.depthTexture;n.historyColor.value=this.front.texture;n.historyDepth.value=this.front.depthTexture;
  n.near.value=camera.near;n.far.value=camera.far;n.reprojection.value.copy(stableVP).invert().premultiply(this.prevVP);n.weight.value=1-1/Math.min(this.frame+1,this.pattern.length);
  renderer.setRenderTarget(this.back);this.quad.render(renderer);[this.front,this.back]=[this.back,this.front];this.prevVP.copy(stableVP);this.previousJitter.copy(this.jitter);this.frame++;return this.front.texture;
 }
 dispose(){this.front.dispose();this.back.dispose();this.velocity?.dispose();this.resolve.dispose();this.motion?.dispose();}
}
