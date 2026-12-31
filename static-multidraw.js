import * as T from 'three';

// The native extension can submit a group of previously independent static
// meshes with one call. Existing InstancedMesh groups retain their own draws.
export function createStaticMultiDraw(scene){
 const groups=new Map();let enabled=false,active=false;
 function release(group){
  if(group.batch){group.batch.removeFromParent();group.batch.dispose();group.batch=null;}
  for(const entry of group.entries.values())entry.mesh.layers.mask=entry.mask;
 }
 function add(mesh){
  const material=mesh.material;
  if(!mesh.isMesh||mesh.isInstancedMesh||Array.isArray(material)||material.transparent||mesh.castShadow||mesh.receiveShadow||mesh.layers.mask!==1)return;
  let group=groups.get(material);
  if(!group){group={material,entries:new Map(),batch:null,dirty:true};groups.set(material,group);}
  if(group.entries.has(mesh))return;
  const entry={mesh,mask:mesh.layers.mask,id:-1};group.entries.set(mesh,entry);group.dirty=true;
  mesh.addEventListener('dispose',()=>{
   mesh.layers.mask=entry.mask;group.entries.delete(mesh);group.dirty=true;
   if(!group.entries.size){release(group);groups.delete(material);}
  });
 }
 function rebuild(group){
  release(group);group.dirty=false;
  if(group.entries.size<2)return;
  const geometries=new Set([...group.entries.keys()].map(mesh=>mesh.geometry));
  let vertices=0,indices=0;
  for(const geometry of geometries){vertices+=geometry.attributes.position.count;indices+=geometry.index?.count??0;}
  const batch=new T.BatchedMesh(group.entries.size,vertices,Math.max(1,indices),group.material);
  try{
   const ids=new Map();for(const geometry of geometries)ids.set(geometry,batch.addGeometry(geometry));
   for(const entry of group.entries.values()){
    entry.id=batch.addInstance(ids.get(entry.mesh.geometry));batch.setMatrixAt(entry.id,entry.mesh.matrixWorld);
   }
  }catch(error){batch.dispose();console.warn('Static multi-draw unavailable for material:',error.message);return;}
  batch.frustumCulled=false;batch.matrixAutoUpdate=batch.matrixWorldAutoUpdate=false;
  batch.name='Static multi-draw · '+group.material.name;batch.userData.staticMultiDrawBatch=true;scene.add(batch);group.batch=batch;
 }
 function update(renderer){
  active=false;
  if(!enabled)return;
  const supported=!renderer.isWebGPURenderer&&renderer.extensions?.has('WEBGL_multi_draw')&&!renderer.renderProbe?.bypassBatch;
  for(const group of groups.values()){
   if(!supported){if(group.batch)group.batch.visible=false;for(const entry of group.entries.values())entry.mesh.layers.mask=entry.mask;continue;}
   if(group.dirty)rebuild(group);
   if(!group.batch)continue;
   group.batch.visible=true;active=true;
   for(const entry of group.entries.values()){
    let visible=true;
    for(let object=entry.mesh;object&&object!==scene;object=object.parent)if(!object.visible||!object.parent){visible=false;break;}
    group.batch.setVisibleAt(entry.id,visible);entry.mesh.layers.mask=0;
   }
  }
 }
 return {add,update,setEnabled(value){enabled=!!value;if(!enabled){active=false;for(const group of groups.values()){release(group);group.dirty=true;}}},get info(){return {enabled,active,batches:[...groups.values()].filter(g=>g.batch?.visible).length};}};
}
