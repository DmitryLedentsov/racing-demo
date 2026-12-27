import {T,R} from './physics-dependencies.js';
import {createCrushBounds,crushFace,crushBox} from './chassis-crush.js';
import {stepWheel} from './wheel-dynamics.js?v=integration3';
import {prepareTire} from './tire-models.js?v=20261226surface2';
import {rutsFor,contactDepth} from './soft-ground.js';
import {rollingCoefficient} from './surface-physics.js';
import {createTransmission,stepTransmission} from './transmission.js?v=20261226gear1';
// Road-car tuning in SI units; not a measured model of the supplied FBX.
export const simulationDefaults=Object.freeze({spring:22500,damper:2650,grip:1.32,power:7600,steer:.83,tireModel:'brush',artificialWeightTransfer:false,weightShift:1.0,launch:1.0,physicsPreset:'simulation',assist:0,turnAssist:0,steerResponse:.065,grassBoost:0,recoveryAssist:0,rearGripBias:0,slideSideAssist:1,rearSlipAngle:.052,slideFalloff:.13,rearShockLoss:.68});
export const arcadeOriginalDefaults=Object.freeze({...simulationDefaults,physicsPreset:'arcade',tireModel:'legacy',artificialWeightTransfer:true,assist:.24,turnAssist:.85});
export const defaults=Object.freeze({...arcadeOriginalDefaults,grip:1.32,assist:.24,turnAssist:.85,steerResponse:.045,grassBoost:.02,recoveryAssist:.35,rearGripBias:.02,slideSideAssist:.65,rearSlipAngle:.049,slideFalloff:.17,rearShockLoss:.55});
export function presetDefaults(preset){return preset==='simulation'?simulationDefaults:defaults;}
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),clamp=T.MathUtils.clamp;
const approach=(a,b,dt,t)=>b+(a-b)*Math.exp(-dt/t);
export function steeringLimit(speed,wheelbase,lock=.83){const km=Math.abs(speed)*3.6;const curve=[[0,1],[25,1],[35,.94],[50,.76],[65,.53],[80,.31],[100,.12],[130,.055],[170,.038]];for(let i=1;i<curve.length;i++)if(km<=curve[i][0])return lock*T.MathUtils.lerp(curve[i-1][1],curve[i][1],(km-curve[i-1][0])/(curve[i][0]-curve[i-1][0]));return lock*.038;}
export class Vehicle{
 constructor(world,track){
  this.world=world;this.track=track;this.tune={...defaults};this.radius=.34;this.rest=.48;this.mass=1280;this.steer=0;this.throttle=0;this.gear=1;this.rpm=900;
  // Decouple chassis collision shape from sprung mass/inertia. Lower center of mass
  // and a realistic roll moment, rather than the very thin box's tiny inertia.
  this.body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,2,0).setLinearDamping(.025).setAngularDamping(.14).setCcdEnabled(true).setAdditionalSolverIterations(0).setCanSleep(false).setAdditionalMassProperties(this.mass,V(0,-.12,0),V(1950,2050,650),new T.Quaternion()));
  this.collider=world.createCollider(R.ColliderDesc.cuboid(.82,.31,1.91).setTranslation(0,.15,0).setDensity(0).setContactSkin(0).setFriction(.46).setRestitution(.14),this.body);
  this.crushBounds=createCrushBounds(.82,.31,1.91);this.modelDimensions=null;this.collisionPreset='arcade';
  this.wheels=[[-.80,1.35],[.80,1.35],[-.80,-1.34],[.80,-1.34]].map(([x,z],i)=>({mount:V(x,.08,z),front:i<2,length:this.rest,prevLength:this.rest,load:0,omega:0,rotation:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,contact:false,point:V(),normal:V(0,1,0),angle:0,origin:V(),compression:0,velocity:V()}));
  this.tmp=Object.fromEntries(['linear','angular','up','forward','right','planar','center','down','offset','fwd','side','longitudinal','lateral','impulse','pitchPoint','rollPoint'].map(k=>[k,V()]));
  this.suspensionRay=new R.Ray(this.wheels[0].origin,this.tmp.down);
  this.lampHealth=new T.Vector4(1,1,1,1);
  this.scars=Array.from({length:4},()=>new T.Vector4(0,0,0,0));
  this.previous={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.current={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.reset();
 }
 // Model import supplies only dimensions in metres and plain wheel coordinates.
 // Physics owns suspension mounts, wheel radius and the collision shape.
 get nominalWheelY(){return .08-(this.rest-this.mass*9.81/(4*this.tune.spring));}
 geometryConfig(width=this.modelDimensions?.width??1.64,length=this.modelDimensions?.length??3.82){
  return {width,length,radius:this.radius,rest:this.rest,wheels:this.wheels.map(({mount})=>({x:mount.x,y:mount.y,z:mount.z}))};
 }
 configureGeometry({width,length,radius,rest,wheels}){
  if(rest!==undefined)this.rest=rest;
  for(let i=0;i<4;i++){
   const mount=this.wheels[i].mount,point=wheels[i];
   mount.x=point.x;mount.z=point.z;
   if(point.y!==undefined)mount.y=point.y;
  }
  this.configureBody(width,length);
  this.radius=radius;
 }
 configureBody(width,length){this.modelDimensions={width,length};this.syncCollisionProfile(true);}
 // Keep real model dimensions independent of the effective collision box:
 // worker transfer and repeated preset switches must never shrink it again.
 syncCollisionProfile(force=false){
  const mode=this.tune.physicsPreset==='arcade'?'arcade':'simulation';
  if(!force&&this.collisionPreset===mode)return;
  this.collisionPreset=mode;
  const arcade=mode==='arcade',d=this.modelDimensions;
  this.crushBounds=createCrushBounds(d?Math.max(.65,d.width*(arcade?.45:.5)):.82,.31,d?Math.max(1.5,d.length*(arcade?.46:.5)):1.91);
  this.body.setAdditionalSolverIterations(arcade?0:2);this.collider.setContactSkin(arcade?0:.005);
  this.updateCrushCollider();
 }
 get originalBodyExtent(){return V(...this.crushBounds.half);}
 updateCrushCollider(){
  const {half,center}=crushBox(this.crushBounds);
  this.collider.setShape(new R.Cuboid(...half));
  this.collider.setTranslationWrtParent(V(center[0],center[1]+.15,center[2]));
 }
 crushBody(point,inward,depth,limit){
  const local=point.clone();local.y-=.15;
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
 reset(s=this.track.spawn){this.syncCollisionProfile();this.clearDamage();this.body.setTranslation({x:s.x,y:this.track.height(s.x,s.z)+this.radius+this.rest-.08-this.mass*9.81/(4*this.tune.spring),z:s.z},true);const q=new T.Quaternion().setFromAxisAngle(V(0,1,0),s.yaw);this.body.setRotation(q,true);this.body.setLinvel(V(),true);this.body.setAngvel(V(),true);this.speed=0;this.steer=this.throttle=0;this.steerCommand=0;this.assistTorque=0;this.longitudinalAccel=0;this.impact=0;this.rearShock=0;this.hitRecovery=0;this.preYaw=0;(this.preVelocity??=V()).set(0,0,0);this.gear=1;this.rpm=900;this.transmission=createTransmission();for(const w of this.wheels){Object.assign(w,{length:this.rest-this.mass*9.81/(4*this.tune.spring),prevLength:this.rest-this.mass*9.81/(4*this.tune.spring),omega:0,rotation:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,contact:false,load:0,angle:0,compression:0});}this.read(this.previous);this.read(this.current);}
 step(dt,input){
  this.syncCollisionProfile();this.read(this.previous);
  const t=this.tmp,b=this.body,p=this.previous.p,q=this.previous.q,vel=b.linvel(),ang=b.angvel(),linear=t.linear.set(vel.x,vel.y,vel.z),angular=t.angular.set(ang.x,ang.y,ang.z),up=t.up.set(0,1,0).applyQuaternion(q),forward=t.forward.set(0,0,1).applyQuaternion(q),right=t.right.set(1,0,0).applyQuaternion(q),speed=linear.dot(forward),km=Math.abs(speed)*3.6;
  const roadSpeed=Math.hypot(linear.x,linear.z),roadKmh=roadSpeed*3.6;
  this.speed=roadKmh;this.preVelocity.copy(linear);this.preYaw=ang.y;this.rearShock=(this.rearShock||0)*Math.exp(-dt*2.7);this.hitRecovery=Math.max(0,(this.hitRecovery||0)-dt);this.impact=(this.impact||0)*Math.exp(-dt*9);
  const wheelbase=Math.max(1.9,Math.abs((this.wheels[0].mount.z+this.wheels[1].mount.z-this.wheels[2].mount.z-this.wheels[3].mount.z)*.5));
  const arcade=this.tune.physicsPreset==='arcade';
  const lock=steeringLimit(roadSpeed,wheelbase,this.tune.steer);
  const command=clamp(input.steer,-1,1);
  const bodySide=linear.dot(right),bodySlip=Math.atan2(bodySide,Math.max(1.6,speed)),yawRate=angular.dot(up);
  // Only a deliberate countersteer into the direction of travel earns extra
  // lock; ordinary turns, reverse driving and intentional handbrake slides do not.
  const catchWeight=arcade&&speed>3&&up.y>.65&&!input.hand&&command*bodySlip>0&&this.hitRecovery<=0?
   this.tune.recoveryAssist*T.MathUtils.smoothstep(Math.abs(bodySlip),.12,.40)*T.MathUtils.smoothstep(roadSpeed,3,8)*Math.min(1,Math.abs(command)*2):0;
  const response=arcade?T.MathUtils.lerp(this.tune.steerResponse??.065,.065,Math.max(T.MathUtils.smoothstep(roadKmh,45,65),T.MathUtils.smoothstep(Math.abs(bodySlip),.08,.22))):.065;
  const tau=Math.abs(command)<.01?(arcade?.105*response/.065:.105):T.MathUtils.lerp(response,.025,catchWeight);
  this.steerCommand=approach(this.steerCommand,command,dt,tau);this.steer=this.steerCommand*lock;
  const surfaceAt=(x,z,speed)=>arcade&&this.track.arcadeSurface?this.track.arcadeSurface(x,z,speed,this.tune.grassBoost):this.track.surface(x,z,speed);
  let drive=input.gas-input.reverse,brake=(input.reverse&&speed>1.2)||(input.gas&&speed< -1.2);
  // Mechanical failure cuts propulsion, not the driver-controlled brakes.
  const disabled=this.disabled;
  if(disabled)drive=0;
  if(brake)drive=0;// Fast clutch/throttle take-up when pulling away, progressive at speed.
  const launchSpeed=1-T.MathUtils.smoothstep(km,8,35);
  const engaging=Math.abs(drive)>Math.abs(this.throttle);
  const throttleTau=engaging?T.MathUtils.lerp(.075,.022,launchSpeed):.055;
  this.throttle=(brake||disabled)?0:approach(this.throttle,drive,dt,throttleTau);
  let engine=0,axleTorque=0;
  if(arcade){
  this.gear=speed<-.5||drive<0&&speed<.5?-1:Math.min(5,1+Math.floor(km/35));
  this.rpm=clamp(900+Math.abs(speed)*[0,240,143,108,82,69][Math.max(1,this.gear)]+Math.abs(this.throttle)*450,900,7400);
  const governor=1-T.MathUtils.smoothstep(km,78,100);
  // Short gearing / arcade torque curve. Full low-speed pull fades by 35 km/h.
  // This is a force demand, never a velocity boost; rear tire friction limits still apply.
  const launchGain=1+.38*launchSpeed*this.tune.launch*(drive>0?1:0);
  engine=governor*this.tune.power*launchGain*(.78+.22*Math.sin(clamp(this.rpm/7400,0,1)*Math.PI))*this.throttle*(1-this.structuralDamage)/(1+.18*(Math.max(1,this.gear)-1));
   if(disabled)this.rpm=0;
   axleTorque=engine*this.radius;
  }else{
  const driven=this.wheels.filter(w=>!w.front&&!w.detached);
  const wheelOmega=driven.reduce((sum,w)=>sum+w.omega,0)/Math.max(1,driven.length);
  const gearbox=stepTransmission(this.transmission,{dt,throttle:this.throttle,direction:drive,speed,wheelOmega,
   power:this.tune.power,launch:this.tune.launch,health:1-this.structuralDamage,disabled,
   governor:1-T.MathUtils.smoothstep(km,78,100)});
  this.gear=gearbox.gear;this.rpm=gearbox.rpm;
  axleTorque=gearbox.torque;
  }
  const planar=t.planar.set(linear.x,0,linear.z);b.applyImpulse(t.impulse.copy(planar).multiplyScalar(-(.39*planar.length()+12)*dt),true);
  const com=b.worldCom?.()||p,center=t.center.set(com.x,com.y,com.z),down=t.down.copy(up).negate();
  // At speed a large wheel angle scrubs forward momentum instead of turning.
  // Retain full parking lock, then blend to a rolling angle based on lateral acceleration.
  const rollingLock=Math.atan(wheelbase*13.8/Math.max(1,roadSpeed*roadSpeed))+.045;
  const normalLock=T.MathUtils.lerp(lock,Math.min(lock,rollingLock),T.MathUtils.smoothstep(roadKmh,23,54));
  const frontZ=(this.wheels[0].mount.z+this.wheels[1].mount.z)*.5;
  const frontSlip=Math.atan2(bodySide+yawRate*frontZ,Math.max(1.6,speed));
  const catchLock=command*frontSlip>0?Math.max(normalLock,Math.min(.40,normalLock+.20,Math.abs(frontSlip)+.045)):normalLock;
  const effectiveSteer=this.steerCommand*T.MathUtils.lerp(normalLock,catchLock,catchWeight);
  const staticLoad=this.mass*9.81/4;
  // Limit upward travel relative to the model's nominal ride height. The
  // imported wheel pivots are aligned to that height in car.js.
  const minLength=arcade?.055:Math.max(.055,this.rest-staticLoad/this.tune.spring-.10);
  const steerSign=Math.sign(effectiveSteer),steering=Math.abs(effectiveSteer)>.001;
  const steerRadius=steering?wheelbase/Math.tan(Math.abs(effectiveSteer)):0;
  const bumpDecay=Math.exp(-dt*8);
  let field; // Lazily resolve once per step, only for soft terrain.
  // Phase 1: sample all contacts and loads from the same state, before applying impulses.
  for(const w of this.wheels){
   if(w.detached)continue;
   const origin=w.origin.copy(w.mount).applyQuaternion(q).add(p);this.suspensionRay.origin=origin;const hit=this.world.castRayAndGetNormal(this.suspensionRay,this.rest+this.radius+.14,true,undefined,undefined,undefined,b);
   const previousLoad=w.load;w.groundSurface=null;w.rutDepth=0;const wasContact=w.contact;w.prevLength=w.length;w.contact=!!hit;w.bump=(w.bump||0)*bumpDecay;w.angle=0;if(w.front&&steering){w.angle=steerSign*Math.atan(wheelbase/Math.max(.4,steerRadius-w.mount.x*steerSign));}w.load=0;w.compression=0;
   w.angle+=Math.sign(w.mount.x)*.075*w.wear;
   if(hit){const toi=hit.timeOfImpact??hit.toi;w.normal.set(hit.normal.x,hit.normal.y,hit.normal.z);const cos=w.normal.dot(up);if(cos>.5&&w.normal.y>.48){
     w.point.copy(origin).addScaledVector(down,toi);// Only deform the terrain, not roofs, props or other cars.
     const x=w.point.x,z=w.point.z;
     const terrain=this.track.isTerrain?this.track.isTerrain(hit.collider):
      Math.abs(w.point.y-this.track.height(x,z))<.20&&!hit.collider?.parent?.();
     if(terrain){const surface=surfaceAt(x,z,roadSpeed);
      w.groundSurface=surface;w.groundX=w.point.x;w.groundZ=w.point.z;w.groundY=w.point.y;
      if(!arcade&&surface.softness>0){field??=rutsFor(this.track);w.rutDepth=contactDepth(surface,field.sample(x,z),wasContact?previousLoad/staticLoad:1);}
      w.point.addScaledVector(down,w.rutDepth);
     }
     const raw=toi+w.rutDepth-this.radius;w.length=clamp(raw,minLength,this.rest+.14);w.compression=this.rest-w.length;
     // Velocity projected onto contact normal, with suspension-axis correction (Bullet).
     const velocity=w.velocity.copy(angular).cross(t.offset.copy(w.point).sub(center)).add(linear);
     const inv=1/Math.max(.5,cos),rate=velocity.dot(w.normal)*inv;
     const c=this.tune.damper*(1-.46*w.wear)*(rate<0?.76:1.24);
     const compressionSpeed=Math.max(0,(w.prevLength-w.length)/dt);if(wasContact&&compressionSpeed>.65&&roadSpeed>2)w.bump=Math.max(w.bump,clamp((compressionSpeed-.65)*.55,0,1));if(!wasContact&&rate< -1.15)w.bump=Math.max(w.bump,clamp(-rate*.38,0,1));
     const bump=Math.max(0,(arcade?.15:minLength+.04)-raw);w.load=clamp(this.tune.spring*(1-.36*w.wear)*w.compression*inv-c*rate+56000*bump*bump,0,10500);
    }else w.contact=false;}
   if(!w.contact){w.length=approach(w.length,this.rest+.14,dt,.065);const spin=stepWheel({omega:w.omega,speed:0,radius:this.radius,driveTorque:w.front?0:axleTorque*.5,brakeTorque:input.hand&&!w.front?2200:brake?1500:0,dt});w.omega=arcade?clamp(spin.omega,-150,150):spin.omega;w.rotation+=w.omega*dt;w.slip=w.slipFiltered=0;w.launchSmoke=0;}
  }
  // Anti-roll bars transfer load within each axle without creating vertical lift.
  for(const [li,ri,k] of [[0,1,4550],[2,3,3650]]){const l=this.wheels[li],r=this.wheels[ri];if(!l.contact||!r.contact)continue;const transfer=clamp((l.compression-r.compression)*k,-l.load,r.load);l.load+=transfer;r.load-=transfer;}
  // Phase 2: tire forces retain their grip limits, but pitch and roll use separate
  // effective lever arms. This is a deliberate game-tuning exaggeration of squat
  // and dive on a soft American sedan, not an actual change in center of mass.
  const artificial=this.tune.artificialWeightTransfer;
  const lowSpeed=1-T.MathUtils.smoothstep(km,45,95),turnLoad=T.MathUtils.smoothstep(Math.abs(this.steer),.06,.40),pitchArm=.37+(.53*lowSpeed+.10*launchSpeed*Math.max(0,this.throttle)*this.tune.launch)*this.tune.weightShift*(1-.42*turnLoad),rollArm=.39+.045*lowSpeed;
  const legacy=arcade||this.tune.tireModel==='legacy';
  const slipDecay=Math.exp(-dt/T.MathUtils.lerp(.045,.022,T.MathUtils.smoothstep(roadSpeed,3,20)));
  let longitudinalForce=0,drivenForce=0,gripSum=0,contactLoad=0;
  for(const w of this.wheels){
   if(!w.contact)continue;
   if(artificial)b.applyImpulseAtPoint(t.impulse.copy(w.normal).multiplyScalar(w.load*dt),w.point,true);
   const vPoint=w.detached?w.velocity.copy(angular).cross(t.offset.copy(w.point).sub(center)).add(linear):w.velocity;
   const fwd=t.fwd.set(Math.sin(w.angle),0,Math.cos(w.angle)).applyQuaternion(q);fwd.addScaledVector(w.normal,-fwd.dot(w.normal)).normalize();const side=t.side.copy(w.normal).cross(fwd).normalize(),vf=vPoint.dot(fwd),vs=vPoint.dot(side);
   const surface=w.groundSurface||surfaceAt(w.point.x,w.point.z,Math.abs(vf)),hand=input.hand&&!w.front;
   gripSum+=surface.grip*w.load;contactLoad+=w.load;
   const mu=this.tune.grip*(1-.44*w.wear)*surface.grip*(w.front?1.10-(arcade&&!input.hand?this.tune.rearGripBias:0):1.075+(arcade&&!input.hand?this.tune.rearGripBias:0))*(hand?.48:1);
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
    const s=Math.abs(filtered)/(w.front?.043:arcade?this.tune.rearSlipAngle:.052);
    const curve=Math.tanh(s)*(1-(arcade?this.tune.slideFalloff:.13)*(1-Math.exp(-Math.max(0,Math.abs(alpha)-.15)*4)));
    const lateralLimit=Math.min(capacity*curve*(w.front?1:1-(arcade?this.tune.rearShockLoss:.68)*this.rearShock),Math.abs(vs)*(w.front?125:105)/dt);
    fy=-Math.sign(vs)*lateralLimit;
   }
   let fx;
   if(arcade){
   fx=w.front?0:engine*.5;
   if(brake||hand){const force=capacity*(hand?1:.91);fx-=clamp(vf*1200,-force,force);}
   if(Math.abs(drive)<.01&&!input.hand)fx-=clamp(vf*90,-180,180);
   fx-=vf*14;
   // Combined grip: reserve cornering authority before engine torque. Braking
   // and the handbrake instead consume their own share of the friction circle.
   const demand=Math.hypot(fx,fy)/Math.max(capacity,1);
   const spinDemand=(!w.front&&!hand&&!brake&&drive>0)?clamp((fx/Math.max(1,capacity)-.68)*1.5,0,1):0;
   // Short arcade burnout cue, derived from rear tire torque demand. No extra drive force.
   const launchSmoke=(!w.front&&!hand&&!brake&&drive>0&&w.load>500)?launchSpeed*clamp((this.throttle-.38)*1.6,0,1)*(.45+.55*spinDemand):0;
   w.launchSmoke=approach(w.launchSmoke||0,launchSmoke,dt,launchSmoke>0?.035:.10);
   if(hand||brake){fx=clamp(fx,-capacity,capacity);const left=Math.sqrt(Math.max(0,capacity*capacity-fx*fx));fy=clamp(fy,-left,left);}
   else{fy=clamp(fy,-capacity,capacity);const left=Math.sqrt(Math.max(0,capacity*capacity-fy*fy));fx=clamp(fx,-left,left);}
   // The original chassis force is authoritative in Arcade. Wheel angular
   // velocity is still integrated from demand, with no second chassis impulse.
   const wheel=stepWheel({omega:w.omega,speed:vf,radius:this.radius,driveTorque:w.front?0:engine*.5*this.radius,
    brakeTorque:hand?2200:brake?(w.front?1800:1300):Math.abs(drive)<.01?35:0,
    capacity:Math.sqrt(Math.max(0,capacity*capacity-fy*fy)),dt});
   w.omega=clamp(wheel.omega,-150,150);w.rotation+=w.omega*dt;
   w.slip=clamp(Math.abs(alpha)*2.1+(hand?.65:0)+Math.max(0,demand-1)*.25,0,1);
   }else{
   // Longitudinal force is generated by wheel slip, not directly by the engine.
   // Reserve lateral grip during normal driving; braking gets priority.
   const driveTorque=w.front?0:axleTorque*.5;
   const brakeTorque=hand?2200:brake?(w.front?1800:1300):0;
   const rollingTorque=w.load*rollingCoefficient(surface,w.load,staticLoad)*this.radius;
   const longitudinalCapacity=legacy&&!hand&&!brake?Math.sqrt(Math.max(0,capacity*capacity-fy*fy)):capacity;
   const combined=legacy?null:prepareTire(this.tune.tireModel,filtered,capacity,w.front,surface);
   const spin=stepWheel({omega:w.omega,speed:vf,radius:this.radius,driveTorque,
    brakeTorque:brakeTorque+rollingTorque,capacity:longitudinalCapacity,tireForce:legacy?null:combined.forceX,dt});
   fx=spin.force;
   if(!legacy){
    const lateral=combined.forces(spin.slip).fy*(w.front?1:1-.68*this.rearShock);
    fy=clamp(lateral,-Math.abs(vs)*(w.front?125:105)/dt,Math.abs(vs)*(w.front?125:105)/dt);
   }
   if(legacy&&(hand||brake)){const left=Math.sqrt(Math.max(0,capacity*capacity-fx*fx));fy=clamp(fy,-left,left);}
   w.omega=spin.omega;w.rotation+=w.omega*dt;
   const smoke=!w.front&&!hand&&!brake&&w.load>500?clamp((Math.abs(spin.slip)-.15)*1.5,0,1):0;
   w.launchSmoke=approach(w.launchSmoke||0,smoke,dt,smoke>0?.035:.10);
   w.slip=clamp(Math.abs(alpha)*2.1+Math.abs(spin.slip),0,1);
   if(w.groundSurface?.softness>0)(field??=rutsFor(this.track)).compact(w.groundX,w.groundZ,surface.softness,w.load/staticLoad,Math.hypot(vf,vs)*dt,w.slip);
   }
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
   if(!w.front&&!brake&&!hand)drivenForce+=fx;
  }
  this.longitudinalAccel=approach(this.longitudinalAccel||0,longitudinalForce/this.mass,dt,.085);
  const grounded=this.wheels.filter(w=>w.contact).length;
  // Small V8/driveline reaction torque, derived from transmitted rear-wheel
  // force, so a standing start also gives a subtle asymmetric chassis twist.
  // No torque in the air or when the wheels cannot transmit traction.
  if(artificial&&grounded>=3&&lowSpeed>0&&!input.hand)b.applyTorqueImpulse(t.impulse.copy(forward).multiplyScalar(-drivenForce*.045*lowSpeed*this.tune.weightShift*dt),true);
  if(arcade){
  // A modest yaw-rate assist improves turn-in, but the tires remain the source
  // of course change. No extra commanded lateral acceleration. Lateral recovery
  // is dissipative, and the torque is filtered during fast keyboard reversals.
  let assistTarget=0;
  if(grounded>=3&&speed>1.5&&!input.hand&&this.hitRecovery<=0){
   const traction=clamp(gripSum/Math.max(1,contactLoad),0,1);
   const authority=T.MathUtils.smoothstep(roadKmh,9,28)*(1-T.MathUtils.smoothstep(roadKmh,82,106))*traction*this.tune.turnAssist;
   const steerCmd=this.steerCommand,loadFactor=clamp(contactLoad/(this.mass*9.81),0,1);
   const desiredYaw=steerCmd*Math.min(1.18,13.2/Math.max(3,roadSpeed));
   const yawRate=angular.dot(up),error=desiredYaw-yawRate;
   if(Math.abs(steerCmd)>.02)assistTarget=clamp(error*3200,-2150,2150)*authority*loadFactor;
   const sideSpeed=linear.dot(right);
   const align=clamp(-sideSpeed*.85,-1.45,1.45)*authority*loadFactor*Math.min(1,Math.abs(steerCmd)*2);
   b.applyImpulse(right.clone().multiplyScalar(align*this.mass*dt),true);
  }
  this.assistTorque=grounded<3||input.hand||this.hitRecovery>0?0:approach(this.assistTorque,assistTarget,dt,.105);
  if(this.assistTorque)b.applyTorqueImpulse(up.clone().multiplyScalar(this.assistTorque*dt),true);
  // Stability assist is dissipative, acts on excess yaw only, and leaves handbrake
  // slides/jumps alone. No forced upright orientation or locked angular axes.
  if(grounded>=3&&gripSum>0&&!input.hand&&this.hitRecovery<=0){
   const yawRate=angular.dot(up),target=speed*Math.tan(effectiveSteer)/wheelbase,excess=yawRate-target;
   if(Math.abs(yawRate)>Math.abs(target)+.18&&Math.sign(excess)===Math.sign(yawRate))b.applyTorqueImpulse(up.clone().multiplyScalar(-clamp(excess*1250,-1800,1800)*this.tune.assist*dt),true);
  }
  // Limited dissipative catch assistance requires explicit countersteer,
  // loaded tire contact and expiration of the intentional impact lockout.
  if(catchWeight>0&&grounded>=3&&contactLoad>0){
   const authority=catchWeight*clamp(gripSum/Math.max(1,contactLoad),0,1)*clamp(contactLoad/(this.mass*9.81),0,1)*this.tune.turnAssist;
   if(yawRate*command<0)b.applyTorqueImpulse(t.impulse.copy(up).multiplyScalar(-clamp(yawRate*2400,-2400,2400)*authority*dt),true);
   b.applyImpulse(t.impulse.copy(right).multiplyScalar(clamp(-bodySide*1.1,-1.8,1.8)*authority*this.tune.slideSideAssist*this.mass*dt),true);
  }
  }else this.assistTorque=0;
  // Passive roll/pitch damping, proportional to sprung chassis angular velocity.
  if(grounded>=2){const roll=angular.dot(forward),pitch=angular.dot(right);b.applyTorqueImpulse(t.impulse.copy(forward).multiplyScalar(-roll*360*dt).addScaledVector(right,-pitch*250*dt),true);}
 }
 afterStep(){this.read(this.current);const vel=this.body.linvel(),before=this.preVelocity;if(before){const shock=Math.hypot(vel.x-before.x,vel.z-before.z),vertical=Math.abs(vel.y-before.y);this.impact=Math.max(this.impact||0,clamp((shock-.65)*.4,0,1),clamp((vertical-.60)*.28,0,.8));}}
 pose(alpha){return {p:this.previous.p.clone().lerp(this.current.p,alpha),q:this.previous.q.clone().slerp(this.current.q,alpha),lengths:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.lengths[i]??w.length,this.current.lengths[i]??w.length,alpha)),rotations:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.rotations[i]??w.rotation,this.current.rotations[i]??w.rotation,alpha))};}
}