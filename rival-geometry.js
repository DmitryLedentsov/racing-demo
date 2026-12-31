import * as T from 'three';
import {simplifyBody} from './rival-lod.js?v=api3';
import {indexedCopy} from './render-options.js?v=wg1';

// Stock cars share the source FBX. Keep the player buffers untouched, including
// the full glass tessellation and every per-corner attribute used by damage.
const indexed=new WeakMap(),windows=new WeakMap(),casters=new WeakMap(),lowCasters=new WeakMap();
function rivalGeometry(source){
 if(!indexed.has(source))indexed.set(source,indexedCopy(source));
 return indexed.get(source);
}

// All panes use the same material and chassis-local coordinates. Sample the
// original Coons grids, including their boundaries and authored smooth normals.
function glassGeometry(panes){
 const key=panes[0].geometry;
 if(windows.has(key))return windows.get(key);
 const positions=[],normals=[],indices=[],ranges=[];
 for(const pane of panes){
  const start=indices.length;
  const g=pane.geometry,{position,normal}=g.attributes;
  const {nx,ny}=g.userData.glassGrid;
  const stride=4,base=positions.length/3,cols=nx/stride+1;
  for(let y=0;y<=ny;y+=stride)for(let x=0;x<=nx;x+=stride){
   const i=y*(nx+1)+x;
   positions.push(position.getX(i),position.getY(i),position.getZ(i));
   normals.push(normal.getX(i),normal.getY(i),normal.getZ(i));
   if(y===ny||x===nx)continue;
   // Preserve the winding of each pane.
   const a=base+(y/stride)*cols+x/stride,b=a+1,c=a+cols,d=c+1;
   if(g.index.getX(1)===1)indices.push(a,b,c,b,d,c);
   else indices.push(a,c,b,b,c,d);
  }
  ranges.push({start,count:indices.length-start,name:pane.name});
 }
 const g=new T.BufferGeometry();
 g.userData.panes=ranges;
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
 g.setIndex(indices);g.computeBoundingBox();g.computeBoundingSphere();
 windows.set(key,g);
 return g;
}

// Shadow-only geometry needs no UVs, colors or normals. Keep the exact
// triangles and weld positions only. Deformed cars use their actual meshes.
function shadowGeometry(parts){
 const key=parts[0].geometry;
 if(casters.has(key))return casters.get(key);
 const positions=[];
 for(const {geometry:g} of parts){
  const p=g.attributes.position;
  for(let i=0,n=g.index?.count??p.count;i<n;i++){
   const j=g.index?g.index.getX(i):i;
   positions.push(p.getX(j),p.getY(j),p.getZ(j));
  }
 }
 const source=new T.BufferGeometry();
 source.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 const geometry=indexedCopy(source);
 geometry.computeBoundingSphere();
 casters.set(key,geometry);
 return geometry;
}

export function prepareRival(body,wheels){
 const panes=body.children.filter(m=>m.userData.generatedGlass);
 if(panes.length&&panes.every(m=>m.geometry.userData.glassGrid)){
  const glass=panes[0];
  glass.geometry=glassGeometry(panes);
  glass.name='Rival windows';
  body.remove(...panes.slice(1));
 }
 const parts=body.children.filter(m=>m.isMesh&&m.castShadow);
 for(const mesh of parts)mesh.geometry=rivalGeometry(mesh.geometry);
 for(const wheel of wheels)wheel.traverse(m=>{if(m.isMesh)m.geometry=rivalGeometry(m.geometry);});
 if(!parts.length||parts.some(m=>Array.isArray(m.material)||m.material.transparent||m.material.alphaTest))return null;
 const geometry=shadowGeometry(parts),original=parts.map(m=>m.geometry);
 if(!lowCasters.has(geometry))lowCasters.set(geometry,indexedCopy(simplifyBody(geometry)));
 const low=lowCasters.get(geometry);
 return {geometry,low,parts,eligible(){
  return body.visible&&parts.every((m,i)=>m.visible&&m.castShadow&&m.geometry===original[i]&&m.material.visible);
 }};
}
