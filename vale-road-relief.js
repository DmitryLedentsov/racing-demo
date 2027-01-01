import {markDirty,uploadRanges} from './upload-ranges.js?v=gpu2';
import * as T from 'three';
import {SEG,TILE} from './rural-data.js';
import {SUB} from './vale-road-mesh.js';
export {valeRoadRelief} from './vale-road-mesh.js';

const ROW=SEG+1,STEP=TILE/SEG,smooth=T.MathUtils.smoothstep;

export function installValeRoad(g,{fixed,live,stride,patches,vertices,first,width,low,high},nodeMaterials){
 const immutable=new T.InterleavedBuffer(fixed,stride);
 const dynamic=new T.InterleavedBuffer(live,11);
 if(vertices&&!nodeMaterials)dynamic.setUsage(T.DynamicDrawUsage);
 function bind(buffer,name,size,offset){
  g.setAttribute(name,new T.InterleavedBufferAttribute(buffer,size,offset));
 }
 bind(immutable,'uv',2,0);bind(immutable,'surfaceBlend',3,2);
 bind(immutable,'forestShade',1,5);bind(immutable,'valeTrackOffset',1,6);
 bind(immutable,'valeRoadWidth',1,7);if(stride===9)bind(immutable,'valeCross',1,8);
 bind(dynamic,'position',3,0);bind(dynamic,'normal',3,3);
 bind(dynamic,'valeDeformation',1,6);bind(dynamic,'valeRutInfo',4,7);
 // Bound the full tile, including the maximum live rut. Avoid re-scanning
 // every refined vertex on the frame that receives the worker result.
 const center=new T.Vector3(live[0]+TILE/2,(high+low-.065)/2,live[2]+TILE/2);
 g.boundingSphere=new T.Sphere(center,Math.hypot(TILE/2,TILE/2,(high-low+.065)/2));
 if(vertices){g.userData.valeFineVertices={vertices,first,width};g.userData.valeRutOriginals=new Map();}
 return patches;
}

// The wheel simulation already reports the contact rut depth in both physics
// modes. Record that depth on the same fine vertex lattice as the road, using
// a bounded history so a full 8 km run cannot grow an unbounded buffer.
const rutCell=STEP/SUB,rutSide=SEG*SUB;
export function createValeRutField(onChange,limit=60000,onReset=null){
 // The authored stage is less than 4 km wide on the rut lattice. A
 // numerical key avoids repeatedly building coordinate strings per wheel.
 const stride=65536,half=stride/2,cells=new Map(),key=(i,j)=>j*stride+i+half,pending=new Set();let batching=false;
 // A tile being streamed in only needs its own contacts, including seams.
 const tiles=new Map();
 let oldest=null;
 function indexTile(tx,tz,k,add){
  const id=key(tx,tz);
  let entries=tiles.get(id);
  if(add){
   if(!entries)tiles.set(id,entries=new Set());
   entries.add(k);
  }else if(entries.delete(k)&&!entries.size)tiles.delete(id);
 }
 function indexPoint(i,j,k,add){
  const x=Math.floor(i/rutSide),z=Math.floor(j/rutSide);
  for(let tx=x-(i%rutSide===0);tx<=x;tx++)
   for(let tz=z-(j%rutSide===0);tz<=z;tz++)indexTile(tx,tz,k,add);
 }
 const get=(i,j)=>cells.get(key(i,j))?.depth??0;
 function sample(x,z){
  const a=x/rutCell,b=z/rutCell,i=Math.floor(a),j=Math.floor(b),u=a-i,v=b-j;
  return (get(i,j)*(1-u)+get(i+1,j)*u)*(1-v)+(get(i,j+1)*(1-u)+get(i+1,j+1)*u)*v;
 }
 function stamp(ax,az,bx,bz,depth,phase=0){
  const dx=bx-ax,dz=bz-az,distance2=dx*dx+dz*dz;
  if(distance2>64||depth<=0)return;
  const strength=Math.min(.065,depth*.72),radius=.165;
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
   if(!cells.delete(k))indexPoint(i,j,k,true);
   cells.set(k,{i,j,depth:value,dirX,dirZ,cosPhase,sinPhase});touch(k);
  }
  // A live Map iterator follows reinsertions and skips deleted entries.
  // Restarting it per eviction repeatedly scans the same deleted prefix.
  while(cells.size>limit){
   const k=(oldest??=cells.keys()).next().value,p=cells.get(k);
   indexPoint(p.i,p.j,k,false);cells.delete(k);touch(k);
  }
  if(!batching)flush();
 }
 function flush(){for(const k of pending){const j=Math.floor(k/stride);onChange(k-j*stride-half,j);}pending.clear();}
 function touch(k){pending.add(k);pending.add(k-1);pending.add(k+1);pending.add(k-stride);pending.add(k+stride);}
 function clear(){
  if(!onReset)for(const k of cells.keys())touch(k);
  cells.clear();tiles.clear();oldest=null;
  if(onReset){pending.clear();onReset();}
  else if(!batching)flush();
 }
 function batch(draw){batching=true;try{return draw();}finally{batching=false;flush();}}
 function visit(tx,tz,fn){
  const entries=tiles.get(key(tx,tz));
  if(entries)for(const k of entries){const p=cells.get(k);fn(p.i,p.j);}
 }
 return {get,info:(i,j)=>cells.get(key(i,j)),sample,stamp,clear,visit,batch,get size(){return cells.size;}};
}

