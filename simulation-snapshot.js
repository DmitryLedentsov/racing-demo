// Versioned numeric snapshot, independent of Three.js and Rapier objects.
export const VERSION=2;
export const BODY_FIELDS=['id','active','px','py','pz','qx','qy','qz','qw','vx','vy','vz','ax','ay','az','speed','rpm','gear','throttle','steer','impact','longitudinalAccel','structuralDamage','disabled','gas','reverse','inputSteer','hand','lamp0','lamp1','lamp2','lamp3','prevX','prevY','prevZ','prevQx','prevQy','prevQz','prevQw'];
export const WHEEL_FIELDS=['length','rotation','angle','omega','load','slip','wear','detached','contact','px','py','pz','bump','launchSmoke','rutDepth','previousLength','previousRotation'];
export const STRIDE=BODY_FIELDS.length+16+4*WHEEL_FIELDS.length;
export const DEBRIS_STRIDE=8;
const xyz=v=>[v.x,v.y,v.z],xyzw=v=>[v.x,v.y,v.z,v.w];
// Capture on demand after a tick or reset. Float64 preserves interpolation endpoints.
export function captureSnapshot(race,tick,buffer){
 const entries=race.entries,debris=race.damage.debrisPoses(),state=race.state;
 const bytes=(entries.length*STRIDE+debris.length*DEBRIS_STRIDE)*8;
 buffer??=new ArrayBuffer(bytes);
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength!==bytes)throw new RangeError('Snapshot buffer size mismatch');
 const data=new Float64Array(buffer);let offset=0;
 for(const e of entries){
  const v=e.vehicle,c=v.current,p=v.previous,input=e.input;
  if(v.wheels.length!==4)throw new RangeError('Snapshot requires four wheels');
  data.set([e.id,+e.active,...xyz(c.p),...xyzw(c.q),...xyz(v.body.linvel()),...xyz(v.body.angvel()),v.speed,v.rpm,v.gear,v.throttle,v.steer,v.impact??0,v.longitudinalAccel??0,v.structuralDamage??0,+v.disabled,input.gas,input.reverse,input.steer,+input.hand,...xyzw(v.lampHealth),...xyz(p.p),...xyzw(p.q),...v.scars.flatMap(xyzw)],offset);
  offset+=BODY_FIELDS.length+16;
  for(let i=0;i<4;i++){
   const w=v.wheels[i];data.set([c.lengths[i],c.rotations[i],w.angle,w.omega,w.load,w.slip,w.wear??0,+!!w.detached,+!!w.contact,...xyz(w.point),w.bump??0,w.launchSmoke??0,w.rutDepth??0,p.lengths[i],p.rotations[i]],offset);offset+=WHEEL_FIELDS.length;
  }
 }
 for(const d of debris){data.set([d.id,...d.p,...d.q],offset);offset+=DEBRIS_STRIDE;}
 const {positions,...meta}=state;
 return {version:VERSION,tick,vehicleCount:entries.length,debrisCount:debris.length,buffer,race:structuredClone({...meta,streamFocus:race.streamFocus,countdown:race.countdown,reason:race.reason,damageMode:race.damage.mode,damageMultiplier:race.damage.multiplier,participants:positions.map(({p,speed,...rest})=>rest)}),mounts:entries.map(e=>e.vehicle.wheels.map(w=>xyz(w.mount??{x:0,y:0,z:0}))),surfaces:entries.map(e=>e.vehicle.wheels.map(w=>w.groundSurface?{name:w.groundSurface.name,particle:w.groundSurface.particle,loose:!!w.groundSurface.loose}:null))};
}
export function snapshotViews(snapshot){
 const {version,vehicleCount,debrisCount,buffer}=snapshot;
 if(version!==VERSION||!Number.isSafeInteger(vehicleCount)||vehicleCount<0||!Number.isSafeInteger(debrisCount)||debrisCount<0||!(buffer instanceof ArrayBuffer)||buffer.byteLength!==(vehicleCount*STRIDE+debrisCount*DEBRIS_STRIDE)*8)throw new RangeError('Invalid snapshot layout');
 const vehicles=new Float64Array(buffer,0,vehicleCount*STRIDE);
 return {vehicles,debris:new Float64Array(buffer,vehicles.byteLength,debrisCount*DEBRIS_STRIDE)};
}
