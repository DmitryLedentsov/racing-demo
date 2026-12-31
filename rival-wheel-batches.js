import * as T from 'three';

// Temporary vehicle batches. Damage and simulation always own the real meshes.
// Layer 4 is private to the directional shadow camera, outside AA and AO.
export function createRivalWheelBatches(scene,nodeMaterials=false){
 const pool=new Map(),casters=new Map(),frustum=new T.Frustum(),vp=new T.Matrix4(),sphere=new T.Sphere();
 const depth=new T.MeshBasicMaterial({side:T.DoubleSide});
 depth.shadowSide=T.DoubleSide;
 const hidden=[],replaced=[];let stats={shadowNear:0,shadowFar:0,shadowTriangles:0};
 function allocate(previous,geometry,material,count){
  if(previous&&previous.instanceMatrix.count>=count)return previous;
  if(previous){scene.remove(previous);previous.dispose();}
  const mesh=new T.InstancedMesh(geometry,material,count);
  mesh.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
  mesh.frustumCulled=false;mesh.visible=false;
  scene.add(mesh);
  return mesh;
 }
 function render(views,draw,camera=null,light=null,temporalCars=false){
  const groups=new Map();stats={shadowNear:0,shadowFar:0,shadowTriangles:0};
  const shadows=light?.castShadow?light.shadow:null;
  const oldMask=shadows?.camera.layers.mask;
  try{
   if(camera&&!temporalCars){
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp,camera.coordinateSystem,camera.reversedDepth);
   }
   if(shadows){
    shadows.camera.layers.enable(4);
    shadows.updateMatrices(light);
   }
   const shadowFrustum=shadows?.getFrustum();
   for(const batch of casters.values())batch.count=0;
   for(const view of views){
    if(!view.root.visible)continue;
    if(scene.matrixWorldAutoUpdate)view.root.updateWorldMatrix(true,true);
    const body=view.shadowBody;
    if(shadows&&body?.eligible()){
     const useLow=shadows.mapSize.x<=512||camera&&view.root.position.distanceToSquared(camera.position)>14**2;
     const geometry=useLow?body.low??body.geometry:body.geometry;
     const batch=allocate(casters.get(geometry),geometry,depth,views.length);
     if(casters.get(geometry)!==batch){
      batch.count=0;batch.layers.set(4);batch.castShadow=true;
      casters.set(geometry,batch);
     }
     for(const m of body.parts){m.castShadow=false;replaced.push(m);}
     const matrix=view.parts.body.matrixWorld;
     if(shadowFrustum.intersectsSphere(sphere.copy(geometry.boundingSphere).applyMatrix4(matrix))){
      batch.setMatrixAt(batch.count++,matrix);stats[useLow?'shadowFar':'shadowNear']++;stats.shadowTriangles+=(geometry.index?.count??geometry.attributes.position.count)/3;
     }
    }
    // A temporal velocity pass needs the previous transform of each wheel.
    if(temporalCars)continue;
    for(const pivot of view.parts.wheels)pivot.traverseVisible(mesh=>{
     const m=mesh.material;
     if(!mesh.isMesh||!mesh.userData.batchRivalWheel||Array.isArray(m)||m.transparent||!m.depthWrite||!m.visible||mesh.matrixWorld.determinant()<=0)return;
     // Keep the visible wheels at the front of the buffer. Off-camera wheels
     // may still cast a shadow, but never need the PBR pass or the AO mask.
     const visible=!camera||mesh.intersectsFrustum(frustum);
     const casts=mesh.castShadow&&(!light||shadows&&mesh.intersectsFrustum(shadowFrustum));
     hidden.push(mesh);mesh.visible=false;
     if(!visible&&!casts)return;
     const key=[mesh.geometry.id,m.id,mesh.layers.mask,mesh.castShadow,mesh.receiveShadow,mesh.renderOrder].join(':');
     let group=groups.get(key);
     if(!group){group={visible:[],extra:[]};groups.set(key,group);}
     (visible?group.visible:group.extra).push(mesh);
    });
   }
   for(const batch of casters.values())if(batch.count){
    batch.visible=true;batch.instanceMatrix.needsUpdate=true;
   }
   for(const [key,{visible,extra}] of groups){
    const first=visible[0]??extra[0];
    const batch=allocate(pool.get(key),first.geometry,first.material,Math.max(views.length,visible.length+extra.length));
    if(batch!==pool.get(key)){
     batch.userData.rivalWheelBatch=true;
     batch.layers.mask=first.layers.mask;batch.castShadow=first.castShadow;
     batch.receiveShadow=first.receiveShadow;batch.renderOrder=first.renderOrder;
     // WebGPU renders shadows through renderObject (including this hook).
     // WebGL issues a direct shadow draw with the restored full count.
     batch.onBeforeRender=(_renderer,_scene,eye)=>{
      batch.count=eye&&eye.layers.isEnabled(4)?batch.userData.totalCount:batch.userData.cameraCount;
     };
     batch.onAfterRender=()=>{batch.count=batch.userData.totalCount;};
     pool.set(key,batch);
    }
    let count=0;
    for(const m of visible)batch.setMatrixAt(count++,m.matrixWorld);
    for(const m of extra)batch.setMatrixAt(count++,m.matrixWorld);
    batch.userData.cameraCount=visible.length;
    batch.count=batch.userData.totalCount=count;
    batch.visible=true;batch.instanceMatrix.needsUpdate=true;
   }
   return draw();
  }finally{
   if(shadows)shadows.camera.layers.mask=oldMask;
   for(const mesh of replaced)mesh.castShadow=true;
   for(const mesh of hidden)mesh.visible=true;
   hidden.length=replaced.length=0;
   for(const batch of pool.values())batch.visible=false;
   for(const batch of casters.values())batch.visible=false;
  }
 }
 return {get stats(){return {...stats};},render,dispose(){
  for(const batches of [pool,casters]){
   for(const batch of batches.values()){scene.remove(batch);batch.dispose();}
   batches.clear();
  }
  depth.dispose();
 }};
}
