import * as T from 'three';
import {Node,PMREMGenerator as NodePMREMGenerator} from 'three/webgpu';
import {mix,uniform,uniformCubeTexture,materialEnvRotation,nodeObject} from 'three/tsl';

// PMREMNode's regular texture uniforms merge when both initially point at
// the same cube. Independent cube uniforms keep the pending sampler live.
class VehicleReflectionNode extends Node {
 constructor(from,to,progress,maxLod){
  super('vec3');this.previous=uniformCubeTexture(from);this.next=uniformCubeTexture(to);this.previousLod=uniform(maxLod(from));this.nextLod=uniform(maxLod(to));this.progress=progress;
 }
 setTextures(from,to,maxLod){this.previous.value=from;this.next.value=to;this.previousLod.value=maxLod(from);this.nextLod.value=maxLod(to);}
 setup(builder){
  const direction=materialEnvRotation.mul(builder.context.getUV(this,builder));
  const r=builder.context.getTextureLevel(this,builder).clamp(),mip=r.mul(r.oneMinus().add(1));
  return mix(this.previous.sample(direction).level(mip.mul(this.previousLod)).rgb,this.next.sample(direction).level(mip.mul(this.nextLod)).rgb,this.progress);
 }
}

// Keep both roughness-filtered cubemaps available until the crossfade finishes.
// This costs an additional environment sample on the car, not six new renders
// on each animation frame. A newer capture waits for the current fade to land.
export function createVehicleEnvironment(renderer,initial,onChange=()=>{}){
 const node=renderer.isWebGPURenderer===true,cache=new WeakMap(),materials=new Set();
 const progress=uniform(1),glBlend={value:1},glPrevious={value:null},glMaxLod={value:0},glFlip={value:1};
 let generator=null,from=null,to=null,pending=null,elapsed=1.35;
 const duration=1.35;
 let blendNode=null;
 function pmrem(source){
  if(!source||source.isPMREMTexture)return source;
  if(!cache.has(source)){
   if(!node&&!renderer.extensions.has('EXT_color_buffer_float'))return source;
   generator??=new (node?NodePMREMGenerator:T.PMREMGenerator)(renderer);
   try{const target=source.isCubeTexture?generator.fromCubemap(source):generator.fromEquirectangular(source);cache.set(source,target.texture);}
   catch(error){console.warn('Vehicle HDR prefilter unavailable:',error.message);cache.set(source,source);}
  }
  return cache.get(source);
 }
 function maxLod(texture){return Math.max(0,(texture.isCompressedCubeTexture?texture.image[0].mipmaps.length:texture.mipmaps.length)-1);}
 function renderTargetTexture(texture){return texture.isRenderTargetTexture===true;}
 function refreshNodes(){
  if(!node||!from||!to)return;
  blendNode=nodeObject(new VehicleReflectionNode(from,to,progress,maxLod));
 }
 function bind(material){
  if(!material?.envMap||materials.has(material))return;
  if(!to?.isPMREMTexture){if(to)material.envMap=to;return;}
  materials.add(material);material.envMap=to;
  if(node&&material.isNodeMaterial)material.envNode=blendNode;
  else{
   const previous=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
   material.customProgramCacheKey=()=>key()+'|vehicle-hdr-transition';
   material.onBeforeCompile=function(shader,r){
    previous.call(this,shader,r);
    if(shader.fragmentShader.includes('nsVehicleEnvBlend'))return;
    Object.assign(shader.uniforms,{nsVehiclePreviousEnv:glPrevious,nsVehiclePreviousLod:glMaxLod,nsVehiclePreviousFlip:glFlip,nsVehicleEnvBlend:glBlend});
    const env=T.ShaderChunk.envmap_physical_pars_fragment
     .replace('textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD )','nsVehicleRadiance( envMapRotation * worldNormal, 1.0 )')
     .replace('textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) )','nsVehicleRadiance( envMapRotation * reflectVec, roughness )')
     .replace('textureLod( envMap, envMapRotation * retroVec, roughnessToMip( roughness ) )','nsVehicleRadiance( envMapRotation * retroVec, roughness )');
    const sample=`#if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_PMREM)
     uniform samplerCube nsVehiclePreviousEnv;
     uniform float nsVehiclePreviousLod,nsVehiclePreviousFlip,nsVehicleEnvBlend;
     vec4 nsVehicleRadiance(vec3 direction,float roughness){
      vec4 next=textureLod(envMap,direction,roughnessToMip(roughness));
      if(nsVehicleEnvBlend>=.999)return next;
      float r=clamp(roughness,0.,1.);
      vec4 previous=textureLod(nsVehiclePreviousEnv,vec3(direction.x*nsVehiclePreviousFlip,direction.yz),nsVehiclePreviousLod*r*(2.-r));
      return mix(previous,next,nsVehicleEnvBlend);
     }
     #endif\n`;
    shader.fragmentShader=shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',sample+env);
   };
  }
  material.needsUpdate=true;
 }
 function begin(texture,immediate=false){
  const previousFrom=from,previousTo=to;
  from=immediate||!to?texture:to;to=texture;
  if(!to?.isPMREMTexture){elapsed=duration;progress.value=glBlend.value=1;onChange(to);return;}
  elapsed=immediate?duration:0;progress.value=glBlend.value=immediate?1:0;
  glPrevious.value=from;glMaxLod.value=maxLod(from);glFlip.value=renderTargetTexture(from)===renderTargetTexture(to)?1:-1;
  const orientationChanged=!previousFrom||!previousTo||renderTargetTexture(previousFrom)!==renderTargetTexture(from)||renderTargetTexture(previousTo)!==renderTargetTexture(to);
  const layoutChanged=!previousTo||!previousTo.isPMREMTexture||maxLod(previousTo)!==maxLod(to);
  if(node){if(orientationChanged||!blendNode)refreshNodes();else blendNode.setTextures(from,to,maxLod);}
  for(const material of materials){
   material.envMap=to;if(node&&material.isNodeMaterial&&orientationChanged)material.envNode=blendNode;
   if(orientationChanged||layoutChanged)material.needsUpdate=true;
  }
  onChange(to);
 }
 function set(source){
  if(!source)return;
  const texture=pmrem(source);
  if(texture===to){pending=null;return;}
  if(texture===pending)return;
  if(!to||!to.isPMREMTexture||!texture.isPMREMTexture){begin(texture,true);return;}
  if(elapsed<duration){pending=texture;return;}
  begin(texture);
 }
 function update(dt){
  if(elapsed>=duration)return;
  elapsed=Math.min(duration,elapsed+Math.max(0,dt));
  const t=elapsed/duration;progress.value=glBlend.value=t*t*(3-2*t);
  if(elapsed===duration&&pending){const texture=pending;pending=null;if(texture!==to)begin(texture);}
 }
 if(initial)begin(pmrem(initial),true);
 return {set,bind,update,retain(live){for(const material of materials)if(!live.has(material))materials.delete(material);},release(material){materials.delete(material);},get texture(){return to;},get stats(){return {progress:glBlend.value,pending:!!pending,active:elapsed<duration};}};
}
