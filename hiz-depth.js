import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {Fn,texture,textureSize,vec2,ivec2,uv,vec4} from 'three/tsl';

// Standard (non-reversed) depth: retain the farthest sample, including sky.
// Separate targets avoid sampling a texture while it is a render attachment.
export function createHiZ(renderer){
 const levels=[],quad=new QuadMesh();
 let source=null,width=0,height=0;
 function release(){for(const l of levels){l.target.dispose();l.material.dispose();}levels.length=0;source=null;}
 function build(depth,w,h){
  if(source===depth&&width===w&&height===h)return;
  release();source=depth;width=w;height=h;
  while(w>1||h>1){
   w=Math.ceil(w/2);h=Math.ceil(h/2);
   const target=new T.RenderTarget(w,h,{type:T.FloatType,format:T.RedFormat,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
   const levelWidth=w,levelHeight=h;
   const input=texture(levels.at(-1)?.target.texture??depth);
   const material=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false});
   material.fragmentNode=Fn(()=>{
    const size=ivec2(textureSize(input,0));
    const p=ivec2(uv().mul(vec2(levelWidth,levelHeight)).floor()).mul(2);
    const load=(x,y)=>input.load(p.add(ivec2(x,y)).min(size.sub(1))).r;
    const far=load(0,0).max(load(1,0)).max(load(0,1)).max(load(1,1));
    return vec4(far,0,0,1);
   })();
   levels.push({target,material});
  }
 }
 return {render(target){
  if(!target?.depthTexture||target.samples||renderer.reversedDepthBuffer)return false;
  build(target.depthTexture,target.width,target.height);
  const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
  try{for(const l of levels){quad.material=l.material;renderer.setRenderTarget(l.target);quad.render(renderer);}}
  finally{renderer.setRenderTarget(previous,face,mip);}
  return true;
 },release,get count(){return levels.length;}};
}
