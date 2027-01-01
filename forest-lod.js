import * as T from 'three';
import {StorageInstancedBufferAttribute} from 'three/webgpu';
import {SHADOW_LEVELS} from './forest-quality.js';
import {instanceBounds} from './vale-visibility.js?v=gpu2';
import {rankForestView,createForestRankScratch,roadShadowPriority,roadPriority} from './forest-visibility.js?v=gpu2';
import {retireRenderObject,retireBorrowedGeometry} from './render-retirement.js';
import {ALL_PLANES,boxPlaneMask,sphereInPlanes} from './frustum-mask.js?v=gpu2';
import {updateSpan} from './upload-ranges.js?v=gpu2';

// Bands are in metres, not bounding-box distance of an unrelated tile. The
// previous level belongs to the individual tree; only short beauty transfers draw two LODs.
export function forestLODBands(lod,mobile=false){
 const base=Math.max(8,lod);
 return mobile?[base*.38,base*.85,base*1.7]:[base*.55,base,base*1.95];
}
export function chooseForestLOD(distance,lod,previous=-1,mobile=false){
 return selectBand(distance,previous,forestLODBands(lod,mobile));
}
function selectBand(distance,previous,bands){
 if(previous<0||previous>3){let level=0;while(level<bands.length&&distance>=bands[level])level++;return level;}
 let next=previous;
 while(next<3&&distance>bands[next]+Math.max(1.5,bands[next]*.075))next++;
 while(next>0&&distance<bands[next-1]-Math.max(1.5,bands[next-1]*.075))next--;
 return next;
}

