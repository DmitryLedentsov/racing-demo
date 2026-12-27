import * as T from 'three';
import {TILE} from './rural-data.js';

// Group the grass matrices once at streaming time. All species in a cell
// share a conservative world-space box and one visibility test per frame.
function partition(source,cells){
 const size=TILE/4,groups=new Map(),matrix=new T.Matrix4(),sphere=new T.Sphere(),bounds=new T.Box3();
 const data=source.instanceMatrix.array;
 for(let i=0;i<source.count;i++){
  source.getMatrixAt(i,matrix);
  const x=Math.floor(data[i*16+12]/size),z=Math.floor(data[i*16+14]/size),key=x+','+z;
  let cell=cells.get(key);
  if(!cell){cell={box:new T.Box3(),frame:-1};cells.set(key,cell);}
  sphere.copy(source.geometry.boundingSphere).applyMatrix4(matrix);
  cell.box.union(sphere.getBoundingBox(bounds));
  if(!groups.has(cell))groups.set(cell,[]);
  groups.get(cell).push(i);
 }
 const ranges=[],sorted=new Float32Array(data.length);
 let offset=0;
 for(const [cell,ids] of groups){
  const start=offset;
  for(const id of ids){
   sorted.set(data.subarray(id*16,id*16+16),offset);
   offset+=16;
  }
  ranges.push({cell,data:sorted.subarray(start,offset),visible:false});
 }
 source.instanceMatrix.array=sorted;
 return ranges;
}

// Keep one draw per shared part, repacking only on visibility changes.
export function createSceneryBatches(scene){
 const batches=new Map(),frustum=new T.Frustum(),viewProjection=new T.Matrix4();
 let frame=0;
 function add(part,source,cells){
  let batch=batches.get(part);
  if(!batch){
   batch={sources:new Map(),mesh:null,dirty:true};
   batches.set(part,batch);
  }
  const ranges=cells?partition(source,cells):[{data:source.instanceMatrix.array,visible:false}];
  batch.sources.set(source,ranges);
  source.addEventListener('dispose',()=>{
   batch.sources.delete(source);
   if(ranges.some(r=>r.visible))batch.dirty=true;
  });
 }
 function update(camera){
  viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection);
  frame++;
  for(const [part,batch] of batches){
   let count=0;
   for(const [source,ranges] of batch.sources){
    const inView=source.visible&&frustum.intersectsSphere(source.boundingSphere);
    if(!inView&&!source.inBatch)continue;
    source.inBatch=inView;
    for(const range of ranges){
     const cell=range.cell;
     if(inView&&cell&&cell.frame!==frame){
      cell.frame=frame;
      cell.visible=frustum.intersectsBox(cell.box);
     }
     const visible=inView&&(!cell||cell.visible);
     if(visible!==range.visible){range.visible=visible;batch.dirty=true;}
     if(visible)count+=range.data.length/16;
    }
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
    mesh.frustumCulled=mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
    scene.add(mesh);
   }
   mesh.visible=true;
   mesh.count=count;
   const attr=mesh.instanceMatrix;
   let offset=0;
   for(const ranges of batch.sources.values())for(const range of ranges){
    if(!range.visible)continue;
    attr.array.set(range.data,offset);
    offset+=range.data.length;
   }
   attr.clearUpdateRanges();
   attr.addUpdateRange(0,offset);
   attr.needsUpdate=true;
  }
  return frustum;
 }
 return {add,update};
}
