import * as T from 'three';

// Walk adjacent triangles while their vertices are still in the post-transform
// cache. Never merge vertices or change the order within a triangle.
export function reorderRockIndices(indices){
 const uses=[],live=[],seen=new Uint8Array(indices.length/3);
 for(let i=0;i<indices.length;i++){
  const v=indices[i];
  (uses[v]??=[]).push(Math.floor(i/3));
  live[v]=uses[v].length;
 }
 const result=new indices.constructor(indices.length),recent=new Map();
 let head=0,n=0;
 while(n<result.length){
  let best=-1,score=-1;
  for(const [v,age] of recent){
   if(!live[v])continue;
   for(const f of uses[v]){
    if(seen[f])continue;
    let s=age*.001;
    for(let k=f*3;k<f*3+3;k++){
     const a=indices[k];
     s+=(recent.has(a)?4:0)+1/live[a];
    }
    if(s>score){best=f;score=s;}
   }
  }
  if(best<0){while(seen[head])head++;best=head;}
  seen[best]=1;
  for(let k=best*3;k<best*3+3;k++){
   const v=indices[k];
   result[n++]=v;live[v]--;
   recent.delete(v);recent.set(v,n/indices.length);
   if(recent.size>16)recent.delete(recent.keys().next().value);
  }
 }
 return result;
}

// Only adopt a reordered stream when a small post-transform LRU cache
// would actually see fewer vertex misses. Preserve the authored winding.
function cacheMisses(indices){
 const cache=new Set();let misses=0;
 for(const v of indices){
  if(!cache.delete(v)){misses++;if(cache.size===16)cache.delete(cache.values().next().value);}
  cache.add(v);
 }
 return misses;
}

// Repack vertices into first-use order after optimizing the triangle stream.
// Copy complete records, including interleaved padding and normalized data.
// Geometry, interpolation and the order of every triangle remain identical.
export function optimizeVertexFetch(g){
 const index=g.index,count=g.attributes.position.count;
 if(!index||Object.keys(g.morphAttributes).length||Object.values(g.attributes).some(a=>a.count!==count||a.isInstancedBufferAttribute))return;
 const remap=new Int32Array(count).fill(-1),order=new Uint32Array(count),indices=new index.array.constructor(index.count);
 let next=0,changed=false;
 for(let i=0;i<index.count;i++){
  const v=index.array[i];
  if(remap[v]===-1){remap[v]=next;order[next]=v;changed||=v!==next;next++;}
  indices[i]=remap[v];
 }
 for(let v=0;v<count;v++)if(remap[v]===-1){order[next]=v;changed||=v!==next;next++;}
 if(!changed)return;
 const buffers=new Set();
 for(const attr of Object.values(g.attributes)){
  const buffer=attr.isInterleavedBufferAttribute?attr.data:attr;
  if(buffers.has(buffer))continue;
  buffers.add(buffer);
  const stride=buffer.stride??buffer.itemSize,source=buffer.array,data=new source.constructor(source.length);
  for(let i=0;i<count;i++){
   const offset=order[i]*stride;
   for(let j=0;j<stride;j++)data[i*stride+j]=source[offset+j];
  }
  buffer.array=data;buffer.needsUpdate=true;
 }
 index.array=indices;index.needsUpdate=true;
}

// Bake the invariant parts of the leaf shader once per source mesh, shared
// by every streamed instance. Preserve the vertex phase and time uniforms.
export function prepareValeGeometry(models,plants,debris=[]){
 const leaves=[],seen=new Set(),geometries=new Set([...models.trees.flat(2),...models.rocks.flat(),...models.rockProxies.flat(),...plants,...debris].map(p=>p.g)),owners=new Map();
 for(const g of geometries)if(g.index)owners.set(g.index,(owners.get(g.index)??0)+1);
 for(const g of geometries){
  const index=g.index;
  if(!index||index.count<96||seen.has(index))continue;
  seen.add(index);
  const ordered=reorderRockIndices(index.array);
  if(cacheMisses(ordered)<cacheMisses(index.array))index.array=ordered;
  // A vertex remap cannot be applied to an index shared by distinct meshes.
  if(owners.get(index)===1)optimizeVertexFetch(g);
 }
 function prepare({g,m},scale){
  const pos=g.attributes.position,source=g.attributes.normal;
  const normal=new T.BufferAttribute(new Float32Array(pos.count*3),3);
  const bend=new Float32Array(pos.count);
  for(let i=0;i<bend.length;i++)bend[i]=Math.pow(Math.max(0,pos.getY(i)),1.35)*scale;
  g.setAttribute('valeBend',new T.BufferAttribute(bend,1));
  g.setAttribute('normal',normal);
  m.userData.valeLeaves=true;
  leaves.push({source,normal});
 }
 for(const p of models.trees.flat(2))if(p.crown&&!p.crossBillboard&&!p.m.isMeshBasicMaterial)prepare(p,.045);
 for(const p of plants)if(!p.crossBillboard)prepare(p,.065);
 let current;
 function apply(amount){
  if(current===amount)return;
  current=amount;
  const n=new T.Vector3(),v=new T.Vector3();
  for(const {source,normal} of leaves){
   for(let i=0;i<source.count;i++){
    n.fromBufferAttribute(source,i);
    v.set(n.x,.45+Math.abs(n.y),n.z).normalize();
    n.lerp(v,.45*amount).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
   }
   normal.needsUpdate=true;
  }
 }
 apply(models.state.foliage);
 return apply;
}
