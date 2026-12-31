import * as T from 'three';

const simplified=new WeakMap();

// The stock FBX is triangle soup with per-corner atlas UVs and hard normals.
// Collapse nearby positions together without welding texture or normal seams.
export function simplifyBody(geometry){
 if(simplified.has(geometry))return simplified.get(geometry);
 const p=geometry.attributes.position;
 if(geometry.groups.length||!p||Object.keys(geometry.morphAttributes).length||Object.values(geometry.attributes).some(a=>a.isInterleavedBufferAttribute))return geometry;
 if(geometry.index){
  const expanded=geometry.toNonIndexed(),low=simplifyBody(expanded);
  expanded.dispose();
  const result=low===expanded?geometry:low;
  simplified.set(geometry,result);return result;
 }
 if(p.count%3)return geometry;
 const bins=new Map(),vertices=[];
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
  const key=Math.round(x/.075)+','+Math.round(y/.05)+','+Math.round(z/.085);
  let v=bins.get(key);
  if(!v){v={x:0,y:0,z:0,n:0};bins.set(key,v);}
  v.x+=x;v.y+=y;v.z+=z;v.n++;
  vertices.push(v);
 }
 const keep=[];
 for(let i=0;i<p.count;i+=3){
  const a=vertices[i],b=vertices[i+1],c=vertices[i+2];
  if(a!==b&&b!==c&&a!==c)keep.push(i,i+1,i+2);
 }
 if(!keep.length||keep.length===p.count){simplified.set(geometry,geometry);return geometry;}
 const low=new T.BufferGeometry();
 for(const [name,attr] of Object.entries(geometry.attributes)){
  const size=attr.itemSize,data=new attr.array.constructor(keep.length*size);
  for(let i=0;i<keep.length;i++){
   const k=keep[i];
   if(name==='position'){
    const v=vertices[k];
    data[i*3]=v.x/v.n;data[i*3+1]=v.y/v.n;data[i*3+2]=v.z/v.n;
   }else{
    for(let j=0;j<size;j++)data[i*size+j]=attr.array[k*size+j];
   }
  }
  low.setAttribute(name,new T.BufferAttribute(data,size,attr.normalized));
 }
 low.computeBoundingSphere();
 simplified.set(geometry,low);
 return low;
}

// Keep the real body available for collision damage. Wheels, lights and
// their uniforms stay live at both distances, including detached wheels.
export function createRivalLOD(root,body,vehicle,options={}){
 const far=new T.Group(),wheelPairs=[];
 const triangleCount=g=>(g.index?.count??g.attributes.position.count)/3;
 function canReduce(mesh){return !Array.isArray(mesh.material)&&!mesh.material.transparent&&!mesh.material.alphaTest&&triangleCount(mesh.geometry)>400;}
 for(const mesh of body.children){
  if(!mesh.isMesh||/steering|column/i.test(mesh.name))continue;
  const proxy=mesh.clone();
  if(mesh.name==='Paint'||canReduce(mesh))proxy.geometry=simplifyBody(mesh.geometry);
  far.add(proxy);
 }
 for(const wheel of options.wheels??[]){
  const meshes=[];wheel.traverse(mesh=>{if(mesh.isMesh&&canReduce(mesh))meshes.push(mesh);});
  for(const mesh of meshes){
   const geometry=simplifyBody(mesh.geometry);
   if(geometry===mesh.geometry)continue;
   const proxy=mesh.clone();proxy.geometry=geometry;proxy.visible=false;
   mesh.parent.add(proxy);wheelPairs.push({mesh,proxy});
  }
 }
 root.add(far);far.visible=false;let distantWheels=false;
 function update(eye){
  const distance=root.position.distanceToSquared(eye),limit=far.visible?(options.near??58):(options.far??70);
  far.visible=distance>limit*limit&&vehicle.scars.every(s=>s.w===0);
  body.visible=!far.visible;
  const wheelLimit=distantWheels?32:40;
  distantWheels=distance>wheelLimit*wheelLimit;
  for(const {mesh,proxy} of wheelPairs){mesh.visible=!distantWheels;proxy.visible=distantWheels;}
 }
 update.group=far;
 Object.defineProperty(update,'state',{get(){return {body:far.visible?'far':'near',wheels:distantWheels&&wheelPairs.length?'far':'near',wheelProxies:wheelPairs.length};}});
 return update;
}
