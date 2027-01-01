import * as T from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,If,attribute,uniform,uniformTexture,vec2,vec4,uv,positionGeometry,modelViewMatrix,cameraProjectionMatrix,viewportSize,texture,varying,cos,sin,Discard,screenUV,cameraNear,cameraFar,perspectiveDepthToViewZ} from 'three/tsl';

// WebGPU point primitives are always one pixel. Expand each particle into
// a screen-aligned quad, retaining the original point shader's pixel size.
export function createTireParticleMesh(source,atlas,count){
 const geometry=new T.InstancedBufferGeometry();
 const quad=new T.PlaneGeometry(1,1);
 geometry.setIndex(quad.index);
 geometry.setAttribute('position',quad.attributes.position);
 geometry.setAttribute('uv',quad.attributes.uv);
 for(const name of ['position','tint','radius','opacity','angle','spriteIndex']){
  const a=source.attributes[name];
  geometry.setAttribute(name==='position'?'particleCenter':name,new T.InstancedBufferAttribute(a.array,a.itemSize));
 }
 geometry.instanceCount=count;
 const screen=uniform(650),maxPixels=uniform(96),depthEnabled=uniform(false);
 // Depth is sampled only from a distinct, already resolved AA texture. The
 // default is a 1px depth texture so the binding type remains stable.
 const fallbackDepth=new T.DepthTexture(1,1,T.UnsignedIntType);
 const softDepth=uniformTexture(fallbackDepth);
 const material=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,fog:false,toneMapped:false});
 const center=attribute('particleCenter','vec3');
 const viewDepth=varying(modelViewMatrix.mul(vec4(center,1)).z.negate());
 material.vertexNode=Fn(()=>{
  const mv=modelViewMatrix.mul(vec4(center,1));
  const clip=cameraProjectionMatrix.mul(mv);
  const diameter=attribute('radius','float').mul(screen).mul(cameraProjectionMatrix.element(1).y).div(mv.z.negate().max(1)).clamp(1,maxPixels);
  const offset=positionGeometry.xy.mul(diameter).mul(2).div(viewportSize).mul(clip.w);
  return clip.add(vec4(offset,0,0));
 })();
 material.fragmentNode=Fn(()=>{
  // gl_PointCoord starts at the upper left; plane UV starts at the lower left.
  const q=vec2(uv().x,uv().y.oneMinus()).sub(.5);
  const rot=varying(attribute('angle','float'));
  const c=cos(rot),s=sin(rot);
  const coord=vec2(c.mul(q.x).add(s.mul(q.y)),c.mul(q.y).sub(s.mul(q.x))).add(.5);
  const index=varying(attribute('spriteIndex','float')).floor();
  const tile=vec2(index.mod(8),index.div(8).floor());
  // Clamp locally, before indexing, so rotated quads cannot sample a neighbour.
  // The atlas has transparent gutters, and the half-texel inset protects filtering.
  const atlasUV=tile.add(coord.clamp(0,1).mul(127/128).add(.5/128)).mul(.125);
  const photo=texture(atlas,atlasUV).toVar();
  const alpha=photo.a.mul(varying(attribute('opacity','float'))).toVar();
  If(depthEnabled,()=>{
   const sceneZ=perspectiveDepthToViewZ(softDepth.sample(screenUV).r,cameraNear,cameraFar).negate();
   const range=varying(attribute('radius','float')).mul(.55).clamp(.08,.7);
   alpha.mulAssign(sceneZ.sub(viewDepth).div(range).clamp(0,1));
  });
  Discard(alpha.lessThan(.006));
  return vec4(varying(attribute('tint','vec3')).mul(photo.r),alpha);
 })();
 material.uniforms={screen,maxPixels,depthEnabled,softDepth};
 material.userData.fallbackDepth=fallbackDepth;
 return new T.Mesh(geometry,material);
}
