import * as T from 'three';

// Tiles have independent lifetimes and visibility, but share vegetation assets.
// Keep one GPU draw per part, repacking only when its visible tiles change.
// Tile matrices and bounding spheres are already in world space.
export function createSceneryBatches(scene){
 const batches=new Map(),frustum=new T.Frustum(),viewProjection=new T.Matrix4();
 function add(part,source){
  let batch=batches.get(part);
  if(!batch){
   batch={sources:new Set(),mesh:null,dirty:true};
   batches.set(part,batch);
  }
  batch.sources.add(source);
  source.inBatch=false;
  source.addEventListener('dispose',()=>{
   batch.sources.delete(source);
   if(source.inBatch)batch.dirty=true;
  });
 }
 function update(camera){
  viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection);
  for(const [part,batch] of batches){
   let count=0;
   for(const source of batch.sources){
    const visible=source.visible&&frustum.intersectsSphere(source.boundingSphere);
    if(visible!==source.inBatch){source.inBatch=visible;batch.dirty=true;}
    if(visible)count+=source.count;
   }
   if(!batch.dirty)continue;
   batch.dirty=false;
   let mesh=batch.mesh;
   if(!count){if(mesh)mesh.visible=false;continue;}
   if(!mesh||count>mesh.instanceMatrix.count){
    if(mesh){scene.remove(mesh);mesh.dispose();}
    const capacity=T.MathUtils.ceilPowerOfTwo(Math.max(64,count));
    mesh=batch.mesh=new T.InstancedMesh(part.g,part.m,capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled=false;
    scene.add(mesh);
   }
   mesh.visible=true;
   mesh.count=count;
   const attr=mesh.instanceMatrix;
   let offset=0;
   for(const source of batch.sources){
    if(!source.inBatch)continue;
    attr.array.set(source.instanceMatrix.array,offset);
    offset+=source.count*16;
   }
   attr.clearUpdateRanges();
   attr.addUpdateRange(0,offset);
   attr.needsUpdate=true;
  }
 }
 return {add,update};
}
