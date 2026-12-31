import * as T from 'three';
import {SEG, TILE} from './rural-data.js';
import {PATCH} from './terrain-lod.js';
import {roadWearRow,wornRoadRelief} from './vale-tracks.js?v=repair4';

const ROW=SEG+1,STEP=TILE/SEG,SUB=8;
const smooth=T.MathUtils.smoothstep;

// The road has several shallow generations of traffic wear. Deep, narrow
// wheel channels are written separately from live wheel contacts below.
export function valeRoadRelief(track,x,z,profile=track.profile(z),wearRow=profile.wearRow){
 const {offset,distance}=track.roadInfo(x,z,profile);
 if(distance>0.65)return 0;
 const edge=1-smooth(distance,-.5,.65);
 const rough=.006*Math.sin(x*8.7+z*4.1)*Math.sin(z*9.4-x*3.3)+.004*Math.sin(x*7.2-z*8.6);
 const wash=.008*Math.sin(z*2.7+x*.63)*Math.sin(x*4.2-z*.9);
 return edge*(wornRoadRelief(offset,z,wearRow)+rough+wash);
}

// Extend the shared tile's attributes only in cells touched by the road.
// Every outer patch edge remains linear between the original grid samples,
// so a detailed patch can join even the coarsest neighbouring terrain LOD.
export function* refineValeRoad(g,track,nodeMaterials=false){
 const attrs=g.attributes,pos=attrs.position.array;
 const x0=pos[0],z0=pos[2];
 const refined=new Uint8Array(SEG*SEG),patches=new Map();
 const inside=(i,j)=>i>=0&&j>=0&&i<SEG&&j<SEG&&refined[j*SEG+i];
 for(let j=0;j<SEG;j++){
  const z=z0+(j+.5)*STEP,p=track.profile(z),extent=(p.width+1.35)/p.invMain;
  const lo=Math.max(0,Math.floor((p.center-extent-x0)/STEP)),hi=Math.min(SEG,Math.ceil((p.center+extent-x0)/STEP));
  for(let i=lo;i<hi;i++){const x=x0+(i+.5)*STEP;if(track.roadInfo(x,z,p).distance<1.35)refined[j*SEG+i]=1;}
  if(j%16===15)yield;
 }
 if(!refined.some(Boolean))return patches;
 const values=Object.fromEntries(Object.entries(attrs).map(([name,a])=>[name,Array.from(a.array)]));
 const original=pos.slice(),profiles=new Map(),normalTemp=new T.Vector3();
 function profile(z){let p=profiles.get(z);if(!p){p=track.profile(z);p.wearRow=roadWearRow(z);profiles.set(z,p);}return p;}
 function relief(x,z){return valeRoadRelief(track,x,z,profile(z));}
 function normal(x,z,n){
  const h=.055,dx=(relief(x+h,z)-relief(x-h,z))/(2*h),dz=(relief(x,z+h)-relief(x,z-h))/(2*h);
  return normalTemp.set(n[0]-dx*n[1],n[1],n[2]-dz*n[1]).normalize().toArray();
 }
 for(let k=0;k<ROW*ROW;k++){
  const x=pos[k*3],z=pos[k*3+2],h=relief(x,z);
  if(h===0)continue;
  values.position[k*3+1]+=h;
  values.normal.splice(k*3,3,...normal(x,z,values.normal.slice(k*3,k*3+3)));
 }
 function interpolate(a,ids,weights){
  return Array.from({length:a.itemSize},(_,c)=>ids.reduce((sum,id,i)=>sum+a.array[id*a.itemSize+c]*weights[i],0));
 }
 const vertices=new Map();
 function vertex(i,j,u,v){
  if(u%SUB===0&&v%SUB===0)return (j+v/SUB)*ROW+i+u/SUB;
  const key=(j*SUB+v)*(SEG*SUB+1)+i*SUB+u;
  if(vertices.has(key))return vertices.get(key);
  const x=x0+(i+u/SUB)*STEP,z=z0+(j+v/SUB)*STEP,a=u/SUB,b=v/SUB,k=j*ROW+i;
  const ids=a+b<=1?[k,k+1,k+ROW]:[k+ROW+1,k+1,k+ROW];
  const weights=a+b<=1?[1-a-b,a,b]:[a+b-1,1-b,1-a];
  const seam=(u===0&&(i%PATCH===0||!inside(i-1,j)))||(u===SUB&&((i+1)%PATCH===0||!inside(i+1,j)))||
   (v===0&&(j%PATCH===0||!inside(i,j-1)))||(v===SUB&&((j+1)%PATCH===0||!inside(i,j+1)));
  const id=values.position.length/3;
  for(const [name,attr] of Object.entries(attrs)){
   let value=interpolate(attr,ids,weights);
   if(name==='position'){
    const base=ids.reduce((sum,index,q)=>sum+original[index*3+1]*weights[q],0);
    value=[x,seam?ids.reduce((sum,index,q)=>sum+values.position[index*3+1]*weights[q],0):base+relief(x,z),z];
   }else if(name==='normal')value=normal(x,z,value);
   else if(name==='valeCross')value=[x-profile(z).center];
   else if(name==='valeTrackOffset')value=[(x-profile(z).center)*profile(z).invMain];
   values[name].push(...value);
  }
  vertices.set(key,id);return id;
 }
 for(let z=0;z<SEG;z+=PATCH)for(let x=0;x<SEG;x+=PATCH){
  const indices=[];let detail=false;
  for(let j=z;j<z+PATCH;j++){for(let i=x;i<x+PATCH;i++){
   if(!inside(i,j)){
    const a=j*ROW+i,b=a+ROW;indices.push(a,b,a+1,a+1,b,b+1);continue;
   }
   detail=true;
   for(let v=0;v<SUB;v++)for(let u=0;u<SUB;u++){
    const a=vertex(i,j,u,v),b=vertex(i,j,u,v+1),c=vertex(i,j,u+1,v+1),d=vertex(i,j,u+1,v);
    indices.push(a,b,d,d,b,c);
   }
  }
  if(detail&&j%2===1)yield;
  }
  if(detail)patches.set(z*ROW+x,indices);
  yield;
 }
 for(const [name,a] of Object.entries(attrs))g.setAttribute(name,new T.BufferAttribute(new Float32Array(values[name]),a.itemSize));
 // All four changed attributes share one upload. Static route and UV
 // channels stay independent of these sparse wheel-contact updates.
 const names=['position','normal','valeDeformation','valeRutInfo'],stride=11,count=g.attributes.position.count;
 const buffer=new T.InterleavedBuffer(new Float32Array(count*stride),stride).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
 let offset=0;
 for(const name of names){
  const a=g.attributes[name];
  for(let i=0;i<count;i++)buffer.array.set(a.array.subarray(i*a.itemSize,(i+1)*a.itemSize),i*stride+offset);
  g.setAttribute(name,new T.InterleavedBufferAttribute(buffer,a.itemSize,offset));offset+=a.itemSize;
 }
 g.userData.valeFineVertices=vertices;g.userData.valeRutOriginals=new Map();g.userData.valeRutDirty=null;
 g.computeBoundingSphere();
 return patches;
}

