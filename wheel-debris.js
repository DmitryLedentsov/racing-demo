import * as T from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
const MAX=144;
const dimension={gravel:[.014,.052],dirt:[.012,.044],mud:[.025,.075],snow:[.018,.065],rubber:[.004,.014],grass:[.009,.032]};
export function createWheelDebris(scene,track,nodeMaterials){
 const pool=Array.from({length:MAX},()=>({p:new T.Vector3(),v:new T.Vector3(),rot:new T.Vector3(),spin:new T.Vector3(),color:new T.Color(),floor:0,size:0,life:0,variant:0,kind:'gravel',bounce:0}));
 const batches=[],dummy=new T.Object3D(),tint=new T.Color(),air=new T.Vector3();let count=0,limit=0,ready=false,maxDistance=0;
 const root=new URL('./assets/vfx/',import.meta.url),loader=new T.TextureLoader();
 Promise.all([fetch(new URL('particle-rocks.bin?v=photo1',root)).then(r=>{if(!r.ok)throw Error('Missing debris geometry');return r.arrayBuffer();}),...['particle-rocks-color.webp','particle-rocks-normal.webp'].map(name=>loader.loadAsync(new URL(name+'?v=photo1',root).href))]).then(([bytes,map,normalMap])=>{
  map.colorSpace=T.SRGBColorSpace;map.flipY=normalMap.flipY=false;map.needsUpdate=normalMap.needsUpdate=true;
  const Mat=nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial,material=new Mat({map,normalMap,normalScale:new T.Vector2(.7,.7),roughness:.91,metalness:0});
  const header=new DataView(bytes);let offset=4;const parts=header.getUint32(0,true);
  for(let i=0;i<parts;i++){
   const vertices=header.getUint32(offset,true),indices=header.getUint32(offset+4,true);offset+=8;
   const g=new T.BufferGeometry(),v=new T.InterleavedBuffer(new Float32Array(bytes,offset,vertices*8),8);offset+=vertices*32;
   g.setAttribute('position',new T.InterleavedBufferAttribute(v,3,0));g.setAttribute('normal',new T.InterleavedBufferAttribute(v,3,3));g.setAttribute('uv',new T.InterleavedBufferAttribute(v,2,6));
   g.setIndex(new T.BufferAttribute(Uint16Array.from(new Uint32Array(bytes,offset,indices)),1));offset+=indices*4;g.computeBoundingSphere();
   const mesh=new T.InstancedMesh(g,material,MAX);mesh.name='Scanned wheel debris '+i;mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;mesh.layers.set(2);mesh.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);scene.add(mesh);batches.push(mesh);
  }ready=batches.length>0;
 }).catch(error=>console.warn('Wheel debris scans unavailable',error));
 function setQuality(budget){limit=budget.solids;count=Math.min(count,limit);maxDistance=budget.solids<=16?15:budget.solids<=40?24:budget.solids<=96?45:65;if(!limit)clear();}
 function clear(){count=0;for(const b of batches){b.count=0;b.visible=false;}}
 function emit(w,velocity,kind,color,playerPosition){
  if(!ready||count>=limit||!dimension[kind])return false;
  const distance=playerPosition?Math.hypot(w.point.x-playerPosition.x,w.point.z-playerPosition.z):0;if(distance>maxDistance)return false;
  const d=pool[count++],speed=Math.hypot(velocity.x,velocity.z),slip=Math.min(1,Math.abs(w.slip??0)),side=Math.sign(w.mount?.x||1),dx=speed>.1?velocity.x/speed:0,dz=speed>.1?velocity.z/speed:1;
  const kick=Math.min(11,.7+speed*.17+slip*3),[lo,hi]=dimension[kind];d.size=lo+Math.random()*(hi-lo);d.kind=kind;
  d.variant=Math.floor(Math.random()*(distance<14&&limit>=96?batches.length:Math.min(3,batches.length)));
  d.p.set(w.point.x+dz*side*.07+(Math.random()-.5)*.13,w.point.y+.035+d.size*.5,w.point.z-dx*side*.07+(Math.random()-.5)*.13);
  d.floor=w.point.y;d.v.set(-dx*kick+dz*side*kick*.36+(Math.random()-.5)*1.7,.7+Math.random()*kick*.56,-dz*kick-dx*side*kick*.36+(Math.random()-.5)*1.7);
  d.rot.set(Math.random()*6.28,Math.random()*6.28,Math.random()*6.28);d.spin.set((Math.random()-.5)*22,(Math.random()-.5)*18,(Math.random()-.5)*22);
  d.life=kind==='snow'?.55+Math.random()*.42:1.05+Math.random()*.65;d.bounce=0;
  const materialShade=kind==='mud'?.44:kind==='rubber'?.60:kind==='snow'?.90:kind==='grass'?.64:.69;
  d.color.copy(color).multiplyScalar(materialShade*(.8+Math.random()*.35)/.29);return true;
 }
 function remove(i){const temp=pool[i];pool[i]=pool[--count];pool[count]=temp;}
 function update(dt){
  if(!ready)return;for(const b of batches)b.count=0;
  for(let i=0;i<count;i++){
   const d=pool[i];d.life-=dt;if(d.life<=0){remove(i--);continue;}
   d.v.y-=9.81*dt;
   if(track.air?.enabled){track.air.sample(d.p.x,d.p.y,d.p.z,air);d.v.lerp(air,1-Math.exp(-dt*(d.kind==='snow'?1.9:d.kind==='mud'?.26:.10)));}
   d.p.addScaledVector(d.v,dt);d.rot.addScaledVector(d.spin,dt);
   d.floor=track.height(d.p.x,d.p.z);const y=d.floor+d.size*.45;
    if(d.p.y<y){d.bounce++;if(d.bounce>2||d.kind==='mud'||d.kind==='snow'||Math.abs(d.v.y)<.65){remove(i--);continue;}d.p.y=y;d.v.y=Math.abs(d.v.y)*.39;d.v.x*=.58;d.v.z*=.58;d.spin.multiplyScalar(.66);}
   const mesh=batches[d.variant],slot=mesh.count++;dummy.position.copy(d.p);dummy.rotation.set(d.rot.x,d.rot.y,d.rot.z);const shrink=d.kind==='snow'?Math.min(1,d.life*5):1;dummy.scale.setScalar(d.size*shrink);dummy.updateMatrix();mesh.setMatrixAt(slot,dummy.matrix);mesh.setColorAt(slot,tint.copy(d.color));
  }
  for(const mesh of batches){mesh.visible=mesh.count>0;if(!mesh.count)continue;mesh.instanceMatrix.clearUpdateRanges();mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor){mesh.instanceColor.clearUpdateRanges();mesh.instanceColor.addUpdateRange(0,mesh.count*3);mesh.instanceColor.needsUpdate=true;}}
 }
 return {emit,update,setQuality,clear,get count(){return count;},get ready(){return ready;},get capacity(){return limit;}};
}
