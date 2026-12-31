import {airDrag} from './airflow.js';
import {vehicleSpecs,roadDrag} from './vehicle-specs.js?v=cars2';
import {T,R} from './physics-dependencies.js';
import {createCrushBounds,crushFace,crushBox} from './chassis-crush.js';
import {hullBounds,crushedHull} from './chassis-hull.js';
import {stepWheel} from './wheel-dynamics.js?v=mobile1';
import {prepareTire} from './tire-models.js?v=20261226surface2';
import {rutsFor,contactDepth} from './soft-ground.js';
import {rollingCoefficient} from './surface-physics.js?v=physics-audit1';
import {createTransmission,stepTransmission} from './transmission.js?v=cars2';
// Shared suspension and driver controls. The default engine tune means 100%.
export const defaults={spring:22500,damper:2650,grip:1.32,power:7600,steer:.83,tireModel:'brush',artificialWeightTransfer:false,weightShift:1.0,launch:1.0};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),clamp=T.MathUtils.clamp;
const approach=(a,b,dt,t)=>b+(a-b)*Math.exp(-dt/t);
export function steeringLimit(speed,wheelbase,lock=.83){const km=Math.abs(speed)*3.6;const curve=[[0,1],[25,1],[35,.94],[50,.76],[65,.53],[80,.31],[100,.12],[130,.055],[170,.038]];for(let i=1;i<curve.length;i++)if(km<=curve[i][0])return lock*T.MathUtils.lerp(curve[i-1][1],curve[i][1],(km-curve[i-1][0])/(curve[i][0]-curve[i-1][0]));return lock*.038;}
export class Vehicle{
 constructor(world,track){
  this.world=world;this.track=track;this.tune={...defaults};this.radius=.34;this.rest=.48;this.mass=1280;this.steer=0;this.throttle=0;this.gear=1;this.rpm=900;
  // Decouple chassis collision shape from sprung mass/inertia. Lower center of mass
  // and a realistic roll moment, rather than the very thin box's tiny inertia.
  this.body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,2,0).setLinearDamping(.025).setAngularDamping(.14).setCcdEnabled(true).setAdditionalSolverIterations(2).setCanSleep(false).setAdditionalMassProperties(this.mass,V(0,-.12,0),V(1950,2050,650),new T.Quaternion()));
  this.collider=world.createCollider(R.ColliderDesc.cuboid(.82,.31,1.91).setTranslation(0,.15,0).setDensity(0).setContactSkin(.005).setFriction(.46).setRestitution(.14),this.body);
  this.crushBounds=createCrushBounds(.82,.31,1.91);this.hull=null;this.hullInfo=null;this.bodyWidth=1.64;this.bodyLength=3.82;
  this.wheels=[[-.80,1.35],[.80,1.35],[-.80,-1.34],[.80,-1.34]].map(([x,z],i)=>({mount:V(x,.08,z),front:i<2,length:this.rest,prevLength:this.rest,load:0,omega:0,rotation:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,contact:false,point:V(),normal:V(0,1,0),angle:0,origin:V(),compression:0,velocity:V()}));
  this.tmp=Object.fromEntries(['linear','angular','up','forward','right','planar','air','aero','center','down','offset','fwd','side','longitudinal','lateral','impulse','pitchPoint','rollPoint'].map(k=>[k,V()]));
  this.suspensionRay=new R.Ray(this.wheels[0].origin,this.tmp.down);
  // Rural props are obstacles, not road surfaces. In particular a suspension
  // ray must never push a car away from a rival, detached wheel or fence top.
  // Chassis collisions with these objects remain handled by Rapier.
  this.suspensionFilter=collider=>!this.track.isTerrain||this.track.isTerrain(collider);
  this.ccdExtent=V();
  this.checkObstacle=other=>{
   if(other===this.collider||this.track.isTerrain(other))return true;
   this.obstacleNear=true;
   return false;
  };
  this.lampHealth=new T.Vector4(1,1,1,1);
  this.scars=Array.from({length:4},()=>new T.Vector4(0,0,0,0));
  this.previous={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.current={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.reset();
 }
 // Model import supplies only dimensions in metres and plain wheel coordinates.
 // Physics owns suspension mounts, wheel radius and the collision shape.
 get nominalWheelY(){return this.wheelYForMass(this.mass);}
 wheelYForMass(mass=1280,spec=this.spec){return this.wheels.reduce((sum,w)=>sum+w.mount.y,0)/4-(this.rest-mass*9.81/(4*this.tune.spring*(spec?.springScale??1)));}
 get springRate(){return this.tune.spring*(this.spec?.springScale??1);}
 get damperRate(){return this.tune.damper*(this.spec?.damperScale??1);}
 get tireGrip(){return this.tune.grip*(this.spec?.gripScale??1);}
 get brakeScale(){return this.spec?.brakeScale??1;}
 geometryConfig(width=this.bodyWidth,length=this.bodyLength){
  const {x,y,z}=this.body.localCom();
  return {profile:this.profile,width,length,radius:this.radius,rest:this.rest,centerOfMass:{x,y,z},...(this.hull?{hull:this.hull.slice()}:{}),wheels:this.wheels.map(({mount})=>({x:mount.x,y:mount.y,z:mount.z}))};
 }
 configureGeometry({width,length,radius,rest,wheels,profile=null,centerOfMass=null,hull=null}){
  this.profile=profile;
  this.spec=vehicleSpecs[profile];
  this.mass=this.spec?.mass??1280;
  this.drag=this.spec?roadDrag(this.spec):.39;
  const h=this.spec?.height??1.4,m=this.mass/14;
  const inertia=this.spec?V(m*(length**2+h*h),m*(width**2+length**2),m*(width**2+h*h)):V(1950,2050,650);
  this.transmission=createTransmission();this.gear=1;this.rpm=900;
  if(rest!==undefined)this.rest=rest;
  for(let i=0;i<4;i++){
   const mount=this.wheels[i].mount,point=wheels[i];
   mount.x=point.x;mount.z=point.z;
   if(point.y!==undefined)mount.y=point.y;
  }
  this.configureBody(width,length,hull);
  this.radius=radius;
  // Model-space origin is NOT the centre of mass. Derive longitudinal CG
  // from the actual axle coordinates and static front load, and height from
  // nominal ride height. Unprofiled cars use the old vertical estimate,
  // but centre longitudinally between their measured axles.
  const frontZ=(this.wheels[0].mount.z+this.wheels[1].mount.z)*.5;
  const rearZ=(this.wheels[2].mount.z+this.wheels[3].mount.z)*.5;
  // A model's bounding box may be shifted sideways by mirrors or a badge.
  // Place the physical CG on its wheel centreline, not the mesh AABB centre.
  const frontX=(this.wheels[0].mount.x+this.wheels[1].mount.x)*.5;
  const rearX=(this.wheels[2].mount.x+this.wheels[3].mount.x)*.5;
  const lateralCG=rearX+(frontX-rearX)*(this.spec?.frontWeight??.5);
  const com=centerOfMass&&[centerOfMass.x,centerOfMass.y,centerOfMass.z].every(Number.isFinite)?V(centerOfMass.x,centerOfMass.y,centerOfMass.z):this.spec?V(lateralCG,this.spec.cgHeight-(radius-this.nominalWheelY),rearZ+(frontZ-rearZ)*this.spec.frontWeight):V(lateralCG,-.12,(frontZ+rearZ)*.5);
  this.body.setAdditionalMassProperties(this.mass,com,inertia,new T.Quaternion(),true);
  this.body.setLinearDamping(this.spec?0:.025);
  this.body.recomputeMassPropertiesFromColliders();
 }
 configureBody(width,length,hull=null){
  this.bodyWidth=width;this.bodyLength=length;
  const info=hullBounds(hull);
  // A malformed or degenerate custom import falls back to the existing
  // conservative fixture box. Imported models with a valid convex hull use it.
  this.hull=info&&R.ColliderDesc.convexHull(Float32Array.from(hull))?hull.slice():null;
  this.hullInfo=this.hull?info:null;
  this.crushBounds=this.hullInfo?createCrushBounds(...info.half):createCrushBounds(Math.max(.65,width*.5),.31,Math.max(1.5,length*.5));
  this.updateCrushCollider();
 }
 get originalBodyExtent(){return V(...this.crushBounds.half);}
 updateCrushCollider(){
  if(this.hullInfo){
   const points=crushedHull(this.hull,this.hullInfo,this.crushBounds);
   this.collider.setShape(new R.ConvexPolyhedron(points));
   // Points are already in the vehicle's local frame; preserve asymmetry.
   this.collider.setTranslationWrtParent(V());return;
  }
  const {half,center}=crushBox(this.crushBounds);
  this.collider.setShape(new R.Cuboid(...half));
  this.collider.setTranslationWrtParent(V(center[0],center[1]+.15,center[2]));
 }
 crushBody(point,inward,depth,limit){
  const local=point.clone();if(this.hullInfo)local.sub(V(...this.hullInfo.center));else local.y-=.15;
  if(crushFace(this.crushBounds,local,inward,depth,limit))this.updateCrushCollider();
 }
 read(dest){const p=this.body.translation(),q=this.body.rotation();dest.p.set(p.x,p.y,p.z);dest.q.set(q.x,q.y,q.z,q.w);dest.lengths.length=dest.rotations.length=this.wheels.length;for(let i=0;i<this.wheels.length;i++){dest.lengths[i]=this.wheels[i].length;dest.rotations[i]=this.wheels[i].rotation;}}
 get disabled(){return this.structuralDamage>=1||this.wheels.filter(w=>w.detached).length>=2;}
 clearDamage(){
  this.structuralDamage=0;
  if(this.crushBounds){
   const {half,min,max}=this.crushBounds;
   if(half.some((v,i)=>min[i]!==-v||max[i]!==v)){
    this.crushBounds=createCrushBounds(...half);this.updateCrushCollider();
   }
  }
  this.lampHealth.set(1,1,1,1);
  for(const scar of this.scars)scar.set(0,0,0,0);
  for(const w of this.wheels){w.wear=0;w.detached=false;}
 }
 reset(s=this.track.spawn){this.clearDamage();this.body.setTranslation({x:s.x,y:this.track.height(s.x,s.z)+this.radius-this.nominalWheelY,z:s.z},true);const q=new T.Quaternion().setFromAxisAngle(V(0,1,0),s.yaw);this.body.setRotation(q,true);this.body.setLinvel(V(),true);this.body.setAngvel(V(),true);this.speed=0;this.steer=this.throttle=0;this.steerCommand=0;this.longitudinalAccel=0;this.impact=0;this.rearShock=0;this.hitRecovery=0;this.preYaw=0;(this.preVelocity??=V()).set(0,0,0);this.gear=1;this.rpm=900;this.transmission=createTransmission();for(const w of this.wheels){Object.assign(w,{length:this.rest-this.mass*9.81/(4*this.springRate),prevLength:this.rest-this.mass*9.81/(4*this.springRate),omega:0,rotation:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,contact:false,load:0,angle:0,compression:0,groundSurface:null,rutDepth:0});}this.read(this.previous);this.read(this.current);}
 // A swept convex hull against the heightfield is expensive even on a clear
 // road. Keep full CCD near other colliders and for large or unstable steps.
 updateCCD(dt,grounded,up,angular){
  if(!this.track.isTerrain||!this.world.collidersWithAabbIntersectingAabb)return;
  const velocity=this.preSolveVelocity;
  const travel=velocity.length()*dt;
  const half=this.crushBounds.half;
  const radius=Math.hypot(...half)+(this.hullInfo?Math.hypot(...this.hullInfo.center):.15);
  const rotation=angular.length()*dt*radius;
  let swept=grounded<3||up.y<.94||travel+rotation>.42||Math.abs(velocity.y)*dt+rotation>.09;
  if(!swept){
   // Include the entire body, its next position, and an approaching vehicle.
   this.obstacleNear=false;
   this.ccdExtent.setScalar(radius+travel+dt*80);
   this.world.collidersWithAabbIntersectingAabb(this.previous.p,this.ccdExtent,this.checkObstacle);
   swept=this.obstacleNear;
  }
  if(swept!==this.body.isCcdEnabled())this.body.enableCcd(swept);
 }
 step(dt,input){
  this.read(this.previous);
  const t=this.tmp,b=this.body,p=this.previous.p,q=this.previous.q,vel=b.linvel(),ang=b.angvel(),linear=t.linear.set(vel.x,vel.y,vel.z),angular=t.angular.set(ang.x,ang.y,ang.z),up=t.up.set(0,1,0).applyQuaternion(q),forward=t.forward.set(0,0,1).applyQuaternion(q),right=t.right.set(1,0,0).applyQuaternion(q),speed=linear.dot(forward),km=Math.abs(speed)*3.6;
  const roadSpeed=Math.hypot(linear.x,linear.z),roadKmh=roadSpeed*3.6;
  this.speed=roadKmh;this.preVelocity.copy(linear);this.preYaw=ang.y;this.rearShock=(this.rearShock||0)*Math.exp(-dt*2.7);this.hitRecovery=Math.max(0,(this.hitRecovery||0)-dt);this.impact=(this.impact||0)*Math.exp(-dt*9);
  const wheelbase=Math.max(1.9,Math.abs((this.wheels[0].mount.z+this.wheels[1].mount.z-this.wheels[2].mount.z-this.wheels[3].mount.z)*.5));
  const lock=steeringLimit(roadSpeed,wheelbase,this.tune.steer);
  const command=clamp(input.steer,-1,1);const tau=Math.abs(command)<.01?.105:.065;
  this.steerCommand=approach(this.steerCommand,command,dt,tau);this.steer=this.steerCommand*lock;
  let drive=input.gas-input.reverse;
  const brake=clamp(speed>1.2?input.reverse:speed< -1.2?input.gas:0,0,1);
  // Mechanical failure cuts propulsion, not the driver-controlled brakes.
  const disabled=this.disabled;
  if(disabled)drive=0;
  if(brake)drive=0;// Fast clutch/throttle take-up when pulling away, progressive at speed.
  const launchSpeed=1-T.MathUtils.smoothstep(km,8,35);
  const engaging=Math.abs(drive)>Math.abs(this.throttle);
  const throttleTau=engaging?T.MathUtils.lerp(.075,.022,launchSpeed):.055;
  this.throttle=(brake||disabled)?0:approach(this.throttle,drive,dt,throttleTau);
  const frontShare=this.spec?.frontShare??0;
  const share=w=>(w.front?frontShare:1-frontShare)*.5;
  let wheelOmega=0,totalShare=0;
  for(const w of this.wheels)if(!w.detached){wheelOmega+=share(w)*w.omega;totalShare+=share(w);}
  if(totalShare)wheelOmega/=totalShare;
  const gearbox=stepTransmission(this.transmission,{dt,throttle:this.throttle,direction:drive,speed,wheelOmega,
   power:this.tune.power,launch:this.tune.launch,health:1-this.structuralDamage,disabled,
   spec:this.spec});
  this.gear=gearbox.gear;this.rpm=gearbox.rpm;
  const axleTorque=gearbox.torque;
  const planar=t.planar.set(linear.x,0,linear.z);
  const airflow=this.track.air;
  if(airflow?.enabled){
   airflow.sample(p.x,p.y,p.z,t.air,this);
   airDrag(planar,t.air,right,this.spec?this.drag:.39,t.aero);
   if(!this.spec)t.aero.addScaledVector(planar,-12);
   b.applyImpulse(t.impulse.copy(t.aero).multiplyScalar(dt),true);
  }else b.applyImpulse(t.impulse.copy(planar).multiplyScalar(-(this.spec?this.drag*planar.length():.39*planar.length()+12)*dt),true);
  const com=b.worldCom?.()||p,center=t.center.set(com.x,com.y,com.z),down=t.down.copy(up).negate();
  // At speed a large wheel angle scrubs forward momentum instead of turning.
  // Retain full parking lock, then blend to a rolling angle based on lateral acceleration.
  const rollingLock=Math.atan(wheelbase*13.8/Math.max(1,roadSpeed*roadSpeed))+.045;
  const effectiveSteer=this.steerCommand*T.MathUtils.lerp(lock,Math.min(lock,rollingLock),T.MathUtils.smoothstep(roadKmh,23,54));
  const staticLoad=this.mass*9.81/4;
  // Limit upward travel relative to the model's nominal ride height. The
  // imported wheel pivots are aligned to that height in car.js.
  const minLength=Math.max(.055,this.rest-staticLoad/this.springRate-.10);
  const steerSign=Math.sign(effectiveSteer),steering=Math.abs(effectiveSteer)>.001;
  const steerRadius=steering?wheelbase/Math.tan(Math.abs(effectiveSteer)):0;
  const bumpDecay=Math.exp(-dt*8);
  let field; // Lazily resolve once per step, only for soft terrain.
  // Phase 1: sample all contacts and loads from the same state, before applying impulses.
  for(const w of this.wheels){
   if(w.detached)continue;
   const origin=w.origin.copy(w.mount).applyQuaternion(q).add(p);this.suspensionRay.origin=origin;const hit=this.world.castRayAndGetNormal(this.suspensionRay,this.rest+this.radius+.14,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,b,this.suspensionFilter);
   const previousLoad=w.load;w.groundSurface=null;w.rutDepth=0;const wasContact=w.contact;w.prevLength=w.length;w.contact=!!hit;w.bump=(w.bump||0)*bumpDecay;w.angle=0;if(w.front&&steering){w.angle=steerSign*Math.atan(wheelbase/Math.max(.4,steerRadius-w.mount.x*steerSign));}w.load=0;w.compression=0;
   w.angle+=Math.sign(w.mount.x)*.075*w.wear;
   if(hit){const toi=hit.timeOfImpact??hit.toi;w.normal.set(hit.normal.x,hit.normal.y,hit.normal.z);const cos=w.normal.dot(up);if(cos>.5&&w.normal.y>.48){
     w.point.copy(origin).addScaledVector(down,toi);// Only deform the terrain, not roofs, props or other cars.
     const x=w.point.x,z=w.point.z;
     const terrain=this.track.isTerrain?this.track.isTerrain(hit.collider):
      Math.abs(w.point.y-this.track.height(x,z))<.20&&!hit.collider?.parent?.();
     if(terrain){
      const contactVelocity=w.velocity.copy(angular).cross(t.offset.copy(w.point).sub(center)).add(linear);
      const contactSpeed=Math.sqrt(Math.max(0,contactVelocity.lengthSq()-contactVelocity.dot(w.normal)**2));
      const surface=this.track.surface(x,z,contactSpeed);
      w.groundSurface=surface;w.groundX=w.point.x;w.groundZ=w.point.z;w.groundY=w.point.y;
      if(surface.softness>0){field??=rutsFor(this.track);w.rutDepth=contactDepth(surface,field.sample(x,z),wasContact?previousLoad/staticLoad:1);}
      w.point.addScaledVector(down,w.rutDepth);
     }
     const raw=toi+w.rutDepth-this.radius;w.length=clamp(raw,minLength,this.rest+.14);w.compression=this.rest-w.length;
     // Velocity projected onto contact normal, with suspension-axis correction (Bullet).
     const velocity=w.velocity.copy(angular).cross(t.offset.copy(w.point).sub(center)).add(linear);
     const inv=1/Math.max(.5,cos),rate=velocity.dot(w.normal)*inv;
     const c=this.damperRate*(1-.46*w.wear)*(rate<0?.76:1.24);
     const compressionSpeed=Math.max(0,(w.prevLength-w.length)/dt);if(wasContact&&compressionSpeed>.65&&roadSpeed>2)w.bump=Math.max(w.bump,clamp((compressionSpeed-.65)*.55,0,1));if(!wasContact&&rate< -1.15)w.bump=Math.max(w.bump,clamp(-rate*.38,0,1));
     const bump=Math.max(0,minLength+.04-raw);w.load=clamp(this.springRate*(1-.36*w.wear)*w.compression*inv-c*rate+56000*bump*bump,0,10500);
    }else w.contact=false;}
   if(!w.contact){w.groundSurface=null;w.rutDepth=0;w.length=approach(w.length,this.rest+.14,dt,.065);const spin=stepWheel({omega:w.omega,speed:0,radius:this.radius,driveTorque:axleTorque*share(w),brakeTorque:(input.hand&&!w.front?2200:brake*(w.front?1800:1300))*this.brakeScale,dt});w.omega=spin.omega;w.rotation+=w.omega*dt;w.slip=w.slipFiltered=0;w.launchSmoke=0;}
  }
  // Anti-roll bars transfer load within each axle without creating vertical lift.
  for(const [li,ri,k] of [[0,1,4550],[2,3,3650]]){const l=this.wheels[li],r=this.wheels[ri];if(!l.contact||!r.contact)continue;const transfer=clamp((l.compression-r.compression)*k,-l.load,r.load);l.load+=transfer;r.load-=transfer;}
  // Phase 2: tire forces retain their grip limits, but pitch and roll use separate
  // effective lever arms. This is a deliberate game-tuning exaggeration of squat
  // and dive on a soft American sedan, not an actual change in center of mass.
  const artificial=this.tune.artificialWeightTransfer;
  const lowSpeed=1-T.MathUtils.smoothstep(km,45,95),turnLoad=T.MathUtils.smoothstep(Math.abs(this.steer),.06,.40),pitchArm=.37+(.53*lowSpeed+.10*launchSpeed*Math.max(0,this.throttle)*this.tune.launch)*this.tune.weightShift*(1-.42*turnLoad),rollArm=.39+.045*lowSpeed;
  const legacy=this.tune.tireModel==='legacy';
  const slipDecay=Math.exp(-dt/T.MathUtils.lerp(.045,.022,T.MathUtils.smoothstep(roadSpeed,3,20)));
  let longitudinalForce=0,drivenForce=0;
  for(const w of this.wheels){
   if(!w.contact)continue;
   if(artificial)b.applyImpulseAtPoint(t.impulse.copy(w.normal).multiplyScalar(w.load*dt),w.point,true);
   const vPoint=w.velocity;
   const fwd=t.fwd.set(Math.sin(w.angle),0,Math.cos(w.angle)).applyQuaternion(q);fwd.addScaledVector(w.normal,-fwd.dot(w.normal)).normalize();const side=t.side.copy(w.normal).cross(fwd).normalize(),vf=vPoint.dot(fwd),vs=vPoint.dot(side);
   const surface=w.groundSurface||this.track.surface(w.point.x,w.point.z,Math.abs(vf)),hand=input.hand&&!w.front;
   const mu=this.tireGrip*(1-.44*w.wear)*surface.grip*(w.front?1.10:1.075)*(hand?.48:1);
   const capacity=mu*w.load*Math.pow(Math.max(.30,w.load/staticLoad),-.10);
   const alpha=Math.atan2(vs,Math.max(1.6,Math.abs(vf)));
   // Stiff tire at low slip; a shallow post-peak drop, not ice-like prolonged sliding.
   // Effective-mass clamp limits each lateral impulse so it cannot artificially
   // reverse the local contact velocity at walking speeds.
   // Tire carcass compliance: a small force rise time avoids instant load reversals.
   w.slipFiltered=alpha+(w.slipFiltered-alpha)*slipDecay;
   const filtered=w.slipFiltered*alpha>0?w.slipFiltered:0;
   let fy=0;
   if(legacy){
    const s=Math.abs(filtered)/((w.front?.043:.052)*(surface.angleScale??1));
    const curve=Math.tanh(s)*(1-.13*(1-Math.exp(-Math.max(0,Math.abs(alpha)-.15)*4)));
    const lateralLimit=Math.min(capacity*curve*(w.front?1:1-.68*this.rearShock),Math.abs(vs)*(w.front?125:105)/dt);
    fy=-Math.sign(vs)*lateralLimit;
   }
   // Longitudinal force is generated by wheel slip, not directly by the engine.
   // Reserve lateral grip during normal driving; braking gets priority.
   const driveTorque=axleTorque*share(w);
   const brakeTorque=(hand?2200:brake*(w.front?1800:1300))*this.brakeScale;
   const rollingTorque=w.load*rollingCoefficient(surface,w.load,staticLoad)*this.radius;
   const longitudinalCapacity=legacy&&!hand&&!brake?Math.sqrt(Math.max(0,capacity*capacity-fy*fy)):capacity;
   const combined=legacy?null:prepareTire(this.tune.tireModel,filtered,capacity,w.front,surface);
   const spin=stepWheel({omega:w.omega,speed:vf,radius:this.radius,driveTorque,
    brakeTorque:brakeTorque+rollingTorque,capacity:longitudinalCapacity,tireForce:legacy?slip=>longitudinalCapacity*clamp(slip/(.12*(surface.slipScale??1)),-1,1):combined.forceX,dt});
   const fx=spin.force;
   if(!legacy){
    const lateral=combined.forces(spin.slip).fy*(w.front?1:1-.68*this.rearShock);
    fy=clamp(lateral,-Math.abs(vs)*(w.front?125:105)/dt,Math.abs(vs)*(w.front?125:105)/dt);
   }
   if(legacy&&(hand||brake)){const left=Math.sqrt(Math.max(0,capacity*capacity-fx*fx));fy=clamp(fy,-left,left);}
   w.omega=spin.omega;w.rotation+=w.omega*dt;
   const smoke=share(w)>0&&!hand&&!brake&&w.load>500?clamp((Math.abs(spin.slip)-.15)*1.5,0,1):0;
   w.launchSmoke=approach(w.launchSmoke||0,smoke,dt,smoke>0?.035:.10);
   // Apply the same longitudinal/lateral tire forces as before. Only their
   // moments differ; no extra forward impulse or artificial wheel displacement.
   const longitudinal=t.longitudinal.copy(fwd).multiplyScalar(fx),lateral=t.lateral.copy(side).multiplyScalar(fy);
   if(artificial){
    const actualY=t.offset.copy(w.point).sub(center).dot(up);
    const pitchPoint=t.pitchPoint.copy(w.point).addScaledVector(up,-pitchArm-actualY);
    const rollPoint=t.rollPoint.copy(w.point).addScaledVector(up,-rollArm-actualY);
    b.applyImpulseAtPoint(t.impulse.copy(longitudinal).multiplyScalar(dt),pitchPoint,true);
    b.applyImpulseAtPoint(t.impulse.copy(lateral).multiplyScalar(dt),rollPoint,true);
   }else{
    // All three forces act at one point. Use one JS/WASM crossing.
    const impulse=t.impulse.copy(w.normal).multiplyScalar(w.load).add(longitudinal).add(lateral);
    b.applyImpulseAtPoint(impulse.multiplyScalar(dt),w.point,true);
   }
   longitudinalForce+=longitudinal.dot(forward)+lateral.dot(forward);
   if(share(w)>0&&!brake&&!hand)drivenForce+=fx;
   w.slip=clamp(Math.abs(alpha)*2.1+Math.abs(spin.slip),0,1);
   if(w.groundSurface?.softness>0)(field??=rutsFor(this.track)).compact(w.groundX,w.groundZ,surface.softness,w.load/staticLoad,Math.hypot(vf,vs)*dt,w.slip);
  }
  this.longitudinalAccel=approach(this.longitudinalAccel||0,longitudinalForce/this.mass,dt,.085);
  const grounded=this.wheels.filter(w=>w.contact).length;
  // Small V8/driveline reaction torque, derived from transmitted rear-wheel
  // force, so a standing start also gives a subtle asymmetric chassis twist.
  // No torque in the air or when the wheels cannot transmit traction.
  if(artificial&&grounded>=3&&lowSpeed>0&&!input.hand)b.applyTorqueImpulse(t.impulse.copy(forward).multiplyScalar(-drivenForce*.045*lowSpeed*this.tune.weightShift*dt),true);
  // Yaw and lateral acceleration come only from tire contact forces and collisions.
  // Passive roll/pitch damping, proportional to sprung chassis angular velocity.
  if(grounded>=2){const roll=angular.dot(forward),pitch=angular.dot(right);b.applyTorqueImpulse(t.impulse.copy(forward).multiplyScalar(-roll*360*dt).addScaledVector(right,-pitch*250*dt),true);}
  // Momentum immediately before Rapier solves contacts, after our tire/aero
  // impulses. Damage fallback must not attribute those forces to a collision.
  const preSolve=b.linvel();(this.preSolveVelocity??=V()).set(preSolve.x,preSolve.y,preSolve.z);
  this.updateCCD(dt,grounded,up,angular);
 }
 afterStep(){this.read(this.current);const vel=this.body.linvel(),before=this.preVelocity;if(before){const shock=Math.hypot(vel.x-before.x,vel.z-before.z),vertical=Math.abs(vel.y-before.y);this.impact=Math.max(this.impact||0,clamp((shock-.65)*.4,0,1),clamp((vertical-.60)*.28,0,.8));}}
 pose(alpha){return {p:this.previous.p.clone().lerp(this.current.p,alpha),q:this.previous.q.clone().slerp(this.current.q,alpha),lengths:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.lengths[i]??w.length,this.current.lengths[i]??w.length,alpha)),rotations:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.rotations[i]??w.rotation,this.current.rotations[i]??w.rotation,alpha))};}
}