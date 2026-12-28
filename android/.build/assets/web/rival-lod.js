import * as T from 'three';

const simplified=new WeakMap();

// The stock FBX is triangle soup with per-corner atlas UVs and hard normals.
// Collapse nearby positions together without welding texture or normal seams.
export function simplifyBody(geometry){
 if(simplified.has(geometry))return simplified.get(geometry);
 const p=geometry.attributes.position;
 if(geometry.groups.length||!p)return geometry;
 if(geometry.index){
  const low=simplifyBody(geometry.toNonIndexed());
  simplified.set(geometry,low);
  return low;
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
 if(!keep.length)return geometry;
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
export function createRivalLOD(root,body,vehicle){
 const far=new T.Group();
 for(const mesh of body.children){
  if(!mesh.isMesh||/steering|column/i.test(mesh.name))continue;
  const proxy=mesh.clone();
  if(mesh.name==='Paint')proxy.geometry=simplifyBody(mesh.geometry);
  far.add(proxy);
 }
 root.add(far);
 far.visible=false;
 function update(eye){
  const distance=root.position.distanceToSquared(eye);
  const limit=far.visible?58:70;
  far.visible=distance>limit*limit&&vehicle.scars[0].w===0;
  body.visible=!far.visible;
 }
 update.group=far;return update;
}
