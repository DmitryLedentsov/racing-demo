// Both r188 renderers pass clip-space Vector4.z without dividing by w.
// For this perspective camera, a band spans approximately 12 metres.
const band=z=>Math.floor(z/12);
export function opaqueSort(a,b){
 return a.groupOrder-b.groupOrder || a.renderOrder-b.renderOrder ||
  band(a.z)-band(b.z) || a.material.id-b.material.id ||
  (a.materialVariant??0)-(b.materialVariant??0) || a.z-b.z || a.id-b.id;
}

export function indexedCopy(source){
 if(source.index||Object.keys(source.morphAttributes).length)return source;
 // Compare complete vertex records byte for byte. A tolerance can merge
 // distinct transformed positions on Paint, invalidating the entire mesh.
 const attrs=Object.entries(source.attributes),count=source.attributes.position.count;
 if(attrs.some(([,a])=>a.isInterleavedBufferAttribute||a.count!==count))return source;
 const streams=attrs.map(([,a])=>({
  bytes:new Uint8Array(a.array.buffer,a.array.byteOffset,a.array.byteLength),
  stride:a.itemSize*a.array.BYTES_PER_ELEMENT
 }));
 const lookup=new Map(),rows=[],indices=[];
 for(let i=0;i<count;i++){
  let key='';
  for(const {bytes,stride} of streams){
   for(let j=i*stride,end=j+stride;j<end;j++)key+=String.fromCharCode(bytes[j]);
  }
  let index=lookup.get(key);
  if(index===undefined){
   index=rows.length;
   lookup.set(key,index);
   rows.push(i);
  }
  indices.push(index);
 }
 if(rows.length===count)return source;
 const copy=source.clone();
 for(const [name,a] of attrs){
  const k=a.itemSize,data=new a.array.constructor(rows.length*k);
  for(let i=0;i<rows.length;i++)for(let j=0;j<k;j++)data[i*k+j]=a.array[rows[i]*k+j];
  const dest=copy.attributes[name];
  dest.array=data;
  dest.count=rows.length;
 }
 copy.setIndex(indices);
 return copy;
}

export function createRenderOptions(renderer,scene){
 const flags={indexed:false,frontFirst:false,noSpots:false};
 const stock=new WeakMap(),original=new WeakMap(),spots=[],swaps=[],hidden=[];

 function bind(player,rivals){
  const previous=new Set(swaps.map(s=>s.entry));
  spots.length=swaps.length=0;
  scene.traverse(o=>{if(o.isSpotLight)spots.push(o);});
  // Track each mesh's immutable rest geometry; never index a mutable dent.
  for(const parts of [player,...rivals]){
   for(const root of [parts.body,...parts.wheels,parts.lod].filter(Boolean))root.traverse(mesh=>{
    if(!mesh.isMesh||mesh.userData.generatedGlass)return;
    const base=mesh.geometry;
    let entry=original.get(mesh);
    if(!entry){
     if(!stock.has(base))stock.set(base,{base,copy:null});
     entry=stock.get(base);original.set(mesh,entry);
    }
    swaps.push({mesh,entry});
    if(flags.indexed)entry.copy??=indexedCopy(entry.base);
   });
  }
  for(const entry of previous)if(!swaps.some(s=>s.entry===entry)&&entry.copy&&entry.copy!==entry.base){
   entry.copy.dispose();entry.copy=null;
  }
 }
 function set(key,value){
  if(!Object.hasOwn(flags,key))throw Error('Unknown render option '+key);
  if(key==='indexed'&&value){
   for(const {entry} of swaps)entry.copy??=indexedCopy(entry.base);
  }
  if(key==='frontFirst')renderer.setOpaqueSort(value?opaqueSort:null);
  flags[key]=!!value;
 }
 // Run outside wheel batching so identical wheels share the same index buffer.
 function withGeometry(draw){
  if(!flags.indexed)return draw();
  try{
   for(const {mesh,entry} of swaps)if(mesh.geometry===entry.base)mesh.geometry=entry.copy;
   return draw();
  }finally{
   for(const {mesh,entry} of swaps)if(mesh.geometry===entry.copy)mesh.geometry=entry.base;
  }
 }
 // Run inside the probe, after any temporary proxies have been added.
 function passes(draw){
  const auto=scene.matrixWorldAutoUpdate;
  try{
   if(auto){
    scene.updateMatrixWorld();
    scene.matrixWorldAutoUpdate=false;
   }
   if(flags.noSpots)for(const light of spots)if(light.visible){
    hidden.push(light);
    light.visible=false;
   }
   return draw();
  }finally{
   scene.matrixWorldAutoUpdate=auto;
   for(const light of hidden)light.visible=true;
   hidden.length=0;
  }
 }
 // Shared stock buffers only, independent of car count and render passes.
 function stats(){
  const unique=new Set(swaps.map(s=>s.entry));
  let vertices=0,baseVertices=0,indexed=0;
  for(const {base,copy} of unique){
   const g=flags.indexed&&copy?copy:base;
   vertices+=g.attributes.position.count;
   baseVertices+=base.attributes.position.count;
   if(g.index)indexed++;
  }
  return {vertices,baseVertices,indexed,total:unique.size};
 }
 return {bind,set,withGeometry,passes,stats};
}