// The wheel simulation already reports the contact rut depth in both physics
// modes. Record that depth on the same fine vertex lattice as the road, using
// a bounded history so a full 8 km run cannot grow an unbounded buffer.
const rutCell=STEP/SUB,rutSide=SEG*SUB;
export function createValeRutField(onChange,limit=60000){
 // The authored stage is less than 4 km wide on the rut lattice. A
 // numerical key avoids repeatedly building coordinate strings per wheel.
 const stride=65536,half=stride/2,cells=new Map(),key=(i,j)=>j*stride+i+half,pending=new Set();let batching=false;
 const get=(i,j)=>cells.get(key(i,j))?.depth??0;
 function sample(x,z){
  const a=x/rutCell,b=z/rutCell,i=Math.floor(a),j=Math.floor(b),u=a-i,v=b-j;
  return (get(i,j)*(1-u)+get(i+1,j)*u)*(1-v)+(get(i,j+1)*(1-u)+get(i+1,j+1)*u)*v;
 }
 function stamp(ax,az,bx,bz,depth,phase=0){
  const dx=bx-ax,dz=bz-az,distance2=dx*dx+dz*dz;
  if(distance2>64||depth<=0)return;
  const changed=new Set(),strength=Math.min(.065,depth*.72),radius=.165;
  const distance=Math.sqrt(distance2),dirX=distance>1e-6?dx/distance:0,dirZ=distance>1e-6?dz/distance:1;
  const angle=(phase-ax*dirX-az*dirZ)*Math.PI*2/.12,cosPhase=Math.cos(angle),sinPhase=Math.sin(angle);
  // Rasterize the contact strip once. A wheel is about 20–25 cm wide;
  // the shoulders are slightly wider and shallower than the pressed tread.
  const minX=Math.floor((Math.min(ax,bx)-radius)/rutCell),maxX=Math.ceil((Math.max(ax,bx)+radius)/rutCell);
  const minZ=Math.floor((Math.min(az,bz)-radius)/rutCell),maxZ=Math.ceil((Math.max(az,bz)+radius)/rutCell);
  for(let j=minZ;j<=maxZ;j++)for(let i=minX;i<=maxX;i++){
   const x=i*rutCell,z=j*rutCell,t=distance2>0?T.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/distance2,0,1):0;
   const weight=1-smooth(Math.hypot(x-ax-dx*t,z-az-dz*t),.072,radius),value=strength*weight,k=key(i,j);
   if(value<get(i,j)+.0008)continue;
   cells.delete(k);cells.set(k,{i,j,depth:value,dirX,dirZ,cosPhase,sinPhase});changed.add(k);
  }
  while(cells.size>limit){const k=cells.keys().next().value;cells.delete(k);changed.add(k);}
  notify(changed);
 }
 function flush(){for(const k of pending){const j=Math.floor(k/stride);onChange(k-j*stride-half,j);}pending.clear();}
 function notify(points){for(const k of points){pending.add(k);pending.add(k-1);pending.add(k+1);pending.add(k-stride);pending.add(k+stride);}if(!batching)flush();}
 function clear(){const points=[...cells.keys()];cells.clear();notify(points);}
 function batch(draw){batching=true;try{return draw();}finally{batching=false;flush();}}
 function visit(tx,tz,fn){for(const p of cells.values())if(p.i>=tx*rutSide&&p.i<=(tx+1)*rutSide&&p.j>=tz*rutSide&&p.j<=(tz+1)*rutSide)fn(p.i,p.j);}
 return {get,info:(i,j)=>cells.get(key(i,j)),sample,stamp,clear,visit,batch,get size(){return cells.size;}};
}

