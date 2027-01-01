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
 const skyDome=new T.Mesh(new T.SphereGeometry(radius*1.8,40,24),new T.MeshBasicMaterial());const emptySkyMaterial=skyDome.material;skyDome.visible=false;skyDome.frustumCulled=false;skyDome.renderOrder=100;proxy.add(skyDome);
 const cube=new Target(128,{type:T.HalfFloatType,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,generateMipmaps:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:true});
 const camera=new T.CubeCamera(.12,radius*2,cube),generator=new (webgpu?NodePMREMGenerator:T.PMREMGenerator)(renderer);
 const anchor=new T.Vector3(),oldAnchor=new T.Vector3(Infinity,0,Infinity);const filteredTargets=[];let filteredSlot=-1;
 let face=6,result=null,lastSky=null,skyVersion=-1,frame=0,failed=false,captureAge=Infinity;
 const stats={captures:0,faces:0,span:radius*2,resolution:128,pending:false,trees:0,skyVersion:-1};
 function prepare(x,z,background,weatherSky){
  anchor.set(x,track.height(x,z)+1.5,z);proxy.background=weatherSky?null:background??new T.Color(0xa6b8ce);proxy.backgroundIntensity=1;
  skyDome.visible=!!weatherSky;skyDome.position.copy(anchor);if(weatherSky)skyDome.material=weatherSky.material;
  const atmosphere=weatherSky?.profile;
  if(atmosphere){sun.position.copy(atmosphere.direction).multiplyScalar(100);sun.color.copy(atmosphere.sunColor);sun.intensity=atmosphere.sunIntensity;sky.color.copy(atmosphere.ambientColor);sky.groundColor.copy(atmosphere.groundColor);sky.intensity=atmosphere.hemiIntensity;}
  else{sun.position.set(67,66,-34);sun.color.set(0xffeddb);sun.intensity=2.1;sky.color.set(0xdceaff);sky.groundColor.set(0x79715e);sky.intensity=1.25;}
  skyVersion=weatherSky?.version??-1;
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
    filteredSlot=(filteredSlot+1)%3;const filtered=generator.fromCubemap(cube.texture,filteredTargets[filteredSlot]);filteredTargets[filteredSlot]=filtered;result=filtered.texture;
    result.name='Pinevale local HDR reflection';oldAnchor.copy(anchor);captureAge=0;stats.captures++;stats.pending=false;stats.skyVersion=skyVersion;
   }
  }finally{renderer.toneMapping=tone;renderer.toneMappingExposure=exp;renderer.autoClear=auto;renderer.setRenderTarget(target,layer,mip);}
 }
 function update(p,background,initial=false,weatherSky=null,dt=0){
  if(failed)return result;
  captureAge+=dt;
  try{
   const dx=p.x-oldAnchor.x,dz=p.z-oldAnchor.z,teleport=face<6&&Math.hypot(p.x-anchor.x,p.z-anchor.z)>radius;
   if(teleport||face===6&&(initial||captureAge>=1.35)&&(dx*dx+dz*dz>75*75||lastSky!==background||skyVersion!==(weatherSky?.version??-1)))prepare(p.x,p.z,background,weatherSky);
   if(initial){while(face<6)captureFace();}
   else if(face<6&&++frame%3===0)captureFace();
  }catch(error){failed=true;stats.pending=false;console.warn('Local car reflection probe unavailable:',error.message);}
  return result;
 }
 return {update,stats,get texture(){return result;},dispose(){generator.dispose();cube.dispose();for(const target of filteredTargets)target.dispose();groundGeo.dispose();ground.material.dispose();skyDome.geometry.dispose();emptySkyMaterial.dispose();for(const list of treeMeshes)for(const mesh of list){mesh.dispose();mesh.material.dispose();}}};
}
