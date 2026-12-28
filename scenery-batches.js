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
 const eye=new T.Vector3(), treeSettings={mode:'adaptive',distance:250,lod:65};
 const stats={near:0,far:0,crowns:0,trunks:0,triangles:0};
 function setTrees(options={}){
  const next={...treeSettings,...options};
  if(!['adaptive','original','noTrees','unlitTrees','noCrowns','noTrunks'].includes(next.mode)||!Number.isFinite(next.distance)||next.distance<0||!Number.isFinite(next.lod)||next.lod<0)throw Error('Invalid tree settings');
  Object.assign(treeSettings,next);
 }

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
 function update(camera,collisionAnchors=[]){
  eye.setFromMatrixPosition(camera.matrixWorld);
  for(const key of Object.keys(stats))stats[key]=0;
  viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection,camera.coordinateSystem,camera.reversedDepth);
  frame++;
  for(const [part,batch] of batches){
   let count=0;
   const tree=part.tree;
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
     let visible=inView&&(!cell||cell.visible);
     if(visible&&cell&&part.maxDistance!==undefined)visible=cell.box.distanceToPoint(eye)<(typeof part.maxDistance==='function'?part.maxDistance():part.maxDistance);
     if(visible&&tree){
      const mode=treeSettings.mode;
      const d=cell.box.distanceToPoint(eye);
      const hidden=mode==='noTrees'||treeSettings.distance===0||d>=treeSettings.distance||(mode==='noCrowns'&&tree.crown)||(mode==='noTrunks'&&!tree.crown);
      // Collision trees are independent of graphics settings. Always keep a
      // cheap visible trunk near racers, including with trees disabled.
      const safetyTrunk=!tree.crown&&hidden&&collisionAnchors.some(p=>cell.box.distanceToPoint(p)<80);
      const far=safetyTrunk||mode==='unlitTrees'||(mode==='adaptive'&&d>treeSettings.lod);
      visible=(!hidden||safetyTrunk)&&tree.far===far;
     }
     if(visible!==range.visible){range.visible=visible;batch.dirty=true;}
     if(visible)count+=range.data.length/16;
    }
   }
   if(tree&&count){
    stats[tree.far?'far':'near']+=count;
    stats[tree.crown?'crowns':'trunks']+=count;
    stats.triangles+=count*(part.g.index?.count??part.g.attributes.position.count)/3;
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
    if(tree){mesh.userData.treeBatch=true;mesh.castShadow=false;mesh.receiveShadow=false;}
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
 return {add,update,setTrees,get treeSettings(){return {...treeSettings};},get treeStats(){return {...stats};}};
}
