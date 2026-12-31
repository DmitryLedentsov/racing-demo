import * as T from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {seeded,TILE} from './rural-data.js';
import {valeRoadRelief} from './vale-road-relief.js?v=gpu2';

const root=new URL('./assets/vale/debris/',import.meta.url);
export async function loadValeDebris(nodeMaterials){
 async function read(name,type){const url=new URL(name,root);url.searchParams.set('v','geometry1');const r=await fetch(url);if(!r.ok)throw Error('Missing Vale debris '+name);return r[type]();}
 const [parts,bytes]=await Promise.all([read('models.json','json'),read('models.bin','arrayBuffer')]);
 const loader=new T.TextureLoader(),Mat=nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial;
 return Promise.all(parts.map(async p=>{
  const [map,normalMap]=await Promise.all([p.material,p.material+'_normal'].map(name=>loader.loadAsync(new URL(name+'.webp',root).href)));
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;normalMap.anisotropy=4;
  const g=new T.BufferGeometry(),v=new T.InterleavedBuffer(new Float32Array(bytes,p.vOffset,p.vertices*8),8);
  g.setAttribute('position',new T.InterleavedBufferAttribute(v,3,0));g.setAttribute('normal',new T.InterleavedBufferAttribute(v,3,3));g.setAttribute('uv',new T.InterleavedBufferAttribute(v,2,6));
  g.setIndex(new T.BufferAttribute(Uint16Array.from(new Uint32Array(bytes,p.iOffset,p.indices)),1));g.computeBoundingBox();g.computeBoundingSphere();
  const m=new Mat({map,normalMap,normalScale:new T.Vector2(.7,.7),roughness:.97,metalness:0,envMapIntensity:.12});
  if(!nodeMaterials)m.userData.depthPrepass='solid';
  m.name='Pinevale '+p.material;
  return {g,m,forestPebble:true,maxDistance:p.material==='fallen_branch'?42:22};
 }));
}

// A handful of clusters on the forest floor and outside the wheel channels.
// Independent tile seeds keep objects stable when travelling in either direction.
export function valeDebrisLists(track,tx,tz,treeLists){
 const random=seeded(Math.imul(tx,17923)^Math.imul(tz,78331)^9717),lists=[[],[],[]],x0=tx*TILE,z0=tz*TILE;
 function put(type,x,z,size){
  if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE||track.roadInfo(x,z).distance<.42)return;
  const h=track.height(x,z)+valeRoadRelief(track,x,z);
  lists[type].push([x,h-.012,z,size,size,size,random()*Math.PI*2]);
 }
 for(const a of treeLists)for(let i=0;i<a.length;i+=16){
  const x=a[i+12],z=a[i+14],d=track.roadInfo(x,z).distance;
  if(d>20||random()>.55)continue;
  for(let k=0;k<2+Math.floor(random()*4);k++){
   const angle=random()*Math.PI*2,r=.7+random()*2.5;
   put(random()<.5?0:1,x+Math.cos(angle)*r,z+Math.sin(angle)*r,.075+random()*.085);
  }
  if(d>2&&d<13&&random()<.12)put(2,x+random()-.5,z+random()-.5,.48+random()*.37);
 }
 return lists;
}