// Membership is stable and all matrices belong to immutable streamed trees.
// A change at the tail or one slot should not upload an entire LOD batch.
function matrixChanges(list,ids){
 let first=0;
 while(first<list.length&&list[first].id===ids[first])first++;
 let end=list.length;
 while(end>first&&list[end-1].id===ids[end-1])end--;
 return {first,end};
}
function writeMatrices(mesh,list,first,end){
 if(first===end)return;
 const attr=mesh.instanceMatrix;
 for(let j=first;j<end;j++)attr.array.set(list[j].matrix,j*16);
 updateSpan(attr,first*16,end*16);
}
export function createForestTreeBatches(scene,trees,mobile=false,track=null,nodeMaterials=false){
 const crossOnly=track?.crossBillboards?.trees===true;
 let settings={mode:'adaptive',distance:250,lod:45},seq=0,shadowQuality='off',softLOD=false,roadFocus=true,shadowLodDistance=null,shadowTextureSize=0,viewClock=0,viewTick=0,activeTransitions=0;
 const proxyBuckets=new Map(),shadowEye=new T.Vector3(),lastCameraEye=new T.Vector3(),cameraEye=new T.Vector3(),shadowGroups=new Map();let shadowDirty=true;
 const sources=new Set(),buckets=new Map();let viewDirty=true;
 // Preserve the original LOD allocation after simplifying a model. Otherwise
 // the freed budget would immediately be spent on higher tiers farther away.
 const partCosts=trees.map(levels=>levels.map(parts=>parts.reduce((sum,p)=>{const count=p.sourceTriangles??(p.g.index?.count??p.g.attributes.position.count)/3;sum.all+=count;sum[p.crown?'crown':'bark']+=count;return sum;},{all:0,bark:0,crown:0})));
 const actualCosts=trees.map(levels=>levels.map(parts=>parts.reduce((sum,p)=>sum+(p.g.index?.count??p.g.attributes.position.count)/3,0)));
 const costs=partCosts.map(levels=>levels.map(p=>p.all));
 const beautyBudget=mobile?240000:850000;let shadowStats={triangles:0,trees:0,near:0,budget:0};
 // The local bounds are shared by every instance and include wind
 // extrema. Construct per-instance boxes once, as each tile enters.
 const boxes=track?.fixed?trees.map(levels=>levels.map(parts=>{
  const box=new T.Box3(),identity=new T.Matrix4();
  for(const p of parts)box.union(instanceBounds(p.g,identity,p.crown ? .045 : 0));
  return box;
 })):null;
 const shapes=trees.map(levels=>{
  const box=new T.Box3();
  for(const parts of levels)for(const {g} of parts){g.computeBoundingBox();box.union(g.boundingBox);}
  const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
  box.expandByScalar(.055);
  return {sphere:box.getBoundingSphere(new T.Sphere()),crownCenter:new T.Vector3(center.x,box.min.y+size.y*.68,center.z),crownWidth:Math.max(size.x,size.z)*.46,crownHeight:size.y*.35};
 });
 let stats={};
 const rankEye=new T.Vector3(),rankDirection=new T.Vector3(),currentDirection=new T.Vector3(),rankScratch=createForestRankScratch();let rankReady=false;
 const temp=new T.Matrix4(),sphere=new T.Sphere(),eye=new T.Vector3(),lastEye=new T.Vector3();let hasEye=false;
 function add(type,matrices,active=true){
  const entries=[],bounds=new T.Box3(),origins=new T.Box3(),cells=new Map(),sphereBox=new T.Box3();
  for(let i=0;i<matrices.length;i+=16){
   temp.fromArray(matrices,i);origins.expandByPoint(sphere.center.setFromMatrixPosition(temp));sphere.copy(shapes[type].sphere).applyMatrix4(temp);
   const item={id:++seq,type,matrix:matrices.subarray(i,i+16),sphere:sphere.clone(),crown:shapes[type].crownCenter.clone().applyMatrix4(temp),crownWidth:shapes[type].crownWidth*Math.max(Math.hypot(matrices[i],matrices[i+2]),Math.hypot(matrices[i+8],matrices[i+10])),crownHeight:shapes[type].crownHeight*matrices[i+5],level:-1,roadDistance:track?track.roadInfo(matrices[i+12],matrices[i+14]).distance:0,shadowRoad:track?Math.min(track.roadInfo(matrices[i+12]-matrices[i+5]*.50,matrices[i+14]+matrices[i+5]*.26).distance,track.roadInfo(matrices[i+12]-matrices[i+5]*.96,matrices[i+14]+matrices[i+5]*.50).distance):0};
   item.jitter=.90+.20*(.5+.5*Math.sin(matrices[i+12]*19.17+matrices[i+14]*9.13));
   item.roadWeight=roadPriority(item.roadDistance);
   item.bounds=boxes?.[type].map(box=>box.clone().applyMatrix4(temp));
   item.candidate={e:item,level:0,filter:'all',unlit:false,d:0,coverage:0,priority:0,actual:0};
   // Keep the original iteration order for the LOD budget and draw order.
   // Spatial cells share the plane tests even when tree placements are shuffled.
   const key=Math.floor(matrices[i+12]/24)+','+Math.floor(matrices[i+14]/24);
   let cell=cells.get(key);
   if(!cell)cells.set(key,cell={bounds:new T.Box3(),mask:0,stamp:-1,count:0});
   item.cell=cell;cell.count++;
   sphere.getBoundingBox(sphereBox);cell.bounds.union(sphereBox);bounds.union(sphereBox);entries.push(item);
  }
  const source={entries,bounds,origins,active};sources.add(source);shadowDirty=true;rankReady=false;viewDirty=true;
  const remove=()=>{sources.delete(source);shadowDirty=true;rankReady=false;viewDirty=true;};
  remove.activate=()=>{source.active=true;shadowDirty=true;rankReady=false;viewDirty=true;};return remove;
 }
 function setTrees(options={}){
  const next={...settings,...options};
  if(!['adaptive','original','noTrees','unlitTrees','noCrowns','noTrunks'].includes(next.mode)||!Number.isFinite(next.distance)||next.distance<0||!Number.isFinite(next.lod)||next.lod<0)throw Error('Invalid forest tree settings');
  settings=next;shadowDirty=true;rankReady=false;viewDirty=true;
 }
 function sync(type,level,filter,unlit,list,fading){
  const key=type+'|'+level+'|'+filter+'|'+unlit;
  let bucket=buckets.get(key);
  if(!bucket){
   const parts=trees[type][level].filter(p=>filter==='all'||(filter==='bark'?!p.crown:p.crown));
   bucket={meshes:[],ids:[],seen:false,parts,triangles:parts.reduce((sum,p)=>sum+p.g.index.count/3,0),crowns:parts.filter(p=>p.crown).length};buckets.set(key,bucket);
  }
  bucket.seen=true;
  const {parts}=bucket;
  if(!parts.length)return;
  if(list.length===bucket.ids.length&&list.every((entry,i)=>entry.id===bucket.ids[i])){
   for(const mesh of bucket.meshes)mesh.visible=!!list.length;
  }else{
   const {first,end}=matrixChanges(list,bucket.ids);
   bucket.ids=list.map(e=>e.id);
   for(let i=0;i<parts.length;i++){
    const p=parts[i];let mesh=bucket.meshes[i];
    let recreated=false;
    if(!mesh||list.length>mesh.instanceMatrix.count){
     if(mesh){retireRenderObject(mesh);retireBorrowedGeometry(mesh.geometry,p.g);}
     const capacity=T.MathUtils.ceilPowerOfTwo(Math.max(8,list.length)),geo=new T.BufferGeometry();
     geo.setIndex(p.g.index);for(const [name,attr] of Object.entries(p.g.attributes))geo.setAttribute(name,attr);
     geo.boundingBox=p.g.boundingBox;geo.boundingSphere=p.g.boundingSphere;
     geo.setAttribute('forestLodMix',new T.InstancedBufferAttribute(new Float32Array(capacity*2),2).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));
     mesh=new T.InstancedMesh(geo,unlit?p.unlit:p.m,capacity);
     if(mesh.material.isNodeMaterial)mesh.instanceMatrix=new StorageInstancedBufferAttribute(mesh.instanceMatrix.array,16);
     mesh.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
     mesh.frustumCulled=mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
     // Write solid trunks and terrain before alpha-tested leaf cards.
     if(boxes)mesh.renderOrder=p.crown?5+level:1;
     mesh.userData.treeBatch=true;mesh.userData.forestLOD=level;
     mesh.castShadow=false;mesh.receiveShadow=shadowQuality!=='off'&&!unlit;scene.add(mesh);bucket.meshes[i]=mesh;recreated=true;
    }
    mesh.count=list.length;mesh.visible=!!list.length;
    writeMatrices(mesh,list,recreated?0:first,recreated?list.length:end);
   }
  }
  // Only upload the per-instance mask when transitions change. Matrix buffers
  // are stable, and the same mask is shared by every part of a tree.
  if(fading||bucket.fadeEnd)for(const mesh of bucket.meshes){
   const f=mesh.geometry.attributes.forestLodMix,limit=Math.max(list.length,bucket.fadeEnd??0);let first=limit,end=0;
   for(let j=0;j<limit;j++){const v=list[j],t=v?.fade??0,role=v?.role??0;
    if(Math.abs(f.array[j*2]-t)>.0001||f.array[j*2+1]!==role){f.array[j*2]=t;f.array[j*2+1]=role;first=Math.min(first,j);end=j+1;}
   }
   updateSpan(f,first*2,end*2);
  }
  bucket.fadeEnd=fading?list.length:0;
  stats.triangles+=list.length*bucket.triangles;
  stats.crowns+=list.length*bucket.crowns;stats.trunks+=list.length*(parts.length-bucket.crowns);
 }
 function setRoadFocus(on){if(roadFocus!==on){roadFocus=on;shadowDirty=true;rankReady=false;}}
 function setShadowResolution(size){if(size!==shadowTextureSize){shadowTextureSize=size;shadowDirty=true;}}
 function setShadowLodDistance(v){const next=Number.isFinite(v)?T.MathUtils.clamp(v,5,100):null;if(next!==shadowLodDistance){shadowLodDistance=next;shadowDirty=true;}}
 function advance(dt){viewClock+=Math.min(.1,Math.max(0,dt||0));viewTick++;activeTransitions=0;}
 function setQuality(q,fade){fade=fade&&!crossOnly;if(q!==shadowQuality)shadowDirty=true;if(fade!==softLOD)viewDirty=true;shadowQuality=q;softLOD=fade;
  for(const b of buckets.values())for(const m of b.meshes)m.receiveShadow=q!=='off'&&!m.material.isMeshBasicMaterial;
  if(q==='off'){for(const b of proxyBuckets.values())for(const m of b.meshes)m.visible=false;shadowStats={triangles:0,trees:0,near:0,budget:0};}
 }
 // Only proxy geometry casts; a tree outside the view may still shadow the road.
 // The layer is invisible to every beauty/AA/AO camera.
 function updateShadows(centre,camera=null){
  const cfg=SHADOW_LEVELS[shadowQuality],{range}=cfg;
  const pixelScale=cfg.size&&shadowTextureSize?T.MathUtils.clamp(Math.sqrt(shadowTextureSize/cfg.size),.45,1.4):1;
  const near=shadowLodDistance??cfg.near*pixelScale;
  const budget=Math.round(cfg.budget*Math.min(2.6,Math.max(.45,near/Math.max(1,cfg.near))));
  if(camera)camera.updateMatrixWorld();
  const focused=roadFocus&&!!track&&track.roadInfo(centre.x,centre.z).distance<12;
  if(!range||settings.mode==='noTrees'||crossOnly&&settings.mode==='noCrowns'||settings.distance===0){
   for(const b of proxyBuckets.values())for(const m of b.meshes)m.visible=false;
   shadowStats={triangles:0,trees:0,near:0,budget:0};return;
  }
  if(camera)cameraEye.setFromMatrixPosition(camera.matrixWorld);else cameraEye.copy(centre);
  if(!shadowDirty&&shadowEye.distanceToSquared(centre)<4&&cameraEye.distanceToSquared(lastCameraEye)<4)return;
  lastCameraEye.copy(cameraEye);
  shadowDirty=false;shadowEye.copy(centre);shadowGroups.clear();
  const r=range+31,candidates=[],guard=Math.min(16,Math.max(6,near*.6));
  for(const src of sources){
   if(!src.active||src.bounds.distanceToPoint(centre)>r+22)continue;
   for(const e of src.entries){
    const d=Math.hypot(e.matrix[12]-centre.x,e.matrix[14]-centre.z);
    if(d<=r){
     const cameraDistance=Math.hypot(e.matrix[12]-cameraEye.x,e.matrix[14]-cameraEye.z);
     // A local guard around the camera retains shadow detail in every direction.
     // Beyond it, rank by road relevance independently of the view frustum.
     const protectedCaster=cameraDistance<guard+(e.shadowLevel<=1?2:0);
     const priority=protectedCaster?cameraDistance*.35:focused?roadShadowPriority(e.roadDistance,e.shadowRoad,d,false):d;
     candidates.push({e,d,priority,protectedCaster});
    }
   }
  }
  // The cheap cross-cards preserve broad canopy shadow outside the detail
  // corridor. Allocate LOD2 first, then LOD1 where a shadow reaches the route.
  candidates.sort((a,b)=>a.priority*(a.e.shadowLevel<3?.92:1)-b.priority*(b.e.shadowLevel<3?.92:1)||a.e.id-b.e.id);
  let total=candidates.reduce((n,{e})=>n+costs[e.type][3],0),nearCount=0,highCount=0;
  for(const v of candidates)v.lod=3;
  for(const tier of crossOnly?[]:[2,1]){
   const limit=budget*(tier===2?.76:1);
   for(const v of candidates){
    const {e,d,priority,protectedCaster}=v;if(v.lod!==tier+1)continue;
    const threshold=near*(tier===1?.43:1)*(e.shadowLevel<=tier?1.13:.92);
    if(!protectedCaster&&(d>threshold*1.35||priority>threshold))continue;
    const delta=costs[e.type][tier]-costs[e.type][v.lod];
    if(total+delta<=limit){total+=delta;v.lod=tier;}
   }
  }
  for(const {e,lod} of candidates){
   if(lod<3)nearCount++;if(lod===1)highCount++;
   e.shadowLevel=lod;
   const key=e.type+'-'+lod;
   let list=shadowGroups.get(key);if(!list)shadowGroups.set(key,list=[]);list.push(e);
  }
  for(const [key,list] of shadowGroups){
   list.sort((a,b)=>a.id-b.id);
   const [type,lod]=key.split('-').map(Number),parts=trees[type][lod];
   let b=proxyBuckets.get(key);
   if(!b){b={ids:[],meshes:[]};proxyBuckets.set(key,b);}
   if(list.length!==b.ids.length||list.some((e,i)=>e.id!==b.ids[i])){
    const {first,end}=matrixChanges(list,b.ids);
    b.ids=list.map(e=>e.id);
    for(const [i,p] of parts.entries()){
     let m=b.meshes[i];
     let recreated=false;
     if(!m||m.instanceMatrix.count<list.length){
      if(m)retireRenderObject(m);
      m=new T.InstancedMesh(p.g,p.m,T.MathUtils.ceilPowerOfTwo(Math.max(8,list.length)));
      if(m.material.isNodeMaterial)m.instanceMatrix=new StorageInstancedBufferAttribute(m.instanceMatrix.array,16);
      m.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
      m.layers.set(4);m.castShadow=true;m.receiveShadow=false;m.frustumCulled=false;m.userData.forestShadowProxy=true;m.userData.forestShadowLOD=lod;
      b.meshes[i]=m;scene.add(m);recreated=true;
     }
     m.count=list.length;writeMatrices(m,list,recreated?0:first,recreated?list.length:end);
    }
   }
   for(const m of b.meshes)m.visible=list.length>0;
  }
  for(const [key,b] of proxyBuckets)if(!shadowGroups.has(key))for(const m of b.meshes)m.visible=false;
  shadowStats={triangles:candidates.reduce((n,{e,lod})=>n+actualCosts[e.type][lod],0),trees:candidates.length,near:nearCount,high:highCount,budget,lodDistance:near};
 }
 const visible=[],candidates=[],groups=new Map(),candidateView=new T.Matrix4(),candidateProjection=new T.Matrix4();let cullStamp=0;
 function update(camera,frustum,anchors=[],visibility=null){
  cullStamp++;
  const bands=forestLODBands(settings.lod,mobile);
  eye.setFromMatrixPosition(camera.matrixWorld);
  const jump=hasEye&&lastEye.distanceToSquared(eye)>144;lastEye.copy(eye);hasEye=true;
  for(const group of groups.values()){group.list.length=0;group.fading=false;}
  stats={near:0,far:0,crowns:0,trunks:0,triangles:0,lod0:0,lod1:0,lod2:0,lod3:0,visibleTrees:0};
  const trunks=settings.mode==='noTrees';
  const limit=trunks?80:(settings.distance+(softLOD?40:0))*(softLOD?1.05:1);
  // An unchanged camera and immutable source set produce the same initial
  // candidates. Still run priority smoothing, budget allocation and fades on
  // every frame. Collision-only trunks depend on moving racer anchors.
  const reuse=!viewDirty&&!trunks&&frustum.planes&&candidateView.equals(camera.matrixWorld)&&candidateProjection.equals(camera.projectionMatrix);
  if(reuse){for(const v of visible)v.level=v.baseLevel;}
  else{
   visible.length=0;candidateView.copy(camera.matrixWorld);candidateProjection.copy(camera.projectionMatrix);viewDirty=false;
   // The explicit noTrees mode still draws collision trunks near racers.
   if(settings.distance>0||trunks)for(const source of sources){
    if(!source.active)continue;
    const sourceMask=frustum.planes?boxPlaneMask(frustum,source.bounds,ALL_PLANES,source.planeMask):frustum.intersectsBox(source.bounds)?ALL_PLANES:-1;
    source.planeMask=sourceMask;
    if(sourceMask<0)continue;
    if(!trunks){
     const {min,max}=source.origins;
     if(min.x>eye.x+limit||min.z>eye.z+limit||max.x<eye.x-limit||max.z<eye.z-limit)continue;
    }
    for(const e of source.entries){
     if(!frustum.planes){if(!frustum.intersectsSphere(e.sphere))continue;}
     else if(sourceMask){
      const cell=e.cell;
      // Tiny cells cost less to test individually against the parent's mask.
      // Larger clusters amortize their own plane classification over trees.
      let mask=sourceMask;
      if(cell.count>=4){
       if(cell.stamp!==cullStamp){cell.stamp=cullStamp;cell.mask=boxPlaneMask(frustum,cell.bounds,sourceMask,cell.mask);}
       mask=cell.mask;
      }
      if(mask<0||mask&&!sphereInPlanes(frustum,e.sphere,mask))continue;
     }
     const x=e.matrix[12],z=e.matrix[14],dx=x-eye.x,dz=z-eye.z,d=Math.sqrt(dx*dx+dz*dz);
     const hidden=trunks||d>limit;
     const safety=!crossOnly&&settings.mode==='noTrees'&&anchors.some(a=>Math.hypot(x-a.x,z-a.z)<80);
     if(hidden&&!safety)continue;
     const mode=settings.mode;
     const jitter=softLOD?e.jitter:1;
     const projectedDistance=d*16/Math.max(8,e.matrix[5])*jitter;
     if(crossOnly&&mode==='noCrowns')continue;
     e.level=crossOnly?3:selectBand(projectedDistance,e.level,bands);
     let level=softLOD&&d>=settings.distance*.9?3:e.level,filter='all';
     if(safety||mode==='noCrowns'){level=Math.min(2,Math.max(1,level));filter='bark';}
     else if(mode==='noTrunks'&&level<3&&d>settings.lod)filter='crown';
     const unlit=safety||mode==='unlitTrees';
     const v=e.candidate;
     v.level=v.baseLevel=level;v.filter=filter;v.unlit=unlit;v.d=projectedDistance;
     visible.push(v);
    }
   }
  }
  const focused=!crossOnly&&roadFocus&&!!track&&track.roadInfo(eye.x,eye.z).distance<12;
  if(focused){
   // The occupancy estimate influences LOD priority, never visibility.
   // Reuse it for small camera changes; distances/frusta still update every frame.
   camera.getWorldDirection(currentDirection);
   const rerank=!rankReady||rankEye.distanceToSquared(eye)>4||rankDirection.dot(currentDirection)<.997;
   if(rerank){
    rankForestView(visible,camera,true,false,rankScratch);rankEye.copy(eye);rankDirection.copy(currentDirection);rankReady=true;
    for(const v of visible){v.e.viewCoverage=v.coverage;v.e.viewFactor=v.priority/Math.max(.001,v.d);}
   }else for(const v of visible){v.coverage=v.e.viewCoverage??0;v.priority=v.d*(v.e.viewFactor??v.e.roadWeight);}
   // Keep the first trees visible along either route detailed even at range.
   for(const v of visible){
    const e=v.e;if(v.coverage<.48)e.roadDetail=true;else if(v.coverage>.72)e.roadDetail=false;
    if(e.roadDistance<12&&e.roadDetail&&v.d<settings.distance*.94)v.level=Math.min(v.level,selectBand(v.d*.76,e.actualLevel??-1,bands));
   }
  }else{rankReady=false;for(const v of visible){v.priority=v.d;v.coverage=0;}}
  for(const v of visible){
   const e=v.e;
   if(!crossOnly&&v.d<(mobile?10:20)&&e.roadDistance<10){v.level=0;v.priority=v.d*.45;}
   if(e.priorityTick!==viewTick){e.priorityTick=viewTick;e.stablePriority=e.stablePriority===undefined||jump||e.lastSeen<viewTick-2?v.priority:T.MathUtils.lerp(e.stablePriority,v.priority,.16);}
   v.priority=e.stablePriority;
  }
  stats.foreground=stats.occluded=activeTransitions=0;
  // A hard, independent beauty budget protects high LOD settings from dense
  // forest and large screen footprints. Prioritise nearest projected trees;
  // never remove trees to reach budget, only use their cheaper authored LODs.
  const partCost=(e,l,filter)=>partCosts[e.type][l][filter];
  const lowest=v=>v.filter==='all'?3:2;
  let total=0;
  for(const v of visible){
   v.actual=lowest(v);total+=partCost(v.e,v.actual,v.filter);
   if(v.coverage<.35&&v.e.roadDistance<12)stats.foreground++;
   if(v.coverage>.70)stats.occluded++;
   if(v.e.transfer&&viewClock-v.e.transfer.start<.24&&v.e.lastSeen>=viewTick-1)activeTransitions++;
  }
  // Allocate intermediate detail before expensive near models. This keeps
  // a proper LOD2 band rather than spending all triangles on LOD0 then
  // abruptly drawing the rest as cards. A small priority bias keeps the
  // previous tier stable when neighbours trade distance order.
  for(const tier of crossOnly?[]:[2,1,0]){
   const limit=beautyBudget*(tier===2?.48:tier===1?.74:1);
   candidates.length=0;
   // Skip sorting if every requested upgrade fits even before any
   // negative cost differences. Selection order cannot affect that tier.
   let upper=total;
   for(const v of visible)if(v.level<=tier&&v.actual===tier+1){
    v.delta=partCost(v.e,tier,v.filter)-partCost(v.e,v.actual,v.filter);
    upper+=Math.max(0,v.delta);
    candidates.push(v);
   }
   if(upper>limit)candidates.sort((a,b)=>a.priority*(a.e.actualLevel<=tier?.76:1)-b.priority*(b.e.actualLevel<=tier?.76:1)||a.e.id-b.e.id);
   for(const v of candidates){
    if(total+v.delta<=limit){total+=v.delta;v.actual=tier;}
   }
  }
  let transitionCount=0,transitionRemaining=Math.max(0,beautyBudget-total);
  stats.culled=0;stats.terrainCulled=0;stats.terrainCulledTriangles=0;
  function groupTree(e,level,filter,unlit,fade=0,role=0){
   // Cull after budget and transition decisions, keeping identical LODs.
   const box=e.bounds?.[level];
   if(box&&!frustum.intersectsBox(box)){stats.culled++;return;}
   // Only the beauty pass is culled. Test the wind-expanded bounds of
   // each submitted LOD, including both sides of an active transition.
   if(box&&visibility?.hidden(box)){
    stats.terrainCulled++;
    for(const p of trees[e.type][level])if(filter==='all'||(filter==='bark'?!p.crown:p.crown))stats.terrainCulledTriangles+=p.g.index.count/3;
    return;
   }
   const key=((e.type*4+level)*3+(filter==='all'?0:filter==='bark'?1:2))*2+Number(unlit);
   let group=groups.get(key);
   if(!group){group={type:e.type,level,filter,unlit,list:[],fading:false};groups.set(key,group);}
   if(role)group.fading=true;
   group.list.push(role?{id:e.id,matrix:e.matrix,fade,role}:e);
  }
  for(const v of visible){
   const {e,filter,unlit}=v,level=v.actual;
   let tr=e.transfer;if(tr&&(tr.to!==level&&tr.from!==level)&&v.d<25){e.transfer=null;tr=null;}if(jump){e.transfer=null;tr=null;}
   if(tr&&viewClock-tr.start>=.24){e.transfer=null;tr=null;}
   // Fade only previously visible trees, and never initiate dozens of
   // expensive double draws at once. Offscreen/new trees simply use target LOD.
   if(!jump&&track&&softLOD&&settings.mode==='adaptive'&&filter==='all'&&!unlit&&e.actualLevel!==undefined&&e.actualLevel!==level&&!tr&&e.lastSeen>=viewTick-1&&v.d<125&&v.coverage<.76&&activeTransitions<(mobile?6:20)&&partCost(e,e.actualLevel,filter)<=transitionRemaining){
    tr=e.transfer={from:e.actualLevel,to:level,start:viewClock};activeTransitions++;
   }
   if(e.lastSeen<viewTick-1){e.transfer=null;tr=null;}
   if(tr){
    const extra=partCost(e,tr.from,filter)+partCost(e,tr.to,filter)-partCost(e,level,filter);
    if(extra>transitionRemaining){e.transfer=null;tr=null;}else transitionRemaining-=Math.max(0,extra);
   }
   if(tr){
    const t=T.MathUtils.clamp((viewClock-tr.start)/.24,0,1);
    groupTree(e,tr.from,filter,unlit,t,1);groupTree(e,tr.to,filter,unlit,t,2);
    transitionCount++;e.actualLevel=tr.to;
   }else{groupTree(e,level,filter,unlit);e.actualLevel=level;}
   e.lastSeen=viewTick;
   stats['lod'+e.actualLevel]++;stats[e.actualLevel<2?'near':'far']++;stats.visibleTrees++;
  }
  stats.transitions=transitionCount;
  stats.budget=beautyBudget;
  // Source iteration already gives increasing IDs and stable instance buffers.
  candidates.length=0;
  for(const bucket of buckets.values())bucket.seen=false;
  for(const group of groups.values())if(group.list.length)sync(group.type,group.level,group.filter,group.unlit,group.list,group.fading);
  // Clear a vanished band immediately, including when a tile is retired.
  for(const bucket of buckets.values())if(!bucket.seen){bucket.ids=[];for(const mesh of bucket.meshes){mesh.count=0;mesh.visible=false;}}
 }
 return {add,update,setTrees,setQuality,setRoadFocus,setShadowLodDistance,setShadowResolution,advance,updateShadows,get treeSettings(){return {...settings};},get treeStats(){return {...stats};},get shadowStats(){return {...shadowStats};}};
}
