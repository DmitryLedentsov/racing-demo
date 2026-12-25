import * as T from 'three';
import R from 'rapier';

const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const clamp=T.MathUtils.clamp;
const X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1);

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
 const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  shader.uniforms.scars={value:vehicle.scars};
  shader.vertexShader='varying vec3 scarPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nscarPos=position;');
  shader.fragmentShader='varying vec3 scarPos; uniform vec4 scars[4];\n'+shader.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   if(scars[0].w>0.){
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

function looseWheel(world,scene,vehicle,w,pivot){
 const source=pivot.children[0].children[0],mesh=source.clone();
 const q=new T.Quaternion().copy(vehicle.body.rotation());
 const rotation=q.clone().multiply(new T.Quaternion().setFromAxisAngle(Y,w.angle))
  .multiply(new T.Quaternion().setFromAxisAngle(Z,Math.sign(w.mount.x)*.1))
  .multiply(new T.Quaternion().setFromAxisAngle(X,w.rotation));
 const axle=X.clone().applyQuaternion(rotation);
 const side=Math.sign(w.mount.x)||1,r=vehicle.radius;
 const width=clamp(source.geometry.boundingBox.getSize(V()).x*.5,.06,.22);
 // Clear the chassis collider before enabling contact with it.
 const centre=w.mount.clone();
 centre.x=side*Math.max(Math.abs(centre.x),vehicle.originalBodyExtent.x+width+.11);
 centre.y-=w.length;
 centre.applyQuaternion(q).add(vehicle.body.translation());
 if(w.contact)centre.y=Math.max(centre.y,w.point.y+r+.025);
 const velocity=V().copy(vehicle.body.velocityAtPoint(centre)).addScaledVector(X.clone().applyQuaternion(q),side*2.6);
 velocity.y+=1.35;
 const spin=V().copy(vehicle.body.angvel()).addScaledVector(axle,clamp(w.omega,-95,95));
 const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(centre.x,centre.y,centre.z)
  .setRotation(rotation).setLinvel(velocity.x,velocity.y,velocity.z).setAngvel(spin)
  .setAngularDamping(.22).setLinearDamping(.08).setCcdEnabled(true));
 // Rapier cylinders point along Y. The FBX axle is local X.
 world.createCollider(R.ColliderDesc.cylinder(width,r).setRotation(new T.Quaternion().setFromAxisAngle(Z,-Math.PI/2))
  .setMass(19).setFriction(.87).setRestitution(.34),body);
 mesh.position.copy(centre);mesh.quaternion.copy(rotation);
 scene.add(mesh);
 pivot.visible=false;
 Object.assign(w,{detached:true,contact:false,load:0,compression:0,omega:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0});
 return {vehicle,body,mesh,source,life:15};
}

