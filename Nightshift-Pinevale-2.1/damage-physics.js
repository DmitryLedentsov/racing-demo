import {T,R} from './physics-dependencies.js';

const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const clamp=T.MathUtils.clamp;
const X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1);

function looseWheel(world,vehicle,w,width){
 const q=new T.Quaternion().copy(vehicle.body.rotation());
 const rotation=q.clone().multiply(new T.Quaternion().setFromAxisAngle(Y,w.angle))
  .multiply(new T.Quaternion().setFromAxisAngle(Z,Math.sign(w.mount.x)*.1))
  .multiply(new T.Quaternion().setFromAxisAngle(X,w.rotation));
 const axle=X.clone().applyQuaternion(rotation);
 const side=Math.sign(w.mount.x)||1,r=vehicle.radius;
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
 Object.assign(w,{detached:true,contact:false,load:0,compression:0,omega:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,groundSurface:null,rutDepth:0});
 return {vehicle,body,life:15};
}

export function createDamagePhysics(world,vehicles,{geometry,emit=()=>{}}){
 const ids=new Map(vehicles.map((v,i)=>[v,i]));
 const debris=[],pending=[];let nextDebris=0;
 const send=(vehicle,event)=>emit({vehicleId:ids.get(vehicle),...event});
 let mode='off',multiplier=1;
 function remove(i){
  const piece=debris[i];
  send(piece.vehicle,{type:"remove",id:piece.id});world.removeRigidBody(piece.body);
  debris.splice(i,1);
 }
 function repair(only=null){
  pending.length=0;
  for(let i=debris.length-1;i>=0;i--)if(!only||debris[i].vehicle===only)remove(i);
  for(const vehicle of vehicles){
   if(only&&vehicle!==only)continue;
   const missing=vehicle.wheels.some(w=>w.detached);
   vehicle.clearDamage();
   send(vehicle,{type:'repair',missing});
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
  const config=geometry(ids.get(vehicle));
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
  const shatter=speed*Math.sqrt(multiplier)>=7;
  const {x,y,z}=vehicle.body.linvel();
  send(vehicle,{type:'dent',shatter,velocity:shatter?{x,y,z}:null,local:local.toArray(),inward:inward.toArray(),radius,depth,limit,foldWeight,foldPoint:foldPoint.toArray(),foldDirection:foldDirection.toArray(),foldRadius});
  const mark=vehicle.scars.pop();
  mark.set(local.x,local.y,local.z,Math.min(1.1,(.39+strength*.34)*Math.sqrt(multiplier)));vehicle.scars.unshift(mark);
  for(let i=0;i<4;i++){
   const w=vehicle.wheels[i],side=Math.sign(w.mount.x),end=w.front?1:-1;
   const lens=config.lens[i]?V().fromArray(config.lens[i]):V(side*extent.x*.8,.12,end*extent.z);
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
    const piece=looseWheel(world,vehicle,w,config.widths[i]);
    piece.id=nextDebris++;debris.push(piece);
    const p=piece.body.translation(),q=piece.body.rotation();
    send(vehicle,{type:'detach',id:piece.id,wheel:i,p:[p.x,p.y,p.z],q:[q.x,q.y,q.z,q.w]});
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
  debrisPoses(){return debris.map(({id,body})=>{const p=body.translation(),q=body.rotation();return {id,p:[p.x,p.y,p.z],q:[q.x,q.y,q.z,q.w]};});}
 };
}