// Touch only the affected vertex and the four adjacent normals. The source
// vertex height/normal is saved lazily once, allowing exact repair/reset.
export function applyValeRut(g,tx,tz,field,ix,iz){
 const fine=g.userData.valeFineVertices;if(!fine)return;
 const i=ix-tx*rutSide,j=iz-tz*rutSide;
 if(i<0||j<0||i>rutSide||j>rutSide)return;
 const id=i%SUB===0&&j%SUB===0?j/SUB*ROW+i/SUB:fine.get(j*(rutSide+1)+i);
 if(id===undefined)return;
 const {position,normal,valeDeformation,valeRutInfo}=g.attributes,originals=g.userData.valeRutOriginals;
 const depth=field.get(ix,iz),dx=(field.get(ix+1,iz)-field.get(ix-1,iz))/(rutCell*2),dz=(field.get(ix,iz+1)-field.get(ix,iz-1))/(rutCell*2);
 let original=originals.get(id);
 if(!original){if(depth===0&&dx===0&&dz===0)return;original=[position.getY(id),normal.getX(id),normal.getY(id),normal.getZ(id)];originals.set(id,original);}
 let nx=original[1]+dx*original[2],ny=original[2],nz=original[3]+dz*original[2];
 const norm=Math.hypot(nx,ny,nz)||1;nx/=norm;ny/=norm;nz/=norm;
 if(Math.abs(valeDeformation.getX(id)-depth)<.0001&&Math.abs(normal.getX(id)-nx)+Math.abs(normal.getY(id)-ny)+Math.abs(normal.getZ(id)-nz)<.0001)return;
 position.setY(id,original[0]-depth);normal.setXYZ(id,nx,ny,nz);valeDeformation.setX(id,depth);
 const info=field.info(ix,iz);valeRutInfo.setXYZW(id,info?.dirX??0,info?.dirZ??0,info?.cosPhase??0,info?.sinPhase??0);
 (g.userData.valeRutDirty??=new Set()).add(Math.floor(id/32));
 if(depth===0&&dx===0&&dz===0)originals.delete(id);
}
// Distant wheel contacts must not upload all the untouched road between them.
// A 32-vertex page bounds over-upload while keeping the number of GPU writes low.
export function flushValeRuts(g){
 const dirty=g?.userData.valeRutDirty;if(!dirty?.size)return 0;
 const pages=[...dirty].sort((a,b)=>a-b),buffer=g.attributes.position.data;
 let first=pages[0],last=first,bytes=0;
 function upload(){
  const start=first*32,end=Math.min(buffer.count,(last+1)*32),count=(end-start)*buffer.stride;
  buffer.addUpdateRange(start*buffer.stride,count);bytes+=count*4;
 }
 const gaps=[];for(let i=1;i<pages.length;i++)if(pages[i]-pages[i-1]>1)gaps.push({i,size:pages[i]-pages[i-1]});
 gaps.sort((a,b)=>b.size-a.size);const splits=new Set(gaps.slice(0,15).map(g=>g.i));
 for(let i=1;i<pages.length;i++){
  if(splits.has(i)){upload();first=pages[i];}
  last=pages[i];
 }
 upload();buffer.needsUpdate=true;dirty.clear();return bytes;
}
export const VALE_RUT_TILE=rutSide;
