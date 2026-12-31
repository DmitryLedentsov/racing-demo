import * as T from 'three';

// Inventory of the application's resources, not driver residency. No readback.
// Include array layers, cube faces, explicit compressed mip chains and MSAA.
export function textureBytes(texture){
 const image=texture.image,faces=Array.isArray(image)?image:[image];
 const channels=texture.format===T.RedFormat?1:texture.format===T.RGFormat?2:texture.format===T.RGBFormat?3:4;
 const component=texture.type===T.FloatType?4:texture.type===T.HalfFloatType?2:1;
 const pixel=texture.isDepthTexture?(texture.type===T.UnsignedShortType?2:4):channels*component;
 let total=0;
 for(const face of faces){
  const chain=face?.mipmaps?.length?face.mipmaps:texture.mipmaps;
  if(chain?.length&&chain.every(m=>m.data?.byteLength)){
   total+=chain.reduce((sum,m)=>sum+m.data.byteLength,0);
   continue;
  }
  let w=face?.width,h=face?.height,layers=face?.depth||1;
  while(w&&h){
   total+=w*h*layers*pixel;
   if(!texture.generateMipmaps||w===1&&h===1&&(!texture.isData3DTexture||layers===1))break;
   w=Math.max(1,w>>1);h=Math.max(1,h>>1);
   if(texture.isData3DTexture)layers=Math.max(1,layers>>1);
  }
 }
 return total;
}

export function inventory(renderer,scene,extras,targets){
 const seen=new Set(),textures=[],bytes={textures:0,targets:0,vertices:0,indices:0,instances:0};
 function buffer(attr,kind){
  const data=attr?.data??attr;
  if(!data?.array||seen.has(data))return;
  seen.add(data);bytes[kind]+=data.array.byteLength;
 }
 function add(texture,name,group='textures'){
  if(!texture?.isTexture||seen.has(texture))return;
  seen.add(texture);
  const size=textureBytes(texture),image=texture.image;
  bytes[group]+=size;
  textures.push({name:texture.name||name,group,bytes:size,format:texture.format,type:texture.type,
   width:texture.isCubeTexture?image?.[0]?.width:image?.width,height:texture.isCubeTexture?image?.[0]?.height:image?.height,
   layers:texture.isCubeTexture?6:image?.depth??1,mipmaps:texture.generateMipmaps||!!texture.mipmaps?.length});
 }
 function target(rt){
  if(!rt||seen.has(rt))return;
  seen.add(rt);
  for(const tex of rt.textures??[rt.texture]){
   add(tex,'Render target','targets');
   if(rt.samples>1)bytes.targets+=textureBytes(tex)*rt.samples;
  }
  add(rt.depthTexture,'Depth','targets');
  if(rt.depthBuffer){
   const depth=rt.width*rt.height*4;
   if(rt.samples>1)bytes.targets+=depth*rt.samples;
   if(!rt.depthTexture)bytes.targets+=depth;
  }
 }
 for(const rt of targets)target(rt);
 for(const [name,tex] of Object.entries(extras))add(tex,name);
 add(scene.environment,'Environment');add(scene.background,'Background');
 function material(m){
  if(!m||seen.has(m))return;
  seen.add(m);
  for(const k in m)if(m[k]?.isTexture)add(m[k],m.name||k);
  for(const k in m.uniforms)add(m.uniforms[k]?.value,k);
 }
 scene.traverse(o=>{
  target(o.shadow?.map);
  const g=o.geometry;
  if(g&&!seen.has(g)){
   seen.add(g);buffer(g.index,'indices');
   for(const a of Object.values(g.attributes))buffer(a,'vertices');
  }
  buffer(o.instanceMatrix,'instances');buffer(o.instanceColor,'instances');
  if(Array.isArray(o.material))o.material.forEach(material);else material(o.material);
 });
 textures.sort((a,b)=>b.bytes-a.bytes);
 return {estimatedBytes:Object.values(bytes).reduce((a,b)=>a+b,0),bytes,textures,renderer:{...renderer.info.memory}};
}

// Observe texture submission only while profiling. Do not wrap draw calls,
// uniforms or buffer bindings. Drivers can defer actual transfers until draw.
export function watchTextures(renderer,record){
 const queue=renderer.backend?.device?.queue,api=queue??renderer.getContext();
 const names=queue?['writeTexture','copyExternalImageToTexture']:
  ['texImage2D','texImage3D','texSubImage2D','texSubImage3D','compressedTexImage2D','compressedTexSubImage2D','generateMipmap'];
 const undo=[];
 for(const name of names){
  const original=api[name],own=Object.hasOwn(api,name);
  if(!original)continue;
  function timed(){
   const start=performance.now();
   try{return original.apply(this,arguments);}
   finally{record(name,performance.now()-start);}
  }
  try{api[name]=timed;}catch{continue;}
  undo.push(()=>{if(api[name]===timed){if(own)api[name]=original;else delete api[name];}});
 }
 return ()=>undo.forEach(restore=>restore());
}

export function resourceLoads(start=0){
 return performance.getEntriesByType('resource')
  .filter(e=>e.responseEnd>=start&&/\.(webp|png|jpe?g|ktx2?|bin|hdr|exr)(\?|$)/i.test(e.name))
  .map(e=>({path:new URL(e.name).pathname,start:e.startTime,ms:e.duration,bytes:e.encodedBodySize}))
  .sort((a,b)=>b.ms-a.ms).slice(0,128);
}
