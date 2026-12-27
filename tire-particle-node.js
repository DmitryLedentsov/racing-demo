import * as T from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,attribute,uniform,vec2,vec4,uv,positionGeometry,modelViewMatrix,cameraProjectionMatrix,viewportSize,texture,varying,cos,sin,Discard} from 'three/tsl';

// WebGPU point primitives are always one pixel. Expand each particle into
// a screen-aligned quad, retaining the original point shader's pixel size.
export function createTireParticleMesh(source,smoke,count){
 const geometry=new T.InstancedBufferGeometry();
 const quad=new T.PlaneGeometry(1,1);
 geometry.setIndex(quad.index);
 geometry.setAttribute('position',quad.attributes.position);
 geometry.setAttribute('uv',quad.attributes.uv);
 for(const name of ['position','tint','radius','opacity','angle']){
  const a=source.attributes[name];
  geometry.setAttribute(name==='position'?'particleCenter':name,new T.InstancedBufferAttribute(a.array,a.itemSize).setUsage(T.DynamicDrawUsage));
 }
 geometry.instanceCount=count;
 const screen=uniform(650);
 const material=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,fog:false,toneMapped:false});
 material.vertexNode=Fn(()=>{
  const mv=modelViewMatrix.mul(vec4(attribute('particleCenter','vec3'),1));
  const clip=cameraProjectionMatrix.mul(mv);
  const diameter=attribute('radius','float').mul(screen).mul(cameraProjectionMatrix.element(1).y).div(mv.z.negate().max(1)).clamp(1,96);
  const offset=positionGeometry.xy.mul(diameter).mul(2).div(viewportSize).mul(clip.w);
  return clip.add(vec4(offset,0,0));
 })();
 material.fragmentNode=Fn(()=>{
  // gl_PointCoord starts at the upper left; plane UV starts at the lower left.
  const q=vec2(uv().x,uv().y.oneMinus()).sub(.5);
  const rot=varying(attribute('angle','float'));
  const c=cos(rot),s=sin(rot);
  const coord=vec2(c.mul(q.x).add(s.mul(q.y)),c.mul(q.y).sub(s.mul(q.x))).add(.5);
  const alpha=texture(smoke,coord).a.mul(varying(attribute('opacity','float')));
  Discard(alpha.lessThan(.006));
  return vec4(varying(attribute('tint','vec3')),alpha);
 })();
 material.uniforms={screen};
 return new T.Mesh(geometry,material);
}
