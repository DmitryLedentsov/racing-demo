import * as T from 'three';
import {SEG} from './rural-data.js';

export const PATCH=16;
const ROW=SEG+1,steps=[1,2,4,8],ranges=[68,132,215];

// Keep every boundary vertex, even where an outer edge meets another tile.
// A fan in just the boundary cells joins them to the coarse interior.
export function patchIndices(step){
 const out=[];
 for(let z=0;z<PATCH;z+=step)for(let x=0;x<PATCH;x+=step){
  const a=z*ROW+x,b=a+step*ROW,c=b+step,d=a+step;
  if(step===1||(x&&z&&x+step<PATCH&&z+step<PATCH)){
   out.push(a,b,d,d,b,c);
   continue;
  }
  const center=(a+c)/2;
  function edge(start,end,delta){
   for(let i=start;i!==end;i+=delta)out.push(center,i,i+delta);
  }
  edge(a,b,ROW*(x===0?1:step));
  edge(b,c,z+step===PATCH?1:step);
  edge(c,d,-ROW*(x+step===PATCH?1:step));
  edge(d,a,z===0?-1:-step);
 }
 return new Uint16Array(out);
}
const patterns=steps.map(patchIndices);

export function createTerrainLOD(mesh,{distances=ranges,preserveRoad=false}={}){
 const g=mesh.geometry,positions=g.attributes.position;
 const index=new T.BufferAttribute(new Uint16Array(SEG*SEG*6),1).setUsage(T.DynamicDrawUsage);
 g.setIndex(index);
 const patches=[],point=new T.Vector3();
 for(let z=0;z<SEG;z+=PATCH)for(let x=0;x<SEG;x+=PATCH){
  const base=z*ROW+x,box=new T.Box3();let road=false;
  for(let j=0;j<=PATCH;j++)for(let i=0;i<=PATCH;i++){
   const k=base+j*ROW+i;box.expandByPoint(point.fromBufferAttribute(positions,k));
   if(preserveRoad&&g.attributes.surfaceBlend?.getX(k)>.05)road=true;
  }
  patches.push({base,box:box.expandByScalar(.1),level:0,maxLevel:road?1:Math.min(distances.length,steps.length-1),visible:false});
 }
 mesh.visible=false;
 // A single draw per tile. Stable frames don't rebuild or upload the buffer.
 return function update(frustum,eye,visibility){
  let dirty=false;
  for(const p of patches){
   const inView=frustum.intersectsBox(p.box),visible=inView&&!visibility?.hidden(p.box);
   if(visible!==p.visible){dirty=true;p.visible=visible;}
   if(!inView)continue;
   const distance=p.box.distanceToPoint(eye);
   let level=p.level;
   while(level<p.maxLevel&&distance>distances[level]+4)level++;
   while(level>0&&distance<distances[level-1]-4)level--;
   if(level!==p.level){dirty=true;p.level=level;}
  }
  if(!dirty)return;
  let count=0;
  for(const p of patches)if(p.visible){
   const pattern=patterns[p.level];
   for(let i=0;i<pattern.length;i++)index.array[count++]=p.base+pattern[i];
  }
  mesh.visible=count>0;
  g.setDrawRange(0,count);
  if(count){
   index.clearUpdateRanges();
   index.addUpdateRange(0,count);
   index.needsUpdate=true;
  }
 };
}
