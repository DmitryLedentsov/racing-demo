import * as T from 'three';
import {vec2,vec4,float,ivec2,textureSize,uv,If,smoothstep} from 'three/tsl';

// Camera-only motion vectors use a stable view-projection from the preceding
// display frame. Reject foreground depth discontinuities and preserve the car.
export function createSpeedMotion(){
 const previous=new T.Matrix4(),current=new T.Matrix4(),inverse=new T.Matrix4();
 let ready=false,requested=0,amount=0,active=false;
 return {
  set(speed,on){active=on;requested=active?T.MathUtils.smoothstep(speed,6,42):0;},
  reset(){ready=false;amount=requested=0;},
  get needsDepth(){return active||amount>.005;},
  update(camera,dt,u,depth){
   camera.updateMatrixWorld();current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
   amount=T.MathUtils.lerp(amount,requested,1-Math.exp(-Math.min(.1,dt)*7));
   u.speedBlur.value=ready&&depth?amount:0;
   u.blurShutter.value=Math.min(1,.012/Math.max(.001,dt));
   // Homogeneous reprojection is linear until the final perspective divide.
   // Combine both matrices in double precision once, including far downstage.
   if(u.speedBlur.value>=.005){
    inverse.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    u.blurReprojection.value.multiplyMatrices(previous,inverse);
   }
   u.blurNearFar.value.set(camera.near,camera.far);
   previous.copy(current);ready=true;
  }
 };
}
export const speedMotionGLSL=(taps=4)=>`
 uniform float speedBlur,blurShutter;uniform mat4 blurReprojection;uniform vec2 blurNearFar;
 uniform sampler2D blurDepth;
 float motionLinear(float z){return blurNearFar.x*blurNearFar.y/(blurNearFar.y-z*(blurNearFar.y-blurNearFar.x));}
 vec3 applySpeedMotion(vec3 color,vec2 uv){
  if(speedBlur<.005)return color;
  vec2 radial=uv-vec2(.5,.57);
  float edge=smoothstep(.13,.62,length(radial*vec2(1.,.82)));
  if(speedBlur*edge<.006)return color;
  float raw=texture2D(blurDepth,uv).r,depth=motionLinear(raw);
  float foreground=smoothstep(5.,11.,depth);
  float weight=speedBlur*edge*foreground;
  if(weight<.006)return color;
  vec4 before=blurReprojection*vec4(uv*2.-1.,raw*2.-1.,1.);
  vec2 motion=uv-(before.xy/max(.001,before.w)*.5+.5);
  motion=clamp(motion*blurShutter,vec2(-.036),vec2(.036))*weight+radial*(.013*weight);
  vec3 result=color;float total=1.;
  float tolerance=max(.40,depth*.085);
  for(int i=1;i<=${taps};i++){
   vec2 at=clamp(uv-motion*(float(i)*${.88/taps}),vec2(0.),vec2(1.));
   float sampleDepth=motionLinear(texture2D(blurDepth,at).r);
   float w=.80/(1.+abs(sampleDepth-depth)/tolerance);
   result+=texture2D(tDiffuse,at).rgb*w;total+=w;
  }
  return result/total;
 }
`;
export function speedMotionNode(color,source,depth,amount,shutter,reprojection,nearFar,taps=4){
 const value=color.toVar();
 If(amount.greaterThan(.005),()=>{
  const size=vec2(textureSize(depth,0)),rawAt=at=>depth.load(ivec2(at.mul(size).floor().clamp(vec2(0),size.sub(1)))).r;
  const linear=z=>nearFar.x.mul(nearFar.y).div(nearFar.y.sub(z.mul(nearFar.y.sub(nearFar.x))));
  const raw=rawAt(uv()).toVar(),distance=linear(raw).toVar(),radial=uv().sub(vec2(.5,.43));
  const edge=smoothstep(.13,.62,radial.mul(vec2(1,.82)).length()),weight=amount.mul(edge).mul(smoothstep(5,11,distance)).toVar();
  If(weight.greaterThan(.006),()=>{
   const before=reprojection.mul(vec4(uv().flipY().mul(2).sub(1),raw,1)).toVar();
   const oldUV=before.xy.div(before.w.max(.001)).mul(.5).add(.5).flipY();
   const motion=uv().sub(oldUV).mul(shutter).clamp(-.036,.036).mul(weight).add(radial.mul(weight).mul(.013)).toVar();
   const sum=value.toVar(),total=float(1).toVar();
   for(let i=1;i<=taps;i++){
    const at=uv().sub(motion.mul(i*.88/taps)).clamp(0,1).toVar(),w=float(.80).div(linear(rawAt(at)).sub(distance).abs().div(distance.mul(.085).max(.40)).add(1));
    sum.addAssign(source.sample(at).level(0).rgb.mul(w));total.addAssign(w);
   }
   value.assign(sum.div(total));
  });
 });
 return value;
}
