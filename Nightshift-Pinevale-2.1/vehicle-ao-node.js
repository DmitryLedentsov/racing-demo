import {DoubleSide,NoBlending} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,If,Loop,uniform,uniformArray,texture,textureSize,vec2,vec4,ivec2,float,
 screenUV,positionView,cameraProjectionMatrix,cameraProjectionMatrixInverse} from 'three/tsl';

// Use the same bottom-left sample pattern as GLSL. WebGPU stores depth
// in [0,1] and addresses texture rows from the top left.
export function nodeReceiver(depthTexture,uniforms){
 const depth=texture(depthTexture),pixel=uniform(uniforms.pixel.value);
 const directions=uniformArray(uniforms.directions.value,'vec2');
 const spiral=uniformArray(uniforms.spiral.value,'vec2');
 const gtao=uniform(true);
 const m=new MeshBasicNodeMaterial({side:DoubleSide,toneMapped:false,blending:NoBlending});
 m.fragmentNode=Fn(()=>{
  const size=vec2(textureSize(depth,0)).toVar();
  const point=uv=>{
   const texel=ivec2(uv.flipY().mul(size).clamp(vec2(0),size.sub(1)));
   const z=depth.load(texel).r;
   const q=cameraProjectionMatrixInverse.mul(vec4(uv.mul(2).sub(1),z,1)).toVar();
   return q.xyz.div(q.w);
  };
  const uv=screenUV.flipY().toVar(),p=point(uv).toVar();
  const occ=float(0).toVar();
  If(p.z.sub(positionView.z).abs().lessThanEqual(.025),()=>{
   const derivative=offset=>{
    const a=point(uv.add(offset)).sub(p).toVar(),b=p.sub(point(uv.sub(offset))).toVar();
    return b.z.abs().lessThan(a.z.abs()).select(b,a);
   };
   const nx=derivative(vec2(pixel.x,0)),ny=derivative(vec2(0,pixel.y));
   const n=nx.cross(ny).normalize().toVar();
   If(n.z.lessThan(0),()=>{n.mulAssign(-1);});
   const proj=cameraProjectionMatrix;
   const radius=vec2(proj[0].x,proj[1].y).abs().mul(.5).div(p.z.negate().max(.1)).toVar();
   const tap=(offset,accumulate)=>{
    const q=uv.add(offset.mul(radius)).toVar();
    If(q.greaterThanEqual(vec2(0)).all().and(q.lessThanEqual(vec2(1)).all()),()=>{
     const v=point(q).sub(p).toVar(),l=v.length().toVar();
     If(l.greaterThan(.015).and(l.lessThan(1)),()=>{
      accumulate(n.dot(v.div(l)).sub(.06).max(0).mul(l.oneMinus()));
     });
    });
   };
   If(gtao,()=>{
    Loop(8,({i})=>{
     const horizon=float(0).toVar(),dir=directions.element(i).toVar();
     Loop({start:1,end:5,name:'j'},({j})=>{
      tap(dir.mul(float(j).mul(.25)),v=>horizon.assign(horizon.max(v)));
     });
     occ.addAssign(horizon.div(8));
    });
   }).Else(()=>{
    Loop(32,({i})=>tap(spiral.element(i),v=>occ.addAssign(v.div(32))));
   });
  });
  return vec4(occ.mul(1.6).oneMinus().clamp(.35,1),0,0,1);
 })();
 m.uniforms={depthMap:depth,gtao};
 return m;
}
