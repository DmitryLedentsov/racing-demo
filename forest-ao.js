import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {Fn,If,Loop,uniform,texture,textureSize,vec2,vec3,vec4,ivec2,float,uv} from 'three/tsl';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

// Read depth and reconstruct at the *same texel centre*. Previously the
// nearest depth sample was unprojected at the unsnapped ray UV, creating
// periodic false normals on slopes, particularly with half/quarter res AO.
// Two-pixel normal baseline further reduces depth quantization sensitivity.
// No extra geometry/depth pass or temporal noise, including under MSAA.
const glFragment=`
varying vec2 vUv;
uniform sampler2D depthMap;
uniform mat4 invProjection,projection;
uniform vec2 pixel;
const int samples=NW_AO_SAMPLES,algorithm=NW_AO_ALGORITHM;
ivec2 indexAt(vec2 p){ivec2 dim=textureSize(depthMap,0);return clamp(ivec2(floor(p*vec2(dim))),ivec2(0),dim-1);}
vec3 unproject(ivec2 ij,float d){
 vec2 center=(vec2(ij)+.5)*pixel;
 vec4 q=invProjection*vec4(center*2.-1.,d*2.-1.,1.);
 return q.xyz/q.w;
}
vec3 point(vec2 p){ivec2 ij=indexAt(p);return unproject(ij,texelFetch(depthMap,ij,0).r);}
float tap(vec3 p,vec3 n,vec2 q){
 vec3 v=point(q)-p;float l=length(v);
 // Radius/bias in metres, not in raw depth units. Reject coplanar and
 // subpixel self samples; avoid binary horizon changes at depth edges.
 return l>.025&&l<1.25?max(0.,dot(n,v/l)-.065)*pow(1.-l/1.25,1.3):0.;
}
void main(){
 ivec2 ij=indexAt(vUv);float raw=texelFetch(depthMap,ij,0).r;
 if(raw>=.999999){gl_FragColor=vec4(1.);return;}
 vec2 center=(vec2(ij)+.5)*pixel;
 vec3 p=unproject(ij,raw);float farFade=1.-smoothstep(30.,75.,-p.z);
 if(farFade<=0.){gl_FragColor=vec4(1.);return;}
 vec3 ax=point(center+vec2(2.*pixel.x,0.))-p,bx=p-point(center-vec2(2.*pixel.x,0.));
 vec3 ay=point(center+vec2(0.,2.*pixel.y))-p,by=p-point(center-vec2(0.,2.*pixel.y));
 vec3 crossN=cross(abs(ax.z)<abs(bx.z)?ax:bx,abs(ay.z)<abs(by.z)?ay:by);
 vec3 n=dot(crossN,crossN)>1e-14?normalize(crossN):vec3(0.,0.,1.);
 if(n.z<0.)n=-n;
 vec2 radius=abs(vec2(projection[0][0],projection[1][1]))*.58/max(-p.z,.2);
 float occ=0.;
 for(int i=0;i<samples;i++){
  float a=float(i)*6.2831853/float(samples)+.24;
  vec2 dir=vec2(cos(a),sin(a))*radius;
  if(algorithm==0){
   // SSAO: a single radial sample per direction, alternating radii.
   occ+=tap(p,n,center+dir*(i%2==0?.42:.90));
  }else{
   // Horizon AO: two radial samples per direction.
   occ+=max(tap(p,n,center+dir*.28),tap(p,n,center+dir));
  }
 }
 // Gentle indirect-light proxy, never black outlines. Keep distant silhouettes neutral.
 gl_FragColor=vec4(clamp(1.-occ/float(samples)*(algorithm==0?2.45:2.8)*farFade,.48,1.),0.,0.,1.);
}`;
function nodeAO(depthMap,u){
 const depth=texture(depthMap),inv=uniform(u.invProjection.value),proj=uniform(u.projection.value),samples=uniform(u.samples.value,'int'),algorithm=uniform(u.algorithm.value,'int');
 const m=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false});
 m.fragmentNode=Fn(()=>{
  const size=vec2(textureSize(depth,0)).toVar(),pixel=size.reciprocal(),indexAt=p=>ivec2(p.mul(size).floor().clamp(vec2(0),size.sub(1)));
  const center=p=>vec2(indexAt(p)).add(.5).div(size);
  const raw=p=>depth.load(indexAt(p)).r;
  const point=coord=>{const q=inv.mul(vec4(center(coord).flipY().mul(2).sub(1),raw(coord),1)).toVar();return q.xyz.div(q.w);};
  const pUV=center(uv()).toVar(),p=point(pUV).toVar(),occ=float(0).toVar(),far=p.z.negate().smoothstep(30,75).oneMinus();
  If(raw(pUV).lessThan(.999999).and(far.greaterThan(0)),()=>{
   const nx=point(pUV.add(vec2(pixel.x.mul(2),0))).sub(p).toVar(),bx=p.sub(point(pUV.sub(vec2(pixel.x.mul(2),0)))).toVar();
   const ny=point(pUV.sub(vec2(0,pixel.y.mul(2)))).sub(p).toVar(),by=p.sub(point(pUV.add(vec2(0,pixel.y.mul(2))))).toVar();
   const crossN=nx.z.abs().lessThan(bx.z.abs()).select(nx,bx).cross(ny.z.abs().lessThan(by.z.abs()).select(ny,by)).toVar();
   const n=crossN.dot(crossN).greaterThan(1e-14).select(crossN.normalize(),vec3(0,0,1)).toVar();
   If(n.z.lessThan(0),()=>{n.mulAssign(-1);});
   const radius=vec2(proj[0].x,proj[1].y).abs().mul(.58).div(p.z.negate().max(.2));
   const tap=coord=>{
    const v=point(coord).sub(p).toVar(),l=v.length().toVar(),a=float(0).toVar();
    If(l.greaterThan(.025).and(l.lessThan(1.25)),()=>{a.assign(n.dot(v.div(l)).sub(.065).max(0).mul(l.div(1.25).oneMinus().pow(1.3)));});
    return a;
   };
   Loop(samples,({i})=>{
    const a=float(i).mul(6.2831853).div(float(samples)).add(.24),dir=vec2(a.cos(),a.sin()).mul(radius);
    If(algorithm.equal(0),()=>{occ.addAssign(tap(pUV.add(dir.mul(i.mod(2).equal(0).select(.42,.90)))));})
     .Else(()=>{occ.addAssign(tap(pUV.add(dir.mul(.28))).max(tap(pUV.add(dir))));});
   });
  });
  return vec4(occ.div(float(samples)).mul(algorithm.equal(0).select(2.45,2.8)).mul(far).oneMinus().clamp(.48,1),0,0,1);
 })();m.uniforms={depthMap:depth,samples,algorithm};return m;
}
export function createForestAO(renderer,camera){
 let level='off',method='ssao',width=1,height=1,material=null,depthIdentity=null;
 const webgpu=renderer.isWebGPURenderer===true,Target=webgpu?T.RenderTarget:T.WebGLRenderTarget;
 const target=new Target(1,1,{format:T.RedFormat,depthBuffer:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
 const u={depthMap:{value:null},invProjection:{value:new T.Matrix4()},projection:{value:new T.Matrix4()},pixel:{value:new T.Vector2()},samples:{value:4},algorithm:{value:0}};
 if(!webgpu)material=new T.ShaderMaterial({uniforms:u,defines:{NW_AO_SAMPLES:4,NW_AO_ALGORITHM:0},depthTest:false,depthWrite:false,toneMapped:false,vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:glFragment});
 const quad=webgpu?new QuadMesh(material):new FullScreenQuad(material);
 function size(){const scale=level==='high'?.5:.25;target.setSize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));}
 return {get enabled(){return level!=='off';},get level(){return level;},get algorithm(){return method;},get dimensions(){return [target.width,target.height];},
  setLevel(next,algo='ssao'){
   method=algo==='gtao'?'gtao':'ssao';
   if(!webgpu){
    const samples=next==='high'?8:4,algorithm=method==='gtao'?1:0;
    if(material.defines.NW_AO_SAMPLES!==samples||material.defines.NW_AO_ALGORITHM!==algorithm){
     material.defines.NW_AO_SAMPLES=samples;material.defines.NW_AO_ALGORITHM=algorithm;material.needsUpdate=true;
    }
   }
   if(level===next)return;level=next;if(next==='off')target.dispose();else size();
  },
  setSize(w,h){width=w;height=h;if(level!=='off')size();},
  render(depth){
   if(level==='off'||!depth)return null;
   u.depthMap.value=depth;u.invProjection.value.copy(camera.projectionMatrixInverse);u.projection.value.copy(camera.projectionMatrix);
   u.pixel.value.set(1/(depth.image?.width??width),1/(depth.image?.height??height));
   u.samples.value=level==='high'?8:4;u.algorithm.value=method==='gtao'?1:0;
   if(webgpu){
    if(depthIdentity!==depth){material?.dispose();material=nodeAO(depth,u);quad.material=material;depthIdentity=depth;}
    material.uniforms.samples.value=u.samples.value;material.uniforms.algorithm.value=u.algorithm.value;
   }
   const old=renderer.getRenderTarget();renderer.setRenderTarget(target);try{quad.render(renderer);}finally{renderer.setRenderTarget(old);}
   return target.texture;
  }
 };
}
