import * as T from 'three';

// Pane labels are independent of FBX left/right naming conventions. Use
// chassis X for the side, and preserve the original ranges on batched rivals.
function pane(name,x,z){
 if(/windshield|glassF_window/i.test(name))return 'windshield';
 if(/rear glass|trunkdoor_glass|lexanR_glass/i.test(name))return 'backlight';
 const side=x<0?'-':'+';
 if(/front side|glass_(driver|passenger)|lexan[LR]F_glass/i.test(name))return side+'front';
 if(/rear side|AstiStradale89_Glass$|lexan[LR]R_glass/i.test(name))return side+'rear';
 if(/body_black_glass/i.test(name))return side+(z<-.6?'rear':'front');
 return null;
}
export function hitPane(local,inward,profile){
 if(Math.abs(inward.z)>=Math.abs(inward.x))return local.z>=0?'windshield':'backlight';
 const pillar=profile==='quattro'?-.60:profile==='delta'?-.34:0;
 return (local.x<0?'-':'+')+(local.z<pillar?'rear':'front');
}

// Use degenerate triangles so group offsets, shared vertices and UVs remain
// intact. Never modify the source geometry shared by another car or its LOD.
export function breakWindow(mesh,original,target,broken){
 const ranges=original.userData.panes;
 if(!ranges&&!pane(mesh.name,1,0))return false;
 if(!target)return true;
 const {index,attributes:{position:p}}=original;
 const at=i=>index?index.getX(i):i;
 const vertex=new T.Vector3();
 let dst;
 for(const {start,count,name} of ranges??[{start:0,count:index?.count??p.count,name:mesh.name}]){
  for(let i=start;i<start+count;i+=3){
   const a=at(i),b=at(i+1),c=at(i+2);
   const x=(p.getX(a)+p.getX(b)+p.getX(c))/3,z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
   if(pane(name,x,z)!==target)continue;
   if(mesh.geometry===original){
    const g=original.clone();
    if(!index)g.setIndex(Array.from({length:p.count},(_,j)=>j));
    mesh.geometry=g;
   }
   dst=mesh.geometry.index;
   if(broken&&dst.getX(i+1)!==a){
    for(const j of [a,b,c])broken.expandByPoint(vertex.fromBufferAttribute(p,j));
   }
   dst.setX(i+1,a);dst.setX(i+2,a);
  }
 }
 if(dst)dst.needsUpdate=true;
 return true;
}

// A small, shared visual pool. Shards do not create Rapier bodies or contacts.
export function createGlassShards(scene,nodeMaterials=false){
 const slots=Array.from({length:96},()=>({life:0,p:new T.Vector3(),v:new T.Vector3()}));
 const dummy=new T.Object3D();
 let batch,cursor=0;
 function burst(id,body,box,velocity){
  if(!batch){
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.Float32BufferAttribute([-.52,0,0,.4,-.23,0,.22,.71,0],3));
   const material=new T.MeshBasicMaterial({color:0xbce7ff,transparent:true,opacity:.73,side:T.DoubleSide,depthWrite:false});
   batch=new T.InstancedMesh(g,material,slots.length);
   batch.frustumCulled=false;batch.count=0;
   batch.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
  }
  if(!batch.parent)scene.add(batch);
  const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
  body.updateWorldMatrix(true,false);
  for(let i=0;i<24;i++){
   const s=slots[cursor++%slots.length];
   s.id=id;s.life=.23+Math.random()*.32;s.size=.02+.055*Math.random();
   s.p.copy(center).lerp(dummy.position.random().multiply(size).add(box.min),.82).applyMatrix4(body.matrixWorld);
   s.v.set(Math.random()*6-3,Math.random()*3,Math.random()*6-3);
   if(velocity)s.v.add(velocity);
  }
 }
 function update(dt){
  if(!batch?.parent)return;
  let n=0;
  for(const s of slots){
   if(s.life<=0||(s.life-=dt)<=0)continue;
   s.v.y-=9.81*dt;s.p.addScaledVector(s.v,dt);
   dummy.position.copy(s.p);dummy.scale.setScalar(s.size*Math.min(1,s.life*9));
   dummy.rotation.set(18*s.life,29*s.life,n);dummy.updateMatrix();
   batch.setMatrixAt(n++,dummy.matrix);
  }
  batch.count=n;batch.instanceMatrix.needsUpdate=true;
  if(!n)scene.remove(batch);
 }
 return {burst,update,clear(id){for(const s of slots)if(s.id===id)s.life=0;update(0);}};
}
