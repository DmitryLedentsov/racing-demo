import * as T from 'three';
import {instanceBounds} from './vale-visibility.js';
import {TILE} from './rural-data.js';

// Group the grass matrices once at streaming time. All species in a cell
// share a conservative world-space box and one visibility test per frame.
function partition(source,cells,part,track){
 const size=part.forestPlant||part.forestPebble?TILE/8:TILE/4,groups=new Map(),matrix=new T.Matrix4(),sphere=new T.Sphere(),bounds=new T.Box3();
 const data=source.instanceMatrix.array;
 for(let i=0;i<source.count;i++){
  source.getMatrixAt(i,matrix);
  const x=Math.floor(data[i*16+12]/size),z=Math.floor(data[i*16+14]/size),key=size+':'+x+','+z;
  let cell=cells.get(key);
  if(!cell){cell={box:new T.Box3(),frame:-1,roadDistance:Infinity};cells.set(key,cell);}
  if(track&&(part.forestPlant||part.forestPebble))cell.roadDistance=Math.min(cell.roadDistance,track.roadInfo(data[i*16+12],data[i*16+14]).distance);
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
  const road=part.forestPlant&&track?Float32Array.from(ids,id=>track.roadInfo(data[id*16+12],data[id*16+14]).distance):null;
  const boxes=track?.bake&&(part.forestRock||part.forestPebble)?ids.map(id=>instanceBounds(source.geometry,matrix.fromArray(data,id*16))):null;
  ranges.push({cell,data:sorted.subarray(start,offset),road,visible:false,boxes,mask:boxes&&new Uint8Array(ids.length)});
 }
 source.instanceMatrix.array=sorted;
 return ranges;
}

