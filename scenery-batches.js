import {markDirty,uploadRanges,updateSpan} from './upload-ranges.js?v=gpu2';
import * as T from 'three';
import {StorageInstancedBufferAttribute} from 'three/webgpu';
import {instanceBounds} from './vale-visibility.js?v=gpu2';
import {TILE} from './rural-data.js';
import {retireBorrowedGeometry,retireRenderObject} from './render-retirement.js';
import {ALL_PLANES,boxPlaneMask,boxInPlanes,boxRejectPlane} from './frustum-mask.js?v=gpu2';

// Group the grass matrices once at streaming time. All species in a cell
// share a conservative world-space box and one visibility test per frame.
function* partition(source,cells,part,track){
 const size=part.forestPlant||part.forestPebble?TILE/8:TILE/4,groups=new Map(),matrix=new T.Matrix4(),sphere=new T.Sphere(),bounds=new T.Box3();
 if(!source.geometry.boundingSphere)source.geometry.computeBoundingSphere();
 const fullBounds=new T.Box3(),localSphere=source.geometry.boundingSphere.clone();
 if(part.farPart){const g=part.farPart.g;if(!g.boundingSphere)g.computeBoundingSphere();localSphere.union(g.boundingSphere);}
 if(part.forestPlant){
  // Wind and a wider low-detail grass card must both fit in the cell.
  const g=part.g;if(!g.boundingBox)g.computeBoundingBox();
  const bend=.065*Math.pow(Math.max(0,g.boundingBox.max.y),1.35);
  localSphere.radius+=Math.hypot(bend,bend*.6)+.04;
 }
 const data=source.instanceMatrix.array;
 const roadDistances=track&&part.forestPlant?new Float32Array(source.count):null;
 const hashes=part.thinDistance?new Float64Array(source.count):null;
 for(let i=0;i<source.count;i++){
  source.getMatrixAt(i,matrix);
  const x=Math.floor(data[i*16+12]/size),z=Math.floor(data[i*16+14]/size),key=size+':'+x+','+z;
  let cell=cells.get(key);
  if(!cell){cell={box:new T.Box3(),frame:-1,roadDistance:Infinity,roadFade:.65};cells.set(key,cell);}
  if(track&&(part.forestPlant||part.forestPebble)){
   const distance=track.roadInfo(data[i*16+12],data[i*16+14]).distance;
   if(roadDistances)roadDistances[i]=distance;
   if(distance<cell.roadDistance){cell.roadDistance=distance;cell.roadFade=.65*T.MathUtils.smoothstep(distance,8,32);}
  }
  if(hashes)hashes[i]=Math.sin(data[i*16+12]*19.17+data[i*16+14]*9.13);
  sphere.copy(localSphere).applyMatrix4(matrix);
  sphere.getBoundingBox(bounds);cell.box.union(bounds);cell.frame=cell.densityFrame=-1;fullBounds.union(bounds);
  if(!groups.has(cell))groups.set(cell,[]);
  groups.get(cell).push(i);
  if((i&255)===255)yield;
 }
 // All species sharing a cell map expand the same tile bounds. Using the
 // individual species' sphere for a distance rejection would be too tight
 // since a neighbouring species can extend its cell toward the camera.
 const tile=cells.tileBounds??={box:new T.Box3(),frame:-1,distance:0};
 tile.box.union(fullBounds);tile.frame=-1;
 const ranges=[],sorted=new Float32Array(data.length);
 let offset=0;
 for(const [cell,ids] of groups){
  const start=offset;
  if(hashes)ids.sort((a,b)=>hashes[a]-hashes[b]);
  for(const id of ids){
   sorted.set(data.subarray(id*16,id*16+16),offset);
   offset+=16;
  }
  const rank=part.forestPlant?Float32Array.from(ids,(_,i)=>part.thinDistance?(i+.5)/ids.length:-1):null;
  const road=roadDistances?Float32Array.from(ids,id=>roadDistances[id]):null;
  const light=part.bakedCover?new Float32Array(ids.length*3):null;
  if(light)ids.forEach((id,j)=>track.bake.sampleCover(data[id*16+12],data[id*16+14],light,j*3));
  const boxes=track?.fixed&&!part.forestPlant?ids.map(id=>{
   matrix.fromArray(data,id*16);
   const box=instanceBounds(source.geometry,matrix);
   if(part.farPart)box.union(instanceBounds(part.farPart.g,matrix));
   return box;
  }):null;
  const instanceBox=boxes&&boxes.reduce((box,b)=>box.union(b),new T.Box3());
  ranges.push({cell,data:sorted.subarray(start,offset),road,rank,light,visible:false,boxes,instanceBox,mask:boxes&&new Uint8Array(ids.length),selected:ids.length,band:0});
  yield;
 }
 ranges.tile=tile;
 source.boundingSphere=fullBounds.getBoundingSphere(new T.Sphere());
 source.instanceMatrix.array=sorted;
 return ranges;
}