export function createDamage(world,scene,entries,car){
 const views=new Map(entries.map(e=>[e.vehicle,e.view||car]));
 const originals=new Map(),debris=[],pending=[];
 let mode='off',multiplier=1;
 function remove(i){
  const piece=debris[i];
  scene.remove(piece.mesh);world.removeRigidBody(piece.body);
  debris.splice(i,1);
 }
 function repair(only=null){
  pending.length=0;
  for(let i=debris.length-1;i>=0;i--)if(!only||debris[i].vehicle===only)remove(i);
  for(const [mesh,original] of originals){
   if(only&&mesh.parent!==views.get(only).parts.body)continue;
   mesh.geometry.dispose();mesh.geometry=original;originals.delete(mesh);
  }
  for(const [vehicle,view] of views){
   if(only&&vehicle!==only)continue;
   const missing=vehicle.wheels.some(w=>w.detached);
   vehicle.clearDamage();
   if(missing)view.refreshContact();
   for(const pivot of view.parts.wheels){pivot.visible=true;pivot.rotation.z=0;}
  }
 }
 function hit(vehicle,point,normal,impulse){
  const speed=impulse/vehicle.mass;
  if(speed<1.6/Math.sqrt(multiplier))return;
  const strength=clamp((speed-1.6)/8,0,1);
  const inv=new T.Quaternion().copy(vehicle.body.rotation()).invert();
  const local=point.clone().sub(vehicle.body.translation()).applyQuaternion(inv);
  const inward=normal.clone().applyQuaternion(inv).normalize();
  if(inward.dot(local)>0)inward.negate();
  // Accumulate structural damage independently of the cosmetic dent cap.
  // Use uncapped impact speed so a catastrophic hit can disable the car.
  if(mode==='full'){
   const severity=Math.max(0,speed-1.6)/18;
   vehicle.structuralDamage=Math.min(1,vehicle.structuralDamage+severity*severity*multiplier);
  }
  const parts=views.get(vehicle).parts;
  // Scale damage after normalizing the impulse so even hard hits can
  // get stronger. Keep the vehicle mass unchanged.
  const limit=clamp(.39*multiplier,.39,.72);
  const radius=(.68+strength*.64)*clamp(Math.pow(multiplier,.25),.8,1.35);
  const depth=(.038+strength*.185)*multiplier;
  // End-on impacts compress the overhang and buckle its upper skin. The
  // collider contact is usually at bumper height, below the hood/deck lid.
  // Use one chassis-space field for all meshes (including separate trim),
  // rather than moving named panels and opening cracks along their seams.
  const extent=vehicle.originalBodyExtent;
  if(mode==='full')vehicle.crushBody(local,inward,depth,limit);
  const end=Math.sign(local.z)||1;
  const longitudinal=Math.abs(inward.z);
  const foldWeight=T.MathUtils.smoothstep(longitudinal,.45,.85)*
   T.MathUtils.smoothstep(Math.abs(local.z)/extent.z,.65,.95)*strength;
  const foldPoint=local.clone().add(V(0,.48,-end*.55));
  const foldDirection=V(inward.x*.25,.85,-end*.52).normalize();
  const foldRadius=radius*1.12;
  for(const mesh of parts.body.children){
   if(!mesh.isMesh||/steering|column/i.test(mesh.name))continue;
   const base=originals.get(mesh)||mesh.geometry;
   if(!base.boundingBox)base.computeBoundingBox();
   const direct=base.boundingBox.distanceToPoint(local)<=radius;
   const fold=foldWeight>0&&base.boundingBox.distanceToPoint(foldPoint)<=foldRadius;
   if(!direct&&!fold)continue;
   if(!originals.has(mesh)){originals.set(mesh,base);mesh.geometry=base.clone();}
   if(direct)dent(base,mesh.geometry,local,inward,radius,depth,limit);
   if(fold)dent(base,mesh.geometry,foldPoint,foldDirection,foldRadius,depth*foldWeight,limit);
  }
  const mark=vehicle.scars.pop();
  mark.set(local.x,local.y,local.z,Math.min(1.1,(.39+strength*.34)*Math.sqrt(multiplier)));vehicle.scars.unshift(mark);
  for(let i=0;i<4;i++){
   const w=vehicle.wheels[i],side=Math.sign(w.mount.x),end=w.front?1:-1;
   const lens=parts.lens?.[w.front?'head':'tail'][i%2]||V(side*extent.x*.8,.12,end*extent.z);
   if(local.distanceTo(lens)<.72+strength*.23){
    const value=vehicle.lampHealth.getComponent(i);
    vehicle.lampHealth.setComponent(i,Math.max(0,value-(.28+strength*.94)*multiplier));
   }
   if(mode!=='full'||w.detached)continue;
   const distance=Math.hypot(w.mount.x-local.x,w.mount.z-local.z);
   const proximity=1-T.MathUtils.smoothstep(distance,.48,2.0);
   if(!proximity)continue;
   w.wear=Math.min(1,w.wear+(.055+.56*strength)*proximity*multiplier);
   if(w.wear>=1){
    debris.push(looseWheel(world,scene,vehicle,w,parts.wheels[i]));
    views.get(vehicle).refreshContact();
   }
  }
 }
 return {
  get mode(){return mode;},get looseCount(){return debris.length;},
  repair,
  get multiplier(){return multiplier;},
  setMultiplier(value){
   if(!Number.isFinite(value)||value<.5||value>4)throw new RangeError('Damage must be between 0.5 and 4');
   multiplier=value;
  },
  setMode(next){
   if(!['off','visual','full'].includes(next))throw new RangeError('Unknown damage mode');
   if(mode!==next){repair();mode=next;}
  },
  // Rapier borrows the contact graph during scanning. Only create rigid
  // bodies once all contact callbacks have returned.
  record(event){if(mode!=='off')pending.push(event);},
  step(dt){
   for(const {a,b,point,normal,impulse} of pending){
    hit(a,point,normal,impulse);
    if(b)hit(b,point,normal,impulse);
   }
   pending.length=0;
   for(let i=debris.length-1;i>=0;i--){
    if((debris[i].life-=dt)<=0||debris[i].body.translation().y< -40)remove(i);
   }
  },
  update(){
   for(const {mesh,source,body} of debris){
    mesh.material=source.material;
    mesh.position.copy(body.translation());mesh.quaternion.copy(body.rotation());
   }
  }
 };
}