// Touch only the affected vertex and the four adjacent normals. The source
// vertex height/normal is saved lazily once, allowing exact repair/reset.
export function applyValeRut(g,tx,tz,field,ix,iz){
 const fine=g.userData.valeFineVertices;if(!fine)return;
 const i=ix-tx*rutSide,j=iz-tz*rutSide;
 if(i<0||j<0||i>rutSide||j>rutSide)return;
 let id;
 if(i%SUB===0&&j%SUB===0)id=j/SUB*ROW+i/SUB;
 else{
  const x=i-fine.first;
  if(x<0||x>=fine.width)return;
  id=fine.vertices[j*fine.width+x];if(!id)return;
 }
 const {position,normal,valeDeformation,valeRutInfo}=g.attributes,originals=g.userData.valeRutOriginals;
 const depth=field.get(ix,iz),dx=(field.get(ix+1,iz)-field.get(ix-1,iz))/(rutCell*2),dz=(field.get(ix,iz+1)-field.get(ix,iz-1))/(rutCell*2);
 let original=originals.get(id);
 if(!original){if(depth===0&&dx===0&&dz===0)return;original=[position.getY(id),normal.getX(id),normal.getY(id),normal.getZ(id)];originals.set(id,original);}
 let nx=original[1]+dx*original[2],ny=original[2],nz=original[3]+dz*original[2];
 const norm=Math.hypot(nx,ny,nz)||1;nx/=norm;ny/=norm;nz/=norm;
 if(Math.abs(valeDeformation.getX(id)-depth)<.0001&&Math.abs(normal.getX(id)-nx)+Math.abs(normal.getY(id)-ny)+Math.abs(normal.getZ(id)-nz)<.0001)return;
 position.setY(id,original[0]-depth);normal.setXYZ(id,nx,ny,nz);valeDeformation.setX(id,depth);
 const info=field.info(ix,iz);valeRutInfo.setXYZW(id,info?.dirX??0,info?.dirZ??0,info?.cosPhase??0,info?.sinPhase??0);
 markDirty(g.userData.valeRutDirty??=new Map(),id);
 if(depth===0&&dx===0&&dz===0)originals.delete(id);
}
// Reset only resident, modified vertices. Their original normals are
// already saved, so there is no need to replay the entire contact field.
export function restoreValeRuts(g){
 const originals=g.userData.valeRutOriginals;
 if(!originals?.size)return;
 const {position,normal,valeDeformation,valeRutInfo}=g.attributes;
 for(const [id,original] of originals){
  position.setY(id,original[0]);normal.setXYZ(id,original[1],original[2],original[3]);
  valeDeformation.setX(id,0);valeRutInfo.setXYZW(id,0,0,0,0);
  markDirty(g.userData.valeRutDirty??=new Map(),id);
 }
 originals.clear();g.userData.valeRutReset=true;
}
export function flushValeRuts(g){
 const dirty=g?.userData.valeRutDirty;
 if(!dirty?.size)return 0;
 const limit=g.userData.valeRutReset?64:16;
 g.userData.valeRutReset=false;
 return uploadRanges(dirty,[g.attributes.position.data],16,limit);
}
export const VALE_RUT_TILE=rutSide;
