import * as T from 'three';
// Static body-space AO, six cosine-weighted rays as in Lighting Lab V6.
// A triangle BVH avoids scanning the full FBX for every ray.
function tree(tris){const box=new T.Box3();for(const t of tris)box.union(t.box);if(tris.length<=12)return {box,tris};const s=box.getSize(new T.Vector3()),axis=s.x>s.y&&s.x>s.z?'x':s.y>s.z?'y':'z';tris.sort((a,b)=>a.center[axis]-b.center[axis]);const mid=tris.length>>1;return {box,left:tree(tris.slice(0,mid)),right:tree(tris.slice(mid))};}
function nearest(node,ray,limit,hit){if(!ray.intersectBox(node.box,hit))return limit;if(node.tris){for(const t of node.tris){if(ray.intersectTriangle(t.a,t.b,t.c,false,hit)){const d=hit.distanceTo(ray.origin);if(d>.015&&d<limit)limit=d;}}return limit;}return nearest(node.right,ray,nearest(node.left,ray,limit,hit),hit);}
const yieldFrame=()=>new Promise(r=>setTimeout(r,0));
function key(mesh){let h=2166136261;const g=mesh.geometry;for(const attr of [g.attributes.position,g.attributes.normal,g.index])if(attr)for(const x of attr.array){h=Math.imul(h^Math.round(x*100000),16777619);}return (h>>>0).toString(16);}
export async function bakeBodyAO(body,progress=()=>{}){
 const meshes=[];body.traverse(m=>{if(m.isMesh&&m.geometry.attributes.normal&&![m.material].flat().some(x=>x.transparent))meshes.push(m);});
 const signature=meshes.map(key).join('-'),pending=[];
 for(const [i,m] of meshes.entries()){const g=m.geometry,n=g.attributes.position.count,k=`nightshift-ao-v1-${signature}-${i}`;let data;try{const s=localStorage.getItem(k);if(s){const b=atob(s);if(b.length===n)data=Uint8Array.from(b,c=>c.charCodeAt(0));}}catch{}if(data)g.setAttribute('bakedAO',new T.BufferAttribute(data,1,true));else pending.push({m,k});}
 if(!pending.length)return;
 body.updateMatrixWorld(true);const inv=body.matrixWorld.clone().invert(),tris=[];
 for(const m of meshes){const g=m.geometry,p=g.attributes.position,mat=inv.clone().multiply(m.matrixWorld),idx=g.index;for(let i=0;i<(idx?idx.count:p.count);i+=3){const v=j=>new T.Vector3().fromBufferAttribute(p,idx?idx.getX(i+j):i+j).applyMatrix4(mat);const a=v(0),b=v(1),c=v(2),box=new T.Box3().setFromPoints([a,b,c]);tris.push({a,b,c,box,center:box.getCenter(new T.Vector3())});}}
 if(!tris.length)return;const bvh=tree(tris),ray=new T.Ray(),hit=new T.Vector3(),p=new T.Vector3(),n=new T.Vector3(),t=new T.Vector3(),b=new T.Vector3(),up=new T.Vector3(0,1,0),x=new T.Vector3(1,0,0),cache=new Map();
 for(const [j,{m,k}] of pending.entries()){const g=m.geometry,pos=g.attributes.position,norm=g.attributes.normal,mat=inv.clone().multiply(m.matrixWorld),nm=new T.Matrix3().getNormalMatrix(mat),data=new Uint8Array(pos.count);
 for(let i=0;i<pos.count;i++){p.fromBufferAttribute(pos,i).applyMatrix4(mat);n.fromBufferAttribute(norm,i).applyNormalMatrix(nm);const id=[p.x,p.y,p.z,n.x,n.y,n.z].map(v=>Math.round(v*40)).join(',');let value=cache.get(id);if(value===undefined){t.crossVectors(n,Math.abs(n.y)>.9?x:up).normalize();b.crossVectors(n,t);ray.origin.copy(p).addScaledVector(n,.012);let occ=0;for(let s=0;s<6;s++){const a=s*2.39996323,z=Math.sqrt((s+.5)/6),r=Math.sqrt(1-z*z);ray.direction.copy(n).multiplyScalar(z).addScaledVector(t,r*Math.cos(a)).addScaledVector(b,r*Math.sin(a)).normalize();occ+=1-nearest(bvh,ray,.35,hit)/.35;}value=Math.round(255*(1-.7*occ/6));cache.set(id,value);}data[i]=value;if(i%500===0){progress(`Baking AO ${j+1}/${pending.length}: ${Math.round(i/pos.count*100)}%`);await yieldFrame();}}
 g.setAttribute('bakedAO',new T.BufferAttribute(data,1,true));try{let s='';for(let i=0;i<data.length;i+=8192)s+=String.fromCharCode(...data.subarray(i,i+8192));localStorage.setItem(k,btoa(s));}catch(e){console.warn('AO cache unavailable',e);}}
}
