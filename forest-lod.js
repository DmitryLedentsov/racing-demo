import * as T from 'three';
import {SHADOW_LEVELS} from './forest-quality.js';
import {instanceBounds} from './vale-visibility.js';
import {rankForestView,roadShadowPriority,roadPriority} from './forest-visibility.js';
import {retireRenderObject} from './render-retirement.js';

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
 if(previous<0||previous>3)return bands.filter(t=>distance>=t).length;
 let next=previous;
 while(next<3&&distance>bands[next]+Math.max(1.5,bands[next]*.075))next++;
 while(next>0&&distance<bands[next-1]-Math.max(1.5,bands[next-1]*.075))next--;
 return next;
}
export function createForestTreeBatches(scene,trees,mobile=false,track=null){
 let settings={mode:'adaptive',distance:250,lod:45},seq=0,shadowQuality='off',softLOD=false,roadFocus=true,shadowLodDistance=null,viewClock=0,viewTick=0,activeTransitions=0;
 const shadowView=new T.Frustum(),vp=new T.Matrix4();
 const proxyBuckets=new Map(),shadowEye=new T.Vector3(),shadowGroups=new Map(),shadowDirection=new T.Vector3(),lastShadowDirection=new T.Vector3();let shadowDirty=true;
 const sources=new Set(),buckets=new Map();
 const costs=trees.map(levels=>levels.map(parts=>parts.reduce((sum,p)=>sum+(p.g.index?.count??p.g.attributes.position.count)/3,0)));
 const beautyBudget=mobile?550000:850000;let shadowStats={triangles:0,trees:0,near:0,budget:0};
 // The local bounds are shared by every instance and include wind
 // extrema. Construct per-instance boxes once, as each tile enters.
 const boxes=track?.bake?trees.map(levels=>levels.map(parts=>{
  const box=new T.Box3(),identity=new T.Matrix4();
  for(const p of parts)box.union(instanceBounds(p.g,identity,p.crown ? .045 : 0));
  return box;
 })):null;
 const shapes=trees.map(levels=>{
  const box=new T.Box3();
  for(const parts of levels)for(const {g} of parts){g.computeBoundingBox();box.union(g.boundingBox);}
  const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
  return {sphere:box.getBoundingSphere(new T.Sphere()),crownCenter:new T.Vector3(center.x,box.min.y+size.y*.68,center.z),crownWidth:Math.max(size.x,size.z)*.46,crownHeight:size.y*.35};
 });
 let stats={};
 const temp=new T.Matrix4(),sphere=new T.Sphere(),eye=new T.Vector3(),lastEye=new T.Vector3();let hasEye=false;
 function add(type,matrices){
  const entries=[],bounds=new T.Box3();
  for(let i=0;i<matrices.length;i+=16){
   temp.fromArray(matrices,i);sphere.copy(shapes[type].sphere).applyMatrix4(temp);
   const item={id:++seq,type,matrix:matrices.subarray(i,i+16),sphere:sphere.clone(),crown:shapes[type].crownCenter.clone().applyMatrix4(temp),crownWidth:shapes[type].crownWidth*Math.max(Math.hypot(matrices[i],matrices[i+2]),Math.hypot(matrices[i+8],matrices[i+10])),crownHeight:shapes[type].crownHeight*matrices[i+5],level:-1,roadDistance:track?track.roadInfo(matrices[i+12],matrices[i+14]).distance:0,shadowRoad:track?Math.min(track.roadInfo(matrices[i+12]-matrices[i+5]*.50,matrices[i+14]+matrices[i+5]*.26).distance,track.roadInfo(matrices[i+12]-matrices[i+5]*.96,matrices[i+14]+matrices[i+5]*.50).distance):0};
   item.jitter=.90+.20*(.5+.5*Math.sin(matrices[i+12]*19.17+matrices[i+14]*9.13));
   item.roadWeight=roadPriority(item.roadDistance);
   item.bounds=boxes?.[type].map(box=>box.clone().applyMatrix4(temp));
   item.candidate={e:item,level:0,filter:'all',unlit:false,d:0,coverage:0,priority:0,actual:0};
   bounds.union(sphere.getBoundingBox(new T.Box3()));entries.push(item);
  }
  const source={entries,bounds};sources.add(source);shadowDirty=true;
  return ()=>{sources.delete(source);shadowDirty=true;};
 }
 function setTrees(options={}){
  const next={...settings,...options};
  if(!['adaptive','original','noTrees','unlitTrees','noCrowns','noTrunks'].includes(next.mode)||!Number.isFinite(next.distance)||next.distance<0||!Number.isFinite(next.lod)||next.lod<0)throw Error('Invalid forest tree settings');
  settings=next;shadowDirty=true;
 }
 function sync(type,level,filter,unlit,list){
  const key=type+'|'+level+'|'+filter+'|'+unlit;
  let bucket=buckets.get(key);
  if(!bucket){bucket={meshes:[],ids:[],seen:false};buckets.set(key,bucket);}
  bucket.seen=true;
  const parts=trees[type][level].filter(p=>filter==='all'||(filter==='bark'?!p.crown:p.crown));
  if(!parts.length)return;
  if(list.length===bucket.ids.length&&list.every((entry,i)=>entry.id===bucket.ids[i])){
   for(const mesh of bucket.meshes)mesh.visible=!!list.length;
  }else{
   bucket.ids=list.map(e=>e.id);
   for(let i=0;i<parts.length;i++){
    const p=parts[i];let mesh=bucket.meshes[i];
    if(!mesh||list.length>mesh.instanceMatrix.count){
     if(mesh){retireRenderObject(mesh);mesh.geometry.dispose();}
     const capacity=T.MathUtils.ceilPowerOfTwo(Math.max(8,list.length)),geo=new T.BufferGeometry();
     geo.setIndex(p.g.index);for(const [name,attr] of Object.entries(p.g.attributes))geo.setAttribute(name,attr);
     geo.boundingBox=p.g.boundingBox;geo.boundingSphere=p.g.boundingSphere;
     geo.setAttribute('forestLodMix',new T.InstancedBufferAttribute(new Float32Array(capacity*2),2).setUsage(T.DynamicDrawUsage));
     mesh=new T.InstancedMesh(geo,unlit?p.unlit:p.m,capacity);
     mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
     mesh.frustumCulled=mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
     // Write solid trunks and terrain before alpha-tested leaf cards.
     if(boxes)mesh.renderOrder=p.crown?5+level:1;
     mesh.userData.treeBatch=true;mesh.userData.forestLOD=level;
     mesh.castShadow=false;mesh.receiveShadow=shadowQuality!=='off'&&!unlit;scene.add(mesh);bucket.meshes[i]=mesh;
    }
    mesh.count=list.length;mesh.visible=!!list.length;
    const attr=mesh.instanceMatrix;
    list.forEach((v,j)=>attr.array.set(v.matrix,j*16));
    attr.clearUpdateRanges();attr.addUpdateRange(0,list.length*16);attr.needsUpdate=true;
   }
  }
  // Only upload the per-instance mask when transitions change. Matrix buffers
  // are stable, and the same mask is shared by every part of a tree.
  for(const mesh of bucket.meshes){
   const f=mesh.geometry.attributes.forestLodMix;let changed=false;
   for(let j=0;j<list.length;j++){const v=list[j],t=v.fade??0,role=v.role??0;
    if(Math.abs(f.array[j*2]-t)>.0001||f.array[j*2+1]!==role){f.array[j*2]=t;f.array[j*2+1]=role;changed=true;}
   }
   if(changed){f.clearUpdateRanges();f.addUpdateRange(0,list.length*2);f.needsUpdate=true;}
  }
  for(const p of parts){
   stats.triangles+=list.length*p.g.index.count/3;
   stats[p.crown?'crowns':'trunks']+=list.length;
  }
 }
 function setRoadFocus(on){if(roadFocus!==on){roadFocus=on;shadowDirty=true;}}
 function setShadowLodDistance(v){const next=Number.isFinite(v)?T.MathUtils.clamp(v,5,100):null;if(next!==shadowLodDistance){shadowLodDistance=next;shadowDirty=true;}}
 function advance(dt){viewClock+=Math.min(.1,Math.max(0,dt||0));viewTick++;activeTransitions=0;}
 function setQuality(q,fade){if(q!==shadowQuality)shadowDirty=true;shadowQuality=q;softLOD=fade;
  for(const b of buckets.values())for(const m of b.meshes)m.receiveShadow=q!=='off'&&!m.material.isMeshBasicMaterial;
  if(q==='off'){for(const b of proxyBuckets.values())for(const m of b.meshes)m.visible=false;shadowStats={triangles:0,trees:0,near:0,budget:0};}
 }
 // Only proxy geometry casts; a tree outside the view may still shadow the road.
 // The layer is invisible to every beauty/AA/AO camera.
 function updateShadows(centre,camera=null){
  const cfg=SHADOW_LEVELS[shadowQuality],{range}=cfg,near=shadowLodDistance??cfg.near;
  const budget=Math.round(cfg.budget*Math.min(2.6,Math.max(.7,near/Math.max(1,cfg.near))));
  if(camera){camera.updateMatrixWorld();vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);shadowView.setFromProjectionMatrix(vp,camera.coordinateSystem,camera.reversedDepth);}
  const focused=roadFocus&&!!track&&track.roadInfo(centre.x,centre.z).distance<12;
  if(!range||settings.mode==='noTrees'||settings.distance===0){
   for(const b of proxyBuckets.values())for(const m of b.meshes)m.visible=false;
   shadowStats={triangles:0,trees:0,near:0,budget:0};return;
  }
  if(camera)camera.getWorldDirection(shadowDirection);
  if(!shadowDirty&&shadowEye.distanceToSquared(centre)<4&&(!camera||shadowDirection.dot(lastShadowDirection)>.992))return;
  lastShadowDirection.copy(shadowDirection);
  shadowDirty=false;shadowEye.copy(centre);shadowGroups.clear();
  const r=range+31,candidates=[];
  for(const src of sources){
   if(src.bounds.distanceToPoint(centre)>r+22)continue;
   for(const e of src.entries){
    const d=Math.hypot(e.matrix[12]-centre.x,e.matrix[14]-centre.z);
    if(d<=r){
     const visible=camera?shadowView.intersectsSphere(e.sphere):true;
     // A caster may be off-camera but cast directly across the track.
     const priority=focused?roadShadowPriority(e.roadDistance,e.shadowRoad,d,visible):d;
     candidates.push({e,d,priority,visible});
    }
   }
  }
  // The cheap cross-cards preserve broad canopy shadow outside the detail
  // corridor. Allocate LOD2 first, then LOD1 where a shadow reaches the route.
  candidates.sort((a,b)=>a.priority*(a.e.shadowLevel<3?.92:1)-b.priority*(b.e.shadowLevel<3?.92:1)||a.e.id-b.e.id);
  let total=candidates.reduce((n,{e})=>n+costs[e.type][3],0),nearCount=0,highCount=0;
  for(const v of candidates)v.lod=3;
  for(const tier of [2,1]){
   const limit=budget*(tier===2?.76:1);
   for(const v of candidates){
    const {e,d,priority}=v;if(v.lod!==tier+1)continue;
    const threshold=near*(tier===1?.43:1)*(e.shadowLevel<=tier?1.13:.92);
    if(d>threshold*1.35||priority>threshold)continue;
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
    b.ids=list.map(e=>e.id);
    for(const [i,p] of parts.entries()){
     let m=b.meshes[i];
     if(!m||m.instanceMatrix.count<list.length){
      if(m)retireRenderObject(m);
      m=new T.InstancedMesh(p.g,p.m,T.MathUtils.ceilPowerOfTwo(Math.max(8,list.length)));
      m.layers.set(4);m.castShadow=true;m.receiveShadow=false;m.frustumCulled=false;m.userData.forestShadowProxy=true;m.userData.forestShadowLOD=lod;
      b.meshes[i]=m;scene.add(m);
     }
     m.count=list.length;list.forEach((v,j)=>m.instanceMatrix.array.set(v.matrix,j*16));m.instanceMatrix.clearUpdateRanges();m.instanceMatrix.addUpdateRange(0,list.length*16);m.instanceMatrix.needsUpdate=true;
    }
   }
   for(const m of b.meshes)m.visible=list.length>0;
  }
  for(const [key,b] of proxyBuckets)if(!shadowGroups.has(key))for(const m of b.meshes)m.visible=false;
  shadowStats={triangles:total,trees:candidates.length,near:nearCount,high:highCount,budget,lodDistance:near};
 }
 const visible=[],candidates=[],groups=new Map();
 function update(camera,frustum,anchors=[]){
  const bands=forestLODBands(settings.lod,mobile);
  eye.setFromMatrixPosition(camera.matrixWorld);
  const jump=hasEye&&lastEye.distanceToSquared(eye)>144;lastEye.copy(eye);hasEye=true;
  visible.length=0;
  for(const group of groups.values())group.list.length=0;
  stats={near:0,far:0,crowns:0,trunks:0,triangles:0,lod0:0,lod1:0,lod2:0,lod3:0,visibleTrees:0};
  for(const source of sources){
   if(!frustum.intersectsBox(source.bounds))continue;
   for(const e of source.entries){
    if(!frustum.intersectsSphere(e.sphere))continue;
    const x=e.matrix[12],z=e.matrix[14],dx=x-eye.x,dz=z-eye.z,d=Math.sqrt(dx*dx+dz*dz);
    const hidden=settings.mode==='noTrees'||settings.distance===0||d>(settings.distance+(softLOD?40:0))*(softLOD?1.05:1);
    const safety=hidden&&anchors.some(a=>Math.hypot(x-a.x,z-a.z)<80);
    if(hidden&&!safety)continue;
    const mode=settings.mode;
    const jitter=softLOD?e.jitter:1;
    const projectedDistance=d*16/Math.max(8,e.matrix[5])*jitter;
    e.level=selectBand(projectedDistance,e.level,bands);
    let level=softLOD&&d>=settings.distance*.9?3:e.level,filter='all';
    if(safety||mode==='noCrowns'){level=Math.min(2,Math.max(1,level));filter='bark';}
    else if(mode==='noTrunks'&&level<3&&d>settings.lod)filter='crown';
    const unlit=safety||mode==='unlitTrees';
    const v=e.candidate;
    v.level=level;v.filter=filter;v.unlit=unlit;v.d=projectedDistance;
    visible.push(v);
   }
  }
  const focused=roadFocus&&!!track&&track.roadInfo(eye.x,eye.z).distance<12;
  if(focused){
   rankForestView(visible,camera,true);
   // Keep the first trees visible along either route detailed even at range.
   for(const v of visible)if(v.e.roadDistance<12&&v.coverage<.57&&v.d<settings.distance*.94)
    v.level=Math.min(v.level,selectBand(v.d*.76,v.e.actualLevel??-1,bands));
  }else for(const v of visible){v.priority=v.d;v.coverage=0;}
  stats.foreground=stats.occluded=activeTransitions=0;
  // A hard, independent beauty budget protects high LOD settings from dense
  // forest and large screen footprints. Prioritise nearest projected trees;
  // never remove trees to reach budget, only use their cheaper authored LODs.
  const partCost=(e,l,filter)=>filter==='all'?costs[e.type][l]:trees[e.type][l].filter(p=>filter==='bark'?!p.crown:p.crown).reduce((s,p)=>s+p.g.index.count/3,0);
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
  for(const tier of [2,1,0]){
   const limit=beautyBudget*(tier===2?.48:tier===1?.74:1);
   candidates.length=0;
   for(const v of visible)if(v.level<=tier&&v.actual===tier+1)candidates.push(v);
   candidates.sort((a,b)=>a.priority*(a.e.actualLevel<=tier?.89:1)-b.priority*(b.e.actualLevel<=tier?.89:1)||a.e.id-b.e.id);
   for(const v of candidates){
    const delta=partCost(v.e,tier,v.filter)-partCost(v.e,v.actual,v.filter);
    if(total+delta<=limit){total+=delta;v.actual=tier;}
   }
  }
  let transitionCount=0;
  stats.culled=0;
  function groupTree(e,level,filter,unlit,fade=0,role=0){
   // Cull after budget and transition decisions, keeping identical LODs.
   const box=e.bounds?.[level];
   if(box&&!frustum.intersectsBox(box)){stats.culled++;return;}
   const key=((e.type*4+level)*3+(filter==='all'?0:filter==='bark'?1:2))*2+Number(unlit);
   let group=groups.get(key);
   if(!group){group={type:e.type,level,filter,unlit,list:[]};groups.set(key,group);}
   group.list.push(role?{id:e.id,matrix:e.matrix,fade,role}:e);
  }
  for(const v of visible){
   const {e,filter,unlit}=v,level=v.actual;
   let tr=e.transfer;if(jump){e.transfer=null;tr=null;}
   if(tr&&viewClock-tr.start>=.24){e.transfer=null;tr=null;}
   // Fade only previously visible trees, and never initiate dozens of
   // expensive double draws at once. Offscreen/new trees simply use target LOD.
   if(!jump&&track&&softLOD&&settings.mode==='adaptive'&&filter==='all'&&!unlit&&e.actualLevel!==undefined&&e.actualLevel!==level&&!tr&&e.lastSeen>=viewTick-1&&v.d<125&&v.coverage<.76&&activeTransitions<20){
    tr=e.transfer={from:e.actualLevel,to:level,start:viewClock};activeTransitions++;
   }
   if(e.lastSeen<viewTick-1){e.transfer=null;tr=null;}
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
  visible.length=candidates.length=0;
  for(const bucket of buckets.values())bucket.seen=false;
  for(const group of groups.values())if(group.list.length)sync(group.type,group.level,group.filter,group.unlit,group.list);
  // Clear a vanished band immediately, including when a tile is retired.
  for(const bucket of buckets.values())if(!bucket.seen){bucket.ids=[];for(const mesh of bucket.meshes){mesh.count=0;mesh.visible=false;}}
 }
 return {add,update,setTrees,setQuality,setRoadFocus,setShadowLodDistance,advance,updateShadows,get treeSettings(){return {...settings};},get treeStats(){return {...stats};},get shadowStats(){return {...shadowStats};}};
}
