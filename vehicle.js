import * as T from 'three';
import R from 'rapier';
// Road-car tuning in SI units; not a measured model of the supplied FBX.
export const defaults={spring:22500,damper:2650,grip:1.32,power:7600,steer:.83,assist:.24,weightShift:1.0,launch:1.0,turnAssist:.85};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),clamp=T.MathUtils.clamp;
const approach=(a,b,dt,t)=>b+(a-b)*Math.exp(-dt/t);
export function steeringLimit(speed,wheelbase,lock=.83){const km=Math.abs(speed)*3.6;const curve=[[0,1],[25,1],[35,.94],[50,.76],[65,.53],[80,.31],[100,.12],[130,.055],[170,.038]];for(let i=1;i<curve.length;i++)if(km<=curve[i][0])return lock*T.MathUtils.lerp(curve[i-1][1],curve[i][1],(km-curve[i-1][0])/(curve[i][0]-curve[i-1][0]));return lock*.038;}
export class Vehicle{
 constructor(world,track){
  this.world=world;this.track=track;this.tune={...defaults};this.radius=.34;this.rest=.48;this.mass=1280;this.steer=0;this.throttle=0;this.gear=1;this.rpm=900;
  // Decouple chassis collision shape from sprung mass/inertia. Lower center of mass
  // and a realistic roll moment, rather than the very thin box's tiny inertia.
  this.body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,2,0).setLinearDamping(.025).setAngularDamping(.14).setCcdEnabled(true).setCanSleep(false).setAdditionalMassProperties(this.mass,V(0,-.12,0),V(1950,2050,650),new T.Quaternion()));
  this.collider=world.createCollider(R.ColliderDesc.cuboid(.82,.31,1.91).setTranslation(0,.15,0).setDensity(0).setFriction(.46).setRestitution(.14),this.body);
  this.wheels=[[-.80,1.35],[.80,1.35],[-.80,-1.34],[.80,-1.34]].map(([x,z],i)=>({mount:V(x,.08,z),front:i<2,length:this.rest,prevLength:this.rest,load:0,omega:0,rotation:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,contact:false,point:V(),normal:V(0,1,0),angle:0,origin:V(),compression:0}));
  this.previous={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.current={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.reset();
 }
 configureBody(width,length){this.collider.setShape(new R.Cuboid(Math.max(.65,width*.45),.31,Math.max(1.5,length*.46)));}
 read(dest){const p=this.body.translation(),q=this.body.rotation();dest.p.set(p.x,p.y,p.z);dest.q.set(q.x,q.y,q.z,q.w);dest.lengths=this.wheels.map(w=>w.length);dest.rotations=this.wheels.map(w=>w.rotation);}
 reset(s=this.track.spawn){this.body.setTranslation({x:s.x,y:this.track.height(s.x,s.z)+this.radius+this.rest-.08-this.mass*9.81/(4*this.tune.spring),z:s.z},true);const q=new T.Quaternion().setFromAxisAngle(V(0,1,0),s.yaw);this.body.setRotation(q,true);this.body.setLinvel(V(),true);this.body.setAngvel(V(),true);this.speed=0;this.steer=this.throttle=0;this.steerCommand=0;this.assistTorque=0;this.longitudinalAccel=0;this.impact=0;this.rearShock=0;this.hitRecovery=0;this.preYaw=0;this.preVelocity=V();this.gear=1;for(const w of this.wheels){Object.assign(w,{length:this.rest-this.mass*9.81/(4*this.tune.spring),prevLength:this.rest-this.mass*9.81/(4*this.tune.spring),omega:0,rotation:0,slip:0,slipFiltered:0,launchSmoke:0,bump:0,contact:false,load:0,angle:0,compression:0});}this.read(this.previous);this.read(this.current);}
 step(dt,input){
  this.read(this.previous);
  const b=this.body,p=this.previous.p,q=this.previous.q,vel=b.linvel(),ang=b.angvel(),linear=V(vel.x,vel.y,vel.z),angular=V(ang.x,ang.y,ang.z),up=V(0,1,0).applyQuaternion(q),forward=V(0,0,1).applyQuaternion(q),right=V(1,0,0).applyQuaternion(q),speed=linear.dot(forward),km=Math.abs(speed)*3.6;
  this.speed=Math.hypot(linear.x,linear.z)*3.6;this.preVelocity=linear.clone();this.preYaw=ang.y;this.rearShock=(this.rearShock||0)*Math.exp(-dt*2.7);this.hitRecovery=Math.max(0,(this.hitRecovery||0)-dt);this.impact=(this.impact||0)*Math.exp(-dt*9);
  const wheelbase=Math.max(1.9,Math.abs((this.wheels[0].mount.z+this.wheels[1].mount.z-this.wheels[2].mount.z-this.wheels[3].mount.z)*.5));
  const roadSpeed=Math.hypot(linear.x,linear.z),roadKmh=roadSpeed*3.6;
  const lock=steeringLimit(roadSpeed,wheelbase,this.tune.steer);
  const command=clamp(input.steer,-1,1);const tau=Math.abs(command)<.01?.105:.065;
  this.steerCommand=approach(this.steerCommand,command,dt,tau);this.steer=this.steerCommand*lock;
  let drive=input.gas-input.reverse,brake=(input.reverse&&speed>1.2)||(input.gas&&speed< -1.2);
  if(brake)drive=0;// Fast clutch/throttle take-up when pulling away, progressive at speed.
  const launchSpeed=1-T.MathUtils.smoothstep(km,8,35);
  const engaging=Math.abs(drive)>Math.abs(this.throttle);
  const throttleTau=engaging?T.MathUtils.lerp(.075,.022,launchSpeed):.055;
  this.throttle=brake?0:approach(this.throttle,drive,dt,throttleTau);
  this.gear=speed<-.5||drive<0&&speed<.5?-1:Math.min(5,1+Math.floor(km/35));
  this.rpm=clamp(900+Math.abs(speed)*[0,240,143,108,82,69][Math.max(1,this.gear)]+Math.abs(this.throttle)*450,900,7400);
  const governor=1-T.MathUtils.smoothstep(km,78,100);
  // Short gearing / arcade torque curve. Full low-speed pull fades by 35 km/h.
  // This is a force demand, never a velocity boost; rear tire friction limits still apply.
  const launchGain=1+.38*launchSpeed*this.tune.launch*(drive>0?1:0);
  const engine=governor*this.tune.power*launchGain*(.78+.22*Math.sin(clamp(this.rpm/7400,0,1)*Math.PI))*this.throttle/(1+.18*(Math.max(1,this.gear)-1));
  const planar=V(linear.x,0,linear.z);b.applyImpulse(planar.clone().multiplyScalar(-(.39*planar.length()+12)*dt),true);
  const com=b.worldCom?.()||p,center=V(com.x,com.y,com.z),down=up.clone().negate();
  // At speed a large wheel angle scrubs forward momentum instead of turning.
  // Retain full parking lock, then blend to a rolling angle based on lateral acceleration.
  const rollingLock=Math.atan(wheelbase*13.8/Math.max(1,roadSpeed*roadSpeed))+.045;
  const effectiveSteer=this.steerCommand*T.MathUtils.lerp(lock,Math.min(lock,rollingLock),T.MathUtils.smoothstep(roadKmh,23,54));
  // Phase 1: sample all contacts and loads from the same state, before applying impulses.
  for(const w of this.wheels){
   const origin=w.origin.copy(w.mount).applyQuaternion(q).add(p);const ray=new R.Ray(origin,down),hit=this.world.castRayAndGetNormal(ray,this.rest+this.radius+.14,true,undefined,undefined,undefined,b);
   const wasContact=w.contact;w.prevLength=w.length;w.contact=!!hit;w.bump=(w.bump||0)*Math.exp(-dt*8);w.angle=0;if(w.front&&Math.abs(effectiveSteer)>.001){const radius=wheelbase/Math.tan(Math.abs(effectiveSteer));w.angle=Math.sign(effectiveSteer)*Math.atan(wheelbase/Math.max(.4,radius-w.mount.x*Math.sign(effectiveSteer)));}w.load=0;w.compression=0;
   if(hit){const toi=hit.timeOfImpact??hit.toi;w.normal.set(hit.normal.x,hit.normal.y,hit.normal.z);const cos=w.normal.dot(up);if(cos>.5&&w.normal.y>.48){
     w.point.copy(origin).addScaledVector(down,toi);const raw=toi-this.radius;w.length=clamp(raw,.055,this.rest+.14);w.compression=this.rest-w.length;
     // Velocity projected onto contact normal, with suspension-axis correction (Bullet).
     const velocity=angular.clone().cross(w.point.clone().sub(center)).add(linear);
     const inv=1/Math.max(.5,cos),rate=velocity.dot(w.normal)*inv;
     const c=this.tune.damper*(rate<0?.76:1.24);
     const compressionSpeed=Math.max(0,(w.prevLength-w.length)/dt);if(wasContact&&compressionSpeed>.65&&roadSpeed>2)w.bump=Math.max(w.bump,clamp((compressionSpeed-.65)*.55,0,1));if(!wasContact&&rate< -1.15)w.bump=Math.max(w.bump,clamp(-rate*.38,0,1));
     const bump=Math.max(0,.15-raw);w.load=clamp(this.tune.spring*w.compression*inv-c*rate+56000*bump*bump,0,10500);
    }else w.contact=false;}
   if(!w.contact){w.length=approach(w.length,this.rest+.14,dt,.065);w.omega*=Math.exp(-dt*.4);w.rotation+=w.omega*dt;w.slip=w.slipFiltered=0;w.launchSmoke=0;}
  }
  // Anti-roll bars transfer load within each axle without creating vertical lift.
  for(const [li,ri,k] of [[0,1,4550],[2,3,3650]]){const l=this.wheels[li],r=this.wheels[ri];if(!l.contact||!r.contact)continue;const transfer=clamp((l.compression-r.compression)*k,-l.load,r.load);l.load+=transfer;r.load-=transfer;}
  // Phase 2: tire forces retain their grip limits, but pitch and roll use separate
  // effective lever arms. This is a deliberate game-tuning exaggeration of squat
  // and dive on a soft American sedan, not an actual change in center of mass.
  const lowSpeed=1-T.MathUtils.smoothstep(km,45,95),turnLoad=T.MathUtils.smoothstep(Math.abs(this.steer),.06,.40),pitchArm=.37+(.53*lowSpeed+.10*launchSpeed*Math.max(0,this.throttle)*this.tune.launch)*this.tune.weightShift*(1-.42*turnLoad),rollArm=.39+.045*lowSpeed;
  let longitudinalForce=0,drivenForce=0,gripSum=0,contactLoad=0;
  for(const w of this.wheels){
   if(!w.contact)continue;
   b.applyImpulseAtPoint(w.normal.clone().multiplyScalar(w.load*dt),w.point,true);
   const vPoint=angular.clone().cross(w.point.clone().sub(center)).add(linear);
   const fwd=V(Math.sin(w.angle),0,Math.cos(w.angle)).applyQuaternion(q);fwd.addScaledVector(w.normal,-fwd.dot(w.normal)).normalize();const side=w.normal.clone().cross(fwd).normalize(),vf=vPoint.dot(fwd),vs=vPoint.dot(side);
   const surface=this.track.surface(w.point.x,w.point.z),hand=input.hand&&!w.front;
   gripSum+=surface.grip*w.load;contactLoad+=w.load;
   const mu=this.tune.grip*surface.grip*(w.front?1.10:1.075)*(hand?.48:1);
   const staticLoad=this.mass*9.81/4;
   const capacity=mu*w.load*Math.pow(Math.max(.30,w.load/staticLoad),-.10);
   const alpha=Math.atan2(vs,Math.max(1.6,Math.abs(vf)));
   // Stiff tire at low slip; a shallow post-peak drop, not ice-like prolonged sliding.
   // Effective-mass clamp limits each lateral impulse so it cannot artificially
   // reverse the local contact velocity at walking speeds.
   // Tire carcass compliance: a small force rise time avoids instant load reversals.
   w.slipFiltered=approach(w.slipFiltered,alpha,dt,T.MathUtils.lerp(.045,.022,T.MathUtils.smoothstep(roadSpeed,3,20)));
   const filtered=w.slipFiltered*alpha>0?w.slipFiltered:0;
   const s=Math.abs(filtered)/(w.front?.043:.052);
   const curve=Math.tanh(s)*(1-.13*(1-Math.exp(-Math.max(0,Math.abs(alpha)-.15)*4)));
   const lateralLimit=Math.min(capacity*curve*(w.front?1:1-.68*this.rearShock),Math.abs(vs)*(w.front?125:105)/dt);
   let fy=-Math.sign(vs)*lateralLimit;
   let fx=w.front?0:engine*.5;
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
   // Apply the same longitudinal/lateral tire forces as before. Only their
   // moments differ; no extra forward impulse or artificial wheel displacement.
   const longitudinal=fwd.clone().multiplyScalar(fx),lateral=side.clone().multiplyScalar(fy);
   const actualY=w.point.clone().sub(center).dot(up);
   const pitchPoint=w.point.clone().addScaledVector(up,-pitchArm-actualY);
   const rollPoint=w.point.clone().addScaledVector(up,-rollArm-actualY);
   b.applyImpulseAtPoint(longitudinal.clone().multiplyScalar(dt),pitchPoint,true);
   b.applyImpulseAtPoint(lateral.clone().multiplyScalar(dt),rollPoint,true);
   longitudinalForce+=longitudinal.dot(forward)+lateral.dot(forward);
   if(!w.front&&!brake&&!hand)drivenForce+=fx;
   w.slip=clamp(Math.abs(alpha)*2.1+(hand?.65:0)+Math.max(0,demand-1)*.25,0,1);
   w.omega=approach(w.omega,(input.hand&&!w.front?0:vf+4.0*w.launchSmoke)/this.radius,dt,.04);w.rotation+=w.omega*dt;
  }
  this.longitudinalAccel=approach(this.longitudinalAccel||0,longitudinalForce/this.mass,dt,.085);
  const grounded=this.wheels.filter(w=>w.contact).length;
  // Small V8/driveline reaction torque, derived from transmitted rear-wheel
  // force, so a standing start also gives a subtle asymmetric chassis twist.
  // No torque in the air or when the wheels cannot transmit traction.
  if(grounded>=3&&lowSpeed>0&&!input.hand)b.applyTorqueImpulse(forward.clone().multiplyScalar(-drivenForce*.045*lowSpeed*this.tune.weightShift*dt),true);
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
  if(grounded>=3&&!input.hand&&this.hitRecovery<=0){
   const yawRate=angular.dot(up),target=speed*Math.tan(effectiveSteer)/wheelbase,excess=yawRate-target;
   if(Math.abs(yawRate)>Math.abs(target)+.18&&Math.sign(excess)===Math.sign(yawRate))b.applyTorqueImpulse(up.clone().multiplyScalar(-clamp(excess*1250,-1800,1800)*this.tune.assist*dt),true);
  }
  // Passive roll/pitch damping, proportional to sprung chassis angular velocity.
  if(grounded>=2){const roll=angular.dot(forward),pitch=angular.dot(right);b.applyTorqueImpulse(forward.clone().multiplyScalar(-roll*360*dt).addScaledVector(right,-pitch*250*dt),true);}
 }
 afterStep(){this.read(this.current);const vel=this.body.linvel(),before=this.preVelocity;if(before){const shock=Math.hypot(vel.x-before.x,vel.z-before.z),vertical=Math.abs(vel.y-before.y);this.impact=Math.max(this.impact||0,clamp((shock-.65)*.4,0,1),clamp((vertical-.60)*.28,0,.8));}}
 pose(alpha){return {p:this.previous.p.clone().lerp(this.current.p,alpha),q:this.previous.q.clone().slerp(this.current.q,alpha),lengths:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.lengths[i]??w.length,this.current.lengths[i]??w.length,alpha)),rotations:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.rotations[i]??w.rotation,this.current.rotations[i]??w.rotation,alpha))};}
}