import {retireRenderObject} from './render-retirement.js';
import {hitPane,breakWindow,createGlassShards} from './window-damage.js?v=wgperf1';
import {nodeScratches} from './car-node-materials.js?v=drive3';
import * as T from 'three';
import {createDamagePhysics} from './damage-physics.js?v=physics-audit1';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const clamp=T.MathUtils.clamp;

// FBX import bakes every body part into chassis coordinates. Always evaluate
// the falloff at the original position so duplicated seam vertices stay joined.
function dent(original,geometry,point,inward,radius,depth,limit){
 const base=original.attributes.position,pos=geometry.attributes.position;
 const p=V(),delta=V(),offset=V(),normal=V(),gradient=V();
 const normals=geometry.attributes.normal;
 for(let i=0;i<base.count;i++){
  p.fromBufferAttribute(base,i);
  delta.copy(p).sub(point);
  const a=1-delta.lengthSq()/(radius*radius);
  if(a<=0)continue;
  offset.fromBufferAttribute(pos,i).sub(p);
  const d=depth*a*a;
  const before=offset.dot(inward);
  const maxOffset=Math.max(limit,offset.length());
  offset.addScaledVector(inward,d).clampLength(0,maxOffset);
  p.add(offset);pos.setXYZ(i,p.x,p.y,p.z);
  // Bend the authored smooth normals with the same displacement field.
  // Recomputing face normals on the non-indexed FBX would flatten the paint.
  if(normals){
   normal.fromBufferAttribute(normals,i);
   gradient.copy(delta).multiplyScalar(-4*(offset.dot(inward)-before)/(radius*radius*a));
   normal.addScaledVector(gradient,-normal.dot(inward)/Math.max(.35,1+gradient.dot(inward))).normalize();
   normals.setXYZ(i,normal.x,normal.y,normal.z);
  }
 }
 pos.needsUpdate=true;
 if(normals)normals.needsUpdate=true;
 geometry.computeBoundingBox();geometry.computeBoundingSphere();
}

