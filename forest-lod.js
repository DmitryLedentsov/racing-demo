import * as T from 'three';
import {retireRenderObject} from './render-retirement.js';

// Bands are in metres, not bounding-box distance of an unrelated tile. The
// previous level belongs to the individual tree; one tree never has two LODs.
export function forestLODBands(lod,mobile=false){
 const base=Math.max(8,lod);
 return mobile?[base*.38,base*.85,base*1.7]:[base*.55,base,base*1.95];
}
export function chooseForestLOD(distance,lod,previous=-1,mobile=false){
 const bands=forestLODBands(lod,mobile);
 if(previous<0||previous>3)return bands.filter(t=>distance>=t).length;
 let next=previous;
 while(next<3&&distance>bands[next]+Math.max(1.5,bands[next]*.075))next++;
 while(next>0&&distance<bands[next-1]-Math.max(1.5,bands[next-1]*.075))next--;
 return next;
}
export function createForestTreeBatches(scene,trees,mobile=false){
 let settings={mode:'adaptive',distance:250,lod:45},seq=0;
 const sources=new Set(),buckets=new Map();
 const shapes=trees.map(levels=>{
  const box=new T.Box3();
  for(const parts of levels)for(const {g} of parts){g.computeBoundingBox();box.union(g.boundingBox);}
  return box.getBoundingSphere(new T.Sphere());
 });
 let stats={};
 const temp=new T.Matrix4(),sphere=new T.Sphere(),eye=new T.Vector3();
 function add(type,matrices){
  const entries=[],bounds=new T.Box3();
  for(let i=0;i<matrices.length;i+=16){
   temp.fromArray(matrices,i);sphere.copy(shapes[type]).applyMatrix4(temp);
   const item={id:++seq,type,matrix:matrices.subarray(i,i+16),sphere:sphere.clone(),level:-1};
   bounds.union(sphere.getBoundingBox(new T.Box3()));entries.push(item);
  }
  const source={entries,bounds};sources.add(source);
  return ()=>sources.delete(source);
 }
 function setTrees(options={}){
  const next={...settings,...options};
  if(!['adaptive','original','noTrees','unlitTrees','noCrowns','noTrunks'].includes(next.mode)||!Number.isFinite(next.distance)||next.distance<0||!Number.isFinite(next.lod)||next.lod<0)throw Error('Invalid forest tree settings');
  settings=next;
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
     if(mesh)retireRenderObject(mesh);
     mesh=new T.InstancedMesh(p.g,unlit?p.unlit:p.m,T.MathUtils.ceilPowerOfTwo(Math.max(8,list.length)));
     mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
     mesh.frustumCulled=mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
     mesh.userData.treeBatch=true;mesh.userData.forestLOD=level;
     mesh.castShadow=false;mesh.receiveShadow=false;scene.add(mesh);bucket.meshes[i]=mesh;
    }
    mesh.count=list.length;mesh.visible=!!list.length;
    const attr=mesh.instanceMatrix;
    list.forEach((v,j)=>attr.array.set(v.matrix,j*16));
    attr.clearUpdateRanges();attr.addUpdateRange(0,list.length*16);attr.needsUpdate=true;
   }
  }
  for(const p of parts){
   stats.triangles+=list.length*p.g.index.count/3;
   stats[p.crown?'crowns':'trunks']+=list.length;
  }
 }
 function update(camera,frustum,anchors=[]){
  eye.setFromMatrixPosition(camera.matrixWorld);
  const groups=new Map();
  stats={near:0,far:0,crowns:0,trunks:0,triangles:0,lod0:0,lod1:0,lod2:0,lod3:0,visibleTrees:0};
  for(const source of sources){
   if(!frustum.intersectsBox(source.bounds))continue;
   for(const e of source.entries){
    if(!frustum.intersectsSphere(e.sphere))continue;
    const x=e.matrix[12],z=e.matrix[14],d=Math.hypot(x-eye.x,z-eye.z);
    const hidden=settings.mode==='noTrees'||settings.distance===0||d>settings.distance;
    const safety=hidden&&anchors.some(a=>Math.hypot(x-a.x,z-a.z)<80);
    if(hidden&&!safety)continue;
    const mode=settings.mode;
    const projectedDistance=d*16/Math.max(8,e.matrix[5]);
    e.level=chooseForestLOD(projectedDistance,settings.lod,e.level,mobile);
    let level=e.level,filter='all';
    if(safety||mode==='noCrowns'){level=Math.min(2,Math.max(1,level));filter='bark';}
    else if(mode==='noTrunks'&&level<3&&d>settings.lod)filter='crown';
    const unlit=safety||mode==='unlitTrees';
    const key=e.type+'|'+level+'|'+filter+'|'+unlit;
    let group=groups.get(key);
    if(!group){group={type:e.type,level,filter,unlit,list:[]};groups.set(key,group);}
    group.list.push(e);
    stats['lod'+level]++;stats[level<2?'near':'far']++;stats.visibleTrees++;
   }
  }
  for(const bucket of buckets.values())bucket.seen=false;
  for(const group of groups.values())sync(group.type,group.level,group.filter,group.unlit,group.list);
  // Clear a vanished band immediately, including when a tile is retired.
  for(const bucket of buckets.values())if(!bucket.seen){bucket.ids=[];for(const mesh of bucket.meshes){mesh.count=0;mesh.visible=false;}}
 }
 return {add,update,setTrees,get treeSettings(){return {...settings};},get treeStats(){return {...stats};}};
}
