import * as T from 'three';
import {CubeRenderTarget,PMREMGenerator as NodePMREMGenerator,MeshLambertNodeMaterial} from 'three/webgpu';

// One shared HDR probe for the race grid. Render a separate, very cheap static
// representation of the nearby forest so the main scene's LODs, shadow maps,
// grass buffers and camera never need to change for a reflection capture.
export function createValeCarReflections(renderer,track,trees,textures){
 const webgpu=renderer.isWebGPURenderer,Target=webgpu?CubeRenderTarget:T.WebGLCubeRenderTarget;
 if(!webgpu&&!renderer.extensions.has('EXT_color_buffer_float'))return null;
 const proxy=new T.Scene(),Lambert=webgpu?MeshLambertNodeMaterial:T.MeshLambertMaterial;
 const sky=new T.HemisphereLight(0xdceaff,0x79715e,1.25),sun=new T.DirectionalLight(0xffeddb,2.1);
 sun.position.set(67,66,-34);proxy.add(sky,sun,sun.target);
 const radius=92,capacity=420,dummy=new T.Matrix4();
 const treeMeshes=trees.map(levels=>levels[3].map(part=>{
  const mat=new Lambert({map:part.m.map,color:part.m.color.clone(),side:T.DoubleSide,alphaTest:part.crossBillboard?part.m.alphaTest:.36});
  const mesh=new T.InstancedMesh(part.g,mat,capacity);mesh.count=0;mesh.frustumCulled=false;proxy.add(mesh);return mesh;
 }));
 const groundGeo=new T.PlaneGeometry(radius*2,radius*2,24,24).rotateX(-Math.PI/2);
 const ground=new T.Mesh(groundGeo,new Lambert({map:textures.ground,color:0xada18d}));ground.frustumCulled=false;proxy.add(ground);
 const cube=new Target(128,{type:T.HalfFloatType,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,generateMipmaps:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:true});
 const camera=new T.CubeCamera(.12,radius*2,cube),generator=new (webgpu?NodePMREMGenerator:T.PMREMGenerator)(renderer);
 const anchor=new T.Vector3(),oldAnchor=new T.Vector3(Infinity,0,Infinity);let filtered=null;
 let face=6,result=null,lastSky=null,frame=0,failed=false;
 const stats={captures:0,faces:0,span:radius*2,resolution:128,pending:false,trees:0};
 function prepare(x,z,background){
  anchor.set(x,track.height(x,z)+1.5,z);proxy.background=background??new T.Color(0xa6b8ce);proxy.backgroundIntensity=1;
  const choices=[];
  for(let tz=Math.floor((z-radius)/72);tz<=Math.floor((z+radius)/72);tz++)for(let tx=Math.floor((x-radius)/72);tx<=Math.floor((x+radius)/72);tx++){
   for(const [type,matrices] of track.treeMatrices(tx,tz).entries())for(let i=0;i<matrices.length;i+=16){
    const dx=matrices[i+12]-x,dz=matrices[i+14]-z,d2=dx*dx+dz*dz;
    if(d2<radius*radius)choices.push({type,matrices,i,d2});
   }
  }
  choices.sort((a,b)=>a.d2-b.d2);const counts=trees.map(()=>0);
  for(const item of choices.slice(0,capacity)){
   const at=counts[item.type]++;dummy.fromArray(item.matrices,item.i);
   for(const mesh of treeMeshes[item.type])mesh.setMatrixAt(at,dummy);
  }
  for(let i=0;i<treeMeshes.length;i++)for(const mesh of treeMeshes[i]){mesh.count=counts[i];mesh.instanceMatrix.needsUpdate=true;}
  stats.trees=counts.reduce((a,b)=>a+b,0);
  ground.position.set(x,0,z);const p=groundGeo.attributes.position,uv=groundGeo.attributes.uv;
  for(let i=0;i<p.count;i++){const px=p.getX(i)+x,pz=p.getZ(i)+z;p.setY(i,track.height(px,pz)-.035);uv.setXY(i,px/3,pz/3);}
  p.needsUpdate=uv.needsUpdate=true;groundGeo.computeVertexNormals();
  camera.position.copy(anchor);camera.updateMatrixWorld(true);
  if(camera.coordinateSystem!==renderer.coordinateSystem){camera.coordinateSystem=renderer.coordinateSystem;camera.updateCoordinateSystem();}
  face=0;stats.pending=true;lastSky=background;
 }
 function captureFace(){
  const target=renderer.getRenderTarget(),layer=renderer.getActiveCubeFace?.()??0,mip=renderer.getActiveMipmapLevel?.()??0;
  const tone=renderer.toneMapping,exp=renderer.toneMappingExposure,auto=renderer.autoClear;
  try{
   renderer.toneMapping=T.NoToneMapping;renderer.toneMappingExposure=1;renderer.autoClear=true;
   renderer.setRenderTarget(cube,face,0);renderer.render(proxy,camera.children[face]);face++;stats.faces++;
   if(face===6){
    filtered=generator.fromCubemap(cube.texture,filtered);result=filtered.texture;
    result.name='Pinevale local HDR reflection';oldAnchor.copy(anchor);stats.captures++;stats.pending=false;
   }
  }finally{renderer.toneMapping=tone;renderer.toneMappingExposure=exp;renderer.autoClear=auto;renderer.setRenderTarget(target,layer,mip);}
 }
 function update(p,background,initial=false){
  if(failed)return result;
  try{
   const dx=p.x-oldAnchor.x,dz=p.z-oldAnchor.z,teleport=face<6&&Math.hypot(p.x-anchor.x,p.z-anchor.z)>radius;
   if(teleport||face===6&&(dx*dx+dz*dz>75*75||lastSky!==background))prepare(p.x,p.z,background);
   if(initial){while(face<6)captureFace();}
   else if(face<6&&++frame%3===0)captureFace();
  }catch(error){failed=true;stats.pending=false;console.warn('Local car reflection probe unavailable:',error.message);}
  return result;
 }
 return {update,stats,get texture(){return result;},dispose(){generator.dispose();cube.dispose();filtered?.dispose();groundGeo.dispose();ground.material.dispose();for(const list of treeMeshes)for(const mesh of list){mesh.dispose();mesh.material.dispose();}}};
}