// Local-space paint abrasion follows the car under both lighting presets.
// Bound shader work to the last four impacts. Older dents remain in the mesh.
export function scratchMaterial(material,vehicle){
 if(material.isNodeMaterial){nodeScratches(material,vehicle);return material;}
 const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
 const probe={disabled:false};material.userData.probeScars=probe;
 const enabled={get value(){return !probe.disabled;}};
 material.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  shader.uniforms.scars={value:vehicle.scars};shader.uniforms.probeDamageEnabled=enabled;
  shader.vertexShader='varying vec3 scarPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nscarPos=position;');
  shader.fragmentShader='varying vec3 scarPos; uniform vec4 scars[4]; uniform bool probeDamageEnabled;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   if(probeDamageEnabled&&scars[0].w>0.){
    float wear=0.;
    for(int i=0;i<4;i++){
     vec3 d=scarPos-scars[i].xyz;
     wear=max(wear,clamp((scars[i].w-length(d))*3.5,0.,1.));
    }
    if(wear>0.){
     float along=scarPos.x+scarPos.z;
     float lines=scarPos.y*112.+along*5.+sin(along*19.)*.24;
     float flake=fract(sin(dot(floor(scarPos*80.),vec3(19.2,81.7,43.6)))*4021.);
     float cut=smoothstep(.55,1.,sin(lines)*.7+sin(lines*1.63)*.25+flake*.35);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.052,.045,.04),wear*.62);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.48,.43,.38),wear*cut);
    }
   }
  `);
 };
 material.customProgramCacheKey=()=>key+'|scratches';
 return material;
}

// The adapter owns meshes; the physics core receives numeric geometry only.
export function createDamage(world,scene,entries,car,nodeMaterials=false){
 const views=entries.map(e=>e.view||car),vehicles=entries.map(e=>e.vehicle);
 const shards=createGlassShards(scene,nodeMaterials);
 const originals=new Map(),debris=new Map(),configs=new Map();
 function geometry(id){
  const parts=views[id].parts,old=configs.get(id);
  if(old?.parts===parts)return old.config;
  const config={lens:Array.from({length:4},(_,i)=>parts.lens?.[vehicles[id].wheels[i].front?'head':'tail'][i%2]?.toArray()||null),widths:parts.wheels.map(pivot=>clamp(pivot.children[0].children[0].geometry.boundingBox.getSize(V()).x*.5,.06,.22))};
  configs.set(id,{parts,config});return config;
 }
 function emit(event){
  const view=views[event.vehicleId],parts=view.parts;
  if(event.type==='dent'){
   const {radius,depth,limit,foldWeight,foldRadius}=event;
   const local=V().fromArray(event.local),inward=V().fromArray(event.inward),foldPoint=V().fromArray(event.foldPoint),foldDirection=V().fromArray(event.foldDirection);
   const broken=event.shatter?new T.Box3():null;
   const target=event.shatter?hitPane(local,inward,vehicles[event.vehicleId].profile):null;
   for(const mesh of parts.body.children){
    if(!mesh.isMesh||/steering|column/i.test(mesh.name))continue;
    const base=originals.get(mesh)||mesh.geometry;
    if(breakWindow(mesh,base,target,broken)){
     if(mesh.geometry!==base)originals.set(mesh,base);
     continue;
    }
    if(!base.boundingBox)base.computeBoundingBox();
    const direct=base.boundingBox.distanceToPoint(local)<=radius;
    const fold=foldWeight>0&&base.boundingBox.distanceToPoint(foldPoint)<=foldRadius;
    if(!direct&&!fold)continue;
    if(!originals.has(mesh)){originals.set(mesh,base);mesh.geometry=base.clone();}
    if(direct)dent(base,mesh.geometry,local,inward,radius,depth,limit);
    if(fold)dent(base,mesh.geometry,foldPoint,foldDirection,foldRadius,depth*foldWeight,limit);
   }
   if(broken&&!broken.isEmpty())shards.burst(event.vehicleId,parts.body,broken,event.velocity);
  }else if(event.type==='detach'){
   const pivot=parts.wheels[event.wheel],source=pivot.children[0].children[0],mesh=source.clone();
   mesh.visible=true;mesh.position.fromArray(event.p);mesh.quaternion.fromArray(event.q);scene.add(mesh);pivot.visible=false;
   // Defensive: duplicate detach events must not orphan the previous mesh.
   const old=debris.get(event.id);if(old)retireRenderObject(old.mesh);
   debris.set(event.id,{mesh,source});view.refreshContact();
  }else if(event.type==='remove'){
   const piece=debris.get(event.id);if(piece){retireRenderObject(piece.mesh);debris.delete(event.id);}
  }else if(event.type==='repair'){
   shards.clear(event.vehicleId);
   for(const [mesh,original] of originals){
    if(mesh.parent!==parts.body)continue;
    mesh.geometry.dispose();mesh.geometry=original;originals.delete(mesh);
   }
   if(event.missing)view.refreshContact();
   for(const pivot of parts.wheels){pivot.visible=true;pivot.rotation.z=0;}
   configs.delete(event.vehicleId);
  }
 }
 const physics=createDamagePhysics(world,vehicles,{geometry,emit});
 return {get mode(){return physics.mode;},get multiplier(){return physics.multiplier;},get looseCount(){return physics.looseCount;},
  geometry,emit,clearPresentation(){for(const {mesh} of debris.values())retireRenderObject(mesh);debris.clear();for(let id=0;id<views.length;id++)emit({type:'repair',vehicleId:id,missing:true});},repair:physics.repair,setMode:physics.setMode,setMultiplier:physics.setMultiplier,record:physics.record,step:physics.step,debrisPoses:physics.debrisPoses,
  update(poses=physics.debrisPoses(),dt=0){shards.update(dt);for(const {id,p,q} of poses){
   const piece=debris.get(id);if(!piece)continue;const {mesh,source}=piece;mesh.material=source.material;mesh.position.fromArray(p);mesh.quaternion.fromArray(q);
  }}
 };
}