// Keep one draw per shared part, repacking only on visibility changes.
export function createSceneryBatches(scene,track=null,nodeMaterials=false){
 let roadFocus=true;
 const batches=new Map(),frustum=new T.Frustum(),viewProjection=new T.Matrix4(),lastProjection=new T.Matrix4(),lastEye=new T.Vector3();
 let frame=0,viewFrame=0,sortX=Infinity,sortZ=Infinity,lastCoordinateSystem,lastReversedDepth;const paddedProjection=new T.Matrix4();
 const eye=new T.Vector3(), treeSettings={mode:'adaptive',distance:250,lod:65};
 const stats={near:0,far:0,crowns:0,trunks:0,triangles:0,rockShadowTriangles:0,rockTriangles:0,grassInstances:0,grassCandidates:0,grassTriangles:0,terrainCulledCandidates:0,grassUploadBytes:0,rockNearInstances:0,rockFarInstances:0,grassNearInstances:0,grassFarInstances:0};
 function setTrees(options={}){
  const next={...treeSettings,...options};
  if(!['adaptive','original','noTrees','unlitTrees','noCrowns','noTrunks'].includes(next.mode)||!Number.isFinite(next.distance)||next.distance<0||!Number.isFinite(next.lod)||next.lod<0)throw Error('Invalid tree settings');
  Object.assign(treeSettings,next);
 }

 let forestShadows=false,grassShadows=false,rockShadowRange=24;
 function shadowFlags(part,mesh){
  if(part.forestRock||part.forestPlant||part.forestPebble){
   mesh.receiveShadow=forestShadows;
   mesh.castShadow=forestShadows&&(part.forestRock?!part.shadowPart:grassShadows);
  }
 }
 function setForestShadows(enabled,grass,range=24){
  forestShadows=enabled;grassShadows=grass;rockShadowRange=range;
  if(!enabled)for(const b of batches.values()){if(b.shadow)b.shadow.visible=false;if(b.shadowNear)b.shadowNear.visible=false;}
  for(const [part,batch] of batches)if(batch.mesh)shadowFlags(part,batch.mesh);
 }
 function register(part,source,ranges){
  let batch=batches.get(part);
  if(!batch){
   batch={sources:new Map(),mesh:null,dirty:true};
   batches.set(part,batch);
  }
  batch.sources.set(source,ranges);
  source.addEventListener('dispose',()=>{
   batch.sources.delete(source);
   if(ranges.some(r=>r.visible))batch.dirty=true;
   for(const r of ranges)r.visible=false;
  });
 }
 function* addIncremental(part,source,cells){
  const ranges=cells?yield* partition(source,cells,part,track):[{data:source.instanceMatrix.array,visible:false}];
  ranges.sourceCull={frame:-1,visible:false};
  register(part,source,ranges);
  if(part.farPart&&cells){
   for(const range of ranges)range.lod={far:false,frame:-1};
   // Both LODs reference the same matrices, ranks and baked light samples.
   // Only visibility, masks and instance buffers belong to the render batch.
   const far=ranges.map(r=>({...r,mask:r.mask&&new Uint8Array(r.mask.length)}));
   far.tile=ranges.tile;far.sourceCull=ranges.sourceCull;
   register(part.farPart,source,far);
  }
 }
 function add(part,source,cells){for(const _ of addIncremental(part,source,cells)){} }
 // Nearby rocks cast from their detailed mesh even when behind the camera.
 // More distant casters retain the authored, cheaper shadow proxy.
 function updateRockShadow(part,batch){
  if(!part.shadowPart)return;
  if(!forestShadows){if(batch.shadow)batch.shadow.visible=false;if(batch.shadowNear)batch.shadowNear.visible=false;return;}
  const near=[],far=[],range=rockShadowRange+5,r2=range*range,hasDetail=part.shadowPart!==part;
  for(const [source,ranges] of batch.sources){
   if(!source.visible||source.userData.committed===false)continue;
   for(const r of ranges){
    if(r.cell&&r.cell.box.distanceToPoint(eye)>range+5)continue;
    if(hasDetail)r.shadowDetail??=new Uint8Array(r.data.length/16);
    for(let i=0;i<r.data.length;i+=16){
     const x=r.data[i+12]-eye.x,z=r.data[i+14]-eye.z,d2=x*x+z*z;
     if(d2>r2)continue;
     const limit=r.shadowDetail?.[i/16]?12:10,detail=hasDetail&&d2<limit*limit;
     if(hasDetail)r.shadowDetail[i/16]=Number(detail);
     (detail?near:far).push({data:r.data,i});
    }
   }
  }
  syncRockShadow(part.shadowPart,'shadow',far);
  if(hasDetail)syncRockShadow(part,'shadowNear',near);
  function syncRockShadow(model,key,views){
   let m=batch[key];const listKey=key+'List',previous=batch[listKey];
   if(!views.length){if(m)m.visible=false;return;}
   const same=previous?.length===views.length&&views.every((v,i)=>v.i===previous[i].i&&v.data===previous[i].data);
   if(!m||m.instanceMatrix.count<views.length){
    if(m)retireRenderObject(m);
    m=batch[key]=new T.InstancedMesh(model.g,model.m,T.MathUtils.ceilPowerOfTwo(Math.max(8,views.length)));
    if(m.material.isNodeMaterial)m.instanceMatrix=new StorageInstancedBufferAttribute(m.instanceMatrix.array,16);
    m.layers.set(4);m.castShadow=true;m.receiveShadow=false;m.frustumCulled=false;m.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);m.userData.forestRockShadow=true;m.userData.shadowDetail=key==='shadowNear';scene.add(m);
    batch[listKey]=null;
   }
   if(!same||!batch[listKey]){
    views.forEach((v,j)=>m.instanceMatrix.array.set(v.data.subarray(v.i,v.i+16),j*16));
    m.instanceMatrix.clearUpdateRanges();m.instanceMatrix.addUpdateRange(0,views.length*16);m.instanceMatrix.needsUpdate=true;batch[listKey]=views;
   }
   m.count=views.length;m.visible=true;stats.rockShadowTriangles+=views.length*(model.g.index?.count??model.g.attributes.position.count)/3;
  }
 }
 // Compact grass buffers are persistent. Inserting a visible cell or thinning
 // one cell changes only its slots; removals exchange with the final slot.
 // Keep stable slots as the camera crosses tile boundaries.
 function updateGrass(batch,mesh,visibleRanges,rebuild){
  const ranges=batch.grassRanges??=new Set(),owners=batch.grassOwners??=[],ranks=batch.grassRanks??=[];
  const matrix=mesh.instanceMatrix,geo=mesh.geometry.attributes;
  const buffers=[matrix,geo.forestRoadDistance,geo.forestGrassRank,geo.valeCoverLight].filter(Boolean);
  const dirty=batch.grassDirty??=new Map();
  function write(range,index,slot){
   matrix.array.set(range.data.subarray(index*16,index*16+16),slot*16);
   if(range.road)geo.forestRoadDistance.array[slot]=range.road[index];
   if(range.rank)geo.forestGrassRank.array[slot]=range.rank[index];
   if(range.light)geo.valeCoverLight.array.set(range.light.subarray(index*3,index*3+3),slot*3);
   owners[slot]=range;ranks[slot]=index;range.slots[index]=slot;markDirty(dirty,slot);
  }
  if(rebuild){
   for(const range of ranges)range.slots=[];
   ranges.clear();owners.length=ranks.length=0;
  }
  for(const range of ranges){
   const desired=range.visible?range.selected:0;
   while(range.slots.length>desired){
    const slot=range.slots.pop(),tail=owners.length-1;
    if(slot!==tail)write(owners[tail],ranks[tail],slot);
    owners.pop();ranks.pop();
   }
   if(!range.slots.length)ranges.delete(range);
  }
  for(const range of visibleRanges){
   range.slots??=[];ranges.add(range);
   for(let i=range.slots.length;i<range.selected;i++)write(range,i,owners.length);
  }
  stats.grassUploadBytes+=uploadRanges(dirty,buffers,12);
  mesh.count=owners.length;
 }
 function update(camera,collisionAnchors=[],visibility){
  eye.setFromMatrixPosition(camera.matrixWorld);
  for(const key of Object.keys(stats))stats[key]=0;
  paddedProjection.copy(camera.projectionMatrix);paddedProjection.elements[0]*=.98;paddedProjection.elements[5]*=.98;
  viewProjection.multiplyMatrices(paddedProjection,camera.matrixWorldInverse);
  if(!viewFrame||!lastProjection.equals(viewProjection)||!lastEye.equals(eye)||lastCoordinateSystem!==camera.coordinateSystem||lastReversedDepth!==camera.reversedDepth){
   frustum.setFromProjectionMatrix(viewProjection,camera.coordinateSystem,camera.reversedDepth);
   lastProjection.copy(viewProjection);lastEye.copy(eye);lastCoordinateSystem=camera.coordinateSystem;lastReversedDepth=camera.reversedDepth;viewFrame++;
  }
  frame++;
  const x=Math.floor(eye.x/18)*18+9,z=Math.floor(eye.z/18)*18+9,sortChanged=x!==sortX||z!==sortZ;
  sortX=x;sortZ=z;
  const focus=roadFocus&&track?1-T.MathUtils.smoothstep(track.roadInfo(eye.x,eye.z).distance,8,22):0;
  for(const [part,batch] of batches){
   if(forestShadows&&part.shadowPart&&!part.lowDetail)updateRockShadow(part,batch);
   let count=0;
   if(track?.fixed&&!part.forestPlant&&sortChanged)batch.dirty=true;
   const tree=part.tree,rangeLimit=typeof part.maxDistance==='function'?part.maxDistance():part.maxDistance;
   // Do one normal removal pass when disabled, then skip the empty batch.
   if(part.forestPlant&&rangeLimit===0&&!batch.mesh?.count)continue;
   const maxRange=rangeLimit*(part.forestPlant?1.06:1);
   for(const [source,ranges] of batch.sources){
    let inView=source.visible&&source.userData.committed!==false;
    const tile=ranges.tile;
    if(inView&&tile&&rangeLimit!==undefined){
     if(tile.frame!==viewFrame){tile.frame=viewFrame;tile.distance=tile.box.distanceToPoint(eye);}
     if(tile.distance>=maxRange)inView=false;
    }
    if(inView){
     const cull=ranges.sourceCull;
     if(cull.frame!==viewFrame){cull.frame=viewFrame;cull.visible=frustum.intersectsSphere(source.boundingSphere);}
     inView=cull.visible;
    }
    if(!inView&&!ranges.inBatch)continue;
    ranges.inBatch=inView;
    for(const range of ranges){
     const cell=range.cell;
     if(inView&&cell&&cell.frame!==viewFrame){
      cell.frame=viewFrame;
      cell.rejectPlane=boxRejectPlane(frustum,cell.box,cell.rejectPlane);
      const inFrustum=cell.rejectPlane===0;
      cell.visible=inFrustum;
      if(inFrustum)cell.distance=cell.box.distanceToPoint(eye);
     }
     let visible=inView&&(!cell||cell.visible);
     if(visible&&cell&&part.maxDistance!==undefined){
      let limit=rangeLimit;
      if(part.forestPlant)limit*=1-cell.roadFade*focus;
      // A hysteresis band avoids repeated cell repacking on the threshold.
      visible=cell.distance<limit*(part.forestPlant&&range.visible?1.06:1);
     }
     // Run terrain seam tests only for in-range cells. A shared cell may
     // pass a later species' limit even when the first species was too far.
     if(visible&&cell&&visibility){
      if(cell.terrainFrame!==frame){cell.terrainFrame=frame;cell.terrainHidden=undefined;}
      cell.terrainHidden??=visibility.hidden(cell.box);
      if(cell.terrainHidden){
       if(!part.lowDetail)stats.terrainCulledCandidates+=range.data.length/16;
       visible=false;
      }
     }
     if(visible&&range.lod){
      const lod=range.lod;
      if(lod.frame!==frame){lod.frame=frame;lod.far=cell.distance>(lod.far?part.lodRange[0]:part.lodRange[1]);}
      visible=lod.far===!!part.lowDetail;
     }
     if(visible&&tree){
      const mode=treeSettings.mode;
      const d=cell.distance;
      const hidden=mode==='noTrees'||treeSettings.distance===0||d>=treeSettings.distance||(mode==='noCrowns'&&tree.crown)||(mode==='noTrunks'&&!tree.crown);
      // Only the explicit collision-trunk mode overrides the draw distance.
      const safetyTrunk=mode==='noTrees'&&!tree.crown&&collisionAnchors.some(p=>cell.box.distanceToPoint(p)<80);
      const far=!tree.fixed&&(safetyTrunk||mode==='unlitTrees'||(mode==='adaptive'&&d>treeSettings.lod));
      visible=(!hidden||safetyTrunk)&&tree.far===far;
     }
     if(visible!==range.visible){range.visible=visible;batch.dirty=true;if(!visible)range.uploadedOffset=-1;}
     // Preserve distance hysteresis on the original cell even when
     // every instance in the cell is behind the terrain.
     if(visible&&range.boxes){
      if(range.frustumFrame!==viewFrame){range.frustumFrame=viewFrame;range.planeMask=boxPlaneMask(frustum,range.instanceBox,ALL_PLANES,range.planeMask);}
      const planeMask=range.planeMask;
      let selected=0;
      for(let j=0;j<range.boxes.length;j++){
       const box=range.boxes[j],inFrustum=planeMask>=0&&boxInPlanes(frustum,box,planeMask);
       const hidden=inFrustum&&!!visibility?.hidden(box),draw=inFrustum&&!hidden?1:0;
       if(hidden)stats.terrainCulledCandidates++;
       if(range.mask[j]!==draw){range.mask[j]=draw;range.maskDirty=true;batch.dirty=true;}
       selected+=draw;
      }
      range.selected=selected;count+=selected;
     }else if(visible){
      const available=range.data.length/16;
      let selected=available;
      if(part.thinDistance&&cell){
       // Keep extra candidates until their individual shader fade is zero.
       // Quantized upper bound avoids repacking an entire cell for every metre.
       if(cell.densityFrame!==viewFrame){
        const d=cell.distance,s=T.MathUtils.smoothstep;
        const density=1-.45*s(d,28,66)-.29*s(d,55,105)-.14*s(d,92,155)-.06*s(d,145,215);
        cell.density=Math.min(1,Math.ceil((density+.055)*20)/20);cell.densityFrame=viewFrame;
       }
       selected=Math.min(available,Math.ceil(available*cell.density));
       if(range.selected!==selected){range.selected=selected;batch.dirty=true;}
      }
      count+=selected;
      if(part.forestPlant){stats.grassInstances+=selected;stats[part.lowDetail?'grassFarInstances':'grassNearInstances']+=selected;stats.grassCandidates+=available;stats.grassTriangles+=selected*(part.g.index?.count??part.g.attributes.position.count)/3;}
     }
    }
   }
   if(part.forestRock){if(part.lowDetail)stats.rockFarInstances+=count;else stats.rockNearInstances+=count;}
   if(part.forestRock||part.forestPebble)stats.rockTriangles+=count*(part.g.index?.count??part.g.attributes.position.count)/3;
   if(tree&&count){
    stats[tree.far?'far':'near']+=count;
    stats[tree.crown?'crowns':'trunks']+=count;
    stats.triangles+=count*(part.g.index?.count??part.g.attributes.position.count)/3;
   }
   if(!batch.dirty)continue;
   batch.dirty=false;
   const visibleRanges=batch.visibleRanges??=[];visibleRanges.length=0;
   let mesh=batch.mesh;
   if(!count){if(mesh){mesh.visible=false;mesh.count=0;}
    if(batch.grassRanges){for(const range of batch.grassRanges)range.slots=[];batch.grassRanges.clear();batch.grassOwners.length=batch.grassRanks.length=0;}
    continue;
   }
   let recreated=false;
   if(!mesh||count>mesh.instanceMatrix.count){
    if(mesh){retireRenderObject(mesh);retireBorrowedGeometry(mesh.geometry,part.g);}
    const capacity=T.MathUtils.ceilPowerOfTwo(Math.max(64,count));
    let geo=part.g;
    if(part.forestPlant&&track||part.bakedCover){geo=new T.BufferGeometry();geo.setIndex(part.g.index);
     for(const [name,attr] of Object.entries(part.g.attributes))geo.setAttribute(name,attr);
     geo.boundingBox=part.g.boundingBox;geo.boundingSphere=part.g.boundingSphere;
     if(part.forestPlant){geo.setAttribute('forestRoadDistance',new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));geo.setAttribute('forestGrassRank',new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));}
     if(part.bakedCover)geo.setAttribute('valeCoverLight',new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));
    }
    mesh=batch.mesh=new T.InstancedMesh(geo,part.m,capacity);recreated=true;
    if(part.forestPlant&&mesh.material.isNodeMaterial)mesh.instanceMatrix=new StorageInstancedBufferAttribute(mesh.instanceMatrix.array,16);
    mesh.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
    mesh.frustumCulled=mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
    if(tree){mesh.userData.treeBatch=true;mesh.castShadow=false;mesh.receiveShadow=false;}
    if(track?.fixed)mesh.renderOrder=part.forestPlant?4:1;
    shadowFlags(part,mesh);scene.add(mesh);
   }
   mesh.visible=true;
   mesh.count=count;
   const attr=mesh.instanceMatrix;
   let offset=0,first=Infinity,end=0;
   for(const ranges of batch.sources.values())for(const range of ranges)if(range.visible)visibleRanges.push(range);
   if(track?.fixed&&(!part.forestPlant||recreated))visibleRanges.sort((a,b)=>(a.cell?.distance??0)-(b.cell?.distance??0));
   if(track?.fixed&&part.forestPlant){updateGrass(batch,mesh,visibleRanges,recreated);continue;}
   for(const range of visibleRanges){
    const selected=range.mask||part.thinDistance?range.selected:range.data.length/16;
    const stop=offset+selected*16;
    // The ordering and selected instances are unchanged. Keep their existing
    // GPU slots even if another cell made this batch dirty.
    if(!recreated&&range.uploadedOffset===offset&&range.uploadedCount===selected&&!range.maskDirty){offset=stop;continue;}
    range.uploadedOffset=offset;range.uploadedCount=selected;range.maskDirty=false;
    if(selected){first=Math.min(first,offset);end=stop;}
    if(range.mask){
     for(let j=0;j<range.mask.length;j++)if(range.mask[j]){
      for(let k=0;k<16;k++)attr.array[offset+k]=range.data[j*16+k];
      if(range.road)mesh.geometry.attributes.forestRoadDistance.array[offset/16]=range.road[j];
      if(range.rank)mesh.geometry.attributes.forestGrassRank.array[offset/16]=range.rank[j];
      if(range.light)mesh.geometry.attributes.valeCoverLight.array.set(range.light.subarray(j*3,j*3+3),offset/16*3);
      offset+=16;
     }
     continue;
    }
    attr.array.set(range.data.subarray(0,selected*16),offset);
    if(range.road)mesh.geometry.attributes.forestRoadDistance.array.set(range.road.subarray(0,selected),offset/16);
    if(range.rank)mesh.geometry.attributes.forestGrassRank.array.set(range.rank.subarray(0,selected),offset/16);
    if(range.light)mesh.geometry.attributes.valeCoverLight.array.set(range.light.subarray(0,selected*3),offset/16*3);
    offset+=selected*16;
   }
   updateSpan(attr,first,end);
   const road=mesh.geometry.attributes.forestRoadDistance;if(part.forestPlant&&track&&road)updateSpan(road,first/16,end/16);
   const rank=mesh.geometry.attributes.forestGrassRank;if(rank)updateSpan(rank,first/16,end/16);
   const light=mesh.geometry.attributes.valeCoverLight;if(light)updateSpan(light,first/16*3,end/16*3);
  }
  return frustum;
 }
 return {add,addIncremental,update,setTrees,setForestShadows,setRoadFocus(on){roadFocus=on;},get treeSettings(){return {...treeSettings};},get treeStats(){return {...stats};}};
}