// Keep one draw per shared part, repacking only on visibility changes.
export function createSceneryBatches(scene,track=null){
 let roadFocus=true;
 const batches=new Map(),frustum=new T.Frustum(),viewProjection=new T.Matrix4();
 let frame=0;
 const eye=new T.Vector3(), treeSettings={mode:'adaptive',distance:250,lod:65};
 const stats={near:0,far:0,crowns:0,trunks:0,triangles:0,rockShadowTriangles:0};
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
  if(!enabled)for(const b of batches.values())if(b.shadow)b.shadow.visible=false;
  for(const [part,batch] of batches)if(batch.mesh)shadowFlags(part,batch.mesh);
 }
 function add(part,source,cells){
  let batch=batches.get(part);
  if(!batch){
   batch={sources:new Map(),mesh:null,dirty:true};
   batches.set(part,batch);
  }
  const ranges=cells?partition(source,cells,part,track):[{data:source.instanceMatrix.array,visible:false}];
  batch.sources.set(source,ranges);
  source.addEventListener('dispose',()=>{
   batch.sources.delete(source);
   if(ranges.some(r=>r.visible))batch.dirty=true;
  });
 }
 // The old rock beauty batch was reused wholesale as a shadow caster:
 // a 145m visible range paid for full geometry again. Use the existing
 // authored mobile model and only nearby instances, including off-camera ones.
 function updateRockShadow(part,batch){
  if(!part.shadowPart)return;
  if(!forestShadows){if(batch.shadow)batch.shadow.visible=false;return;}
  const views=[],range=rockShadowRange+5,r2=range*range;
  for(const [source,ranges] of batch.sources){
   if(!source.visible)continue;
   for(const r of ranges){
    if(r.cell&&r.cell.box.distanceToPoint(eye)>range+5)continue;
    for(let i=0;i<r.data.length;i+=16){
     const x=r.data[i+12]-eye.x,z=r.data[i+14]-eye.z;
     if(x*x+z*z<=r2)views.push({data:r.data,i});
    }
   }
  }
  let m=batch.shadow;
  if(!views.length){if(m)m.visible=false;return;}
  const same=batch.shadowList?.length===views.length&&views.every((v,i)=>v.i===batch.shadowList[i].i&&v.data===batch.shadowList[i].data);
  if(!m||m.instanceMatrix.count<views.length){
   if(m){scene.remove(m);m.dispose();}
   m=batch.shadow=new T.InstancedMesh(part.shadowPart.g,part.shadowPart.m,T.MathUtils.ceilPowerOfTwo(Math.max(8,views.length)));
   m.layers.set(4);m.castShadow=true;m.receiveShadow=false;m.frustumCulled=false;m.instanceMatrix.setUsage(T.DynamicDrawUsage);m.userData.forestRockShadow=true;scene.add(m);
   batch.shadowList=null;
  }
  if(!same||!batch.shadowList){
   views.forEach((v,j)=>m.instanceMatrix.array.set(v.data.subarray(v.i,v.i+16),j*16));
   m.instanceMatrix.clearUpdateRanges();m.instanceMatrix.addUpdateRange(0,views.length*16);m.instanceMatrix.needsUpdate=true;batch.shadowList=views;
  }
  m.count=views.length;m.visible=true;stats.rockShadowTriangles+=views.length*(part.shadowPart.g.index?.count??part.shadowPart.g.attributes.position.count)/3;
 }
 function update(camera,collisionAnchors=[],visibility){
  eye.setFromMatrixPosition(camera.matrixWorld);
  for(const key of Object.keys(stats))stats[key]=0;
  viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection,camera.coordinateSystem,camera.reversedDepth);
  frame++;
  const focused=roadFocus&&track&&track.roadInfo(eye.x,eye.z).distance<12;
  for(const [part,batch] of batches){
   updateRockShadow(part,batch);
   let count=0;
   const tree=part.tree,rangeLimit=typeof part.maxDistance==='function'?part.maxDistance():part.maxDistance;
   for(const [source,ranges] of batch.sources){
    const inView=source.visible&&frustum.intersectsSphere(source.boundingSphere);
    if(!inView&&!source.inBatch)continue;
    source.inBatch=inView;
    for(const range of ranges){
     const cell=range.cell;
     if(inView&&cell&&cell.frame!==frame){
      cell.frame=frame;
      cell.visible=frustum.intersectsBox(cell.box);
      if(cell.visible)cell.distance=cell.box.distanceToPoint(eye);
     }
     let visible=inView&&(!cell||cell.visible);
     if(visible&&cell&&part.maxDistance!==undefined){
      let limit=rangeLimit;
      if(focused&&part.forestPlant)limit*=1-.65*T.MathUtils.smoothstep(cell.roadDistance,8,32);
      // A hysteresis band avoids repeated cell repacking on the threshold.
      visible=cell.distance<limit*(part.forestPlant&&range.visible?1.06:1);
     }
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
     // Preserve distance hysteresis on the original cell even when
     // every instance in the cell is behind the terrain.
     if(visible&&range.boxes){
      for(let j=0;j<range.boxes.length;j++){
       const box=range.boxes[j],draw=frustum.intersectsBox(box)&&(!part.forestRock||!visibility?.hidden(box))?1:0;
       if(range.mask[j]!==draw){range.mask[j]=draw;batch.dirty=true;}
       count+=draw;
      }
     }else if(visible)count+=range.data.length/16;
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
    if(mesh){scene.remove(mesh);mesh.dispose();if(part.forestPlant&&track)mesh.geometry.dispose();}
    const capacity=T.MathUtils.ceilPowerOfTwo(Math.max(64,count));
    let geo=part.g;
    if(part.forestPlant&&track){geo=new T.BufferGeometry();geo.setIndex(part.g.index);
     for(const [name,attr] of Object.entries(part.g.attributes))geo.setAttribute(name,attr);
     geo.boundingBox=part.g.boundingBox;geo.boundingSphere=part.g.boundingSphere;
     geo.setAttribute('forestRoadDistance',new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage));
    }
    mesh=batch.mesh=new T.InstancedMesh(geo,part.m,capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled=mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
    if(tree){mesh.userData.treeBatch=true;mesh.castShadow=false;mesh.receiveShadow=false;}
    if(track?.bake)mesh.renderOrder=part.forestPlant?4:1;
    shadowFlags(part,mesh);scene.add(mesh);
   }
   mesh.visible=true;
   mesh.count=count;
   const attr=mesh.instanceMatrix;
   let offset=0;
   for(const ranges of batch.sources.values())for(const range of ranges){
    if(!range.visible)continue;
    if(range.mask){
     for(let j=0;j<range.mask.length;j++)if(range.mask[j]){
      for(let k=0;k<16;k++)attr.array[offset+k]=range.data[j*16+k];
      if(range.road)mesh.geometry.attributes.forestRoadDistance.array[offset/16]=range.road[j];
      offset+=16;
     }
     continue;
    }
    attr.array.set(range.data,offset);
    if(range.road)mesh.geometry.attributes.forestRoadDistance.array.set(range.road,offset/16);
    offset+=range.data.length;
   }
   attr.clearUpdateRanges();
   attr.addUpdateRange(0,offset);
   attr.needsUpdate=true;
   const road=mesh.geometry.attributes.forestRoadDistance;if(part.forestPlant&&track&&road){road.clearUpdateRanges();road.addUpdateRange(0,count);road.needsUpdate=true;}
  }
  return frustum;
 }
 return {add,update,setTrees,setForestShadows,setRoadFocus(on){roadFocus=on;},get treeSettings(){return {...treeSettings};},get treeStats(){return {...stats};}};
}
