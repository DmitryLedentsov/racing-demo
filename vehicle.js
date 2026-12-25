import * as T from 'three';
import R from 'rapier';
export const defaults={spring:28000,damper:3300,grip:1.04,power:8400,steer:.54,assist:.30};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),clamp=T.MathUtils.clamp;
const approach=(a,b,dt,t)=>b+(a-b)*Math.exp(-dt/t);
export class Vehicle{
 constructor(world,track){
  this.world=world;this.track=track;this.tune={...defaults};this.radius=.34;this.rest=.44;this.mass=1280;this.steer=0;this.throttle=0;this.gear=1;this.rpm=900;
  this.body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,2,0).setLinearDamping(.025).setAngularDamping(.18).setCcdEnabled(true).setCanSleep(false));
  world.createCollider(R.ColliderDesc.cuboid(.82,.31,1.91).setTranslation(0,.15,0).setMass(this.mass).setFriction(.35).setRestitution(.08),this.body);
  this.wheels=[[-.80,1.35],[.80,1.35],[-.80,-1.34],[.80,-1.34]].map(([x,z],i)=>({mount:V(x,.08,z),front:i<2,length:this.rest,prevLength:this.rest,load:0,omega:0,rotation:0,slip:0,contact:false,point:V(),normal:V(0,1,0),angle:0}));
  this.previous={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.current={p:V(),q:new T.Quaternion(),lengths:[],rotations:[]};this.reset();
 }
 read(dest){const p=this.body.translation(),q=this.body.rotation();dest.p.set(p.x,p.y,p.z);dest.q.set(q.x,q.y,q.z,q.w);dest.lengths=this.wheels.map(w=>w.length);dest.rotations=this.wheels.map(w=>w.rotation);}
 reset(){const s=this.track.spawn;this.body.setTranslation({x:s.x,y:this.track.height(s.x,s.z)+.68,z:s.z},true);const q=new T.Quaternion().setFromAxisAngle(V(0,1,0),s.yaw);this.body.setRotation(q,true);this.body.setLinvel(V(),true);this.body.setAngvel(V(),true);this.steer=this.throttle=0;this.gear=1;for(const w of this.wheels){Object.assign(w,{length:.39,prevLength:.39,omega:0,rotation:0,slip:0,contact:false,load:0,angle:0});}this.read(this.previous);this.read(this.current);}
 step(dt,input){
  this.read(this.previous);
  const b=this.body,p=this.previous.p,q=this.previous.q,vel=b.linvel(),ang=b.angvel(),linear=V(vel.x,vel.y,vel.z),angular=V(ang.x,ang.y,ang.z);
  const up=V(0,1,0).applyQuaternion(q),forward=V(0,0,1).applyQuaternion(q),speed=linear.dot(forward),km=Math.abs(speed)*3.6;
  this.speed=linear.length()*3.6;this.steer=approach(this.steer,input.steer*this.tune.steer/(1+km*.011),dt,.075);
  let drive=input.gas-input.reverse,brake=(input.reverse&&speed>1.2)||(input.gas&&speed< -1.2);
  if(brake)drive=0;this.throttle=approach(this.throttle,drive,dt,.09);
  this.gear=speed<-.5||drive<0&&speed<.5?-1:Math.min(5,1+Math.floor(km/35));
  this.rpm=clamp(900+Math.abs(speed)*[0,240,143,108,82,69][Math.max(1,this.gear)]+Math.abs(this.throttle)*450,900,7400);
  const engine=this.tune.power*(.78+.22*Math.sin(clamp(this.rpm/7400,0,1)*Math.PI))*this.throttle/(1+.18*(Math.max(1,this.gear)-1));
  const drag=linear.clone().multiplyScalar(-(.39*linear.length()+12));b.applyImpulse(drag.multiplyScalar(dt),true);
  const com=b.worldCom?.()||p,center=V(com.x,com.y,com.z);
  const down=up.clone().negate();
  for(const w of this.wheels){
   const origin=w.mount.clone().applyQuaternion(q).add(p),ray=new R.Ray(origin,down),hit=this.world.castRayAndGetNormal(ray,this.rest+this.radius+.20,true,undefined,undefined,undefined,b);
   w.prevLength=w.length;w.contact=!!hit;w.angle=w.front?this.steer:0;
   if(!hit){w.length=approach(w.length,this.rest+.13,dt,.045);w.load=0;w.omega*=Math.exp(-dt*.4);w.rotation+=w.omega*dt;w.slip=0;continue;}
   const toi=hit.timeOfImpact??hit.toi;w.normal.set(hit.normal.x,hit.normal.y,hit.normal.z);if(w.normal.dot(up)<.45){w.contact=false;w.load=0;continue;}
   w.point.copy(origin).addScaledVector(down,toi);w.length=clamp(toi-this.radius,.035,this.rest+.17);
   const vPoint=angular.clone().cross(w.point.clone().sub(center)).add(linear);
   const spring=this.tune.spring*(this.rest-w.length),damper=-this.tune.damper*vPoint.dot(w.normal);
   w.load=clamp(spring+damper,0,14000);
   b.applyImpulseAtPoint(w.normal.clone().multiplyScalar(w.load*dt),origin,true);
   const fwd=V(Math.sin(w.angle),0,Math.cos(w.angle)).applyQuaternion(q);fwd.addScaledVector(w.normal,-fwd.dot(w.normal)).normalize();
   const side=w.normal.clone().cross(fwd).normalize(),vf=vPoint.dot(fwd),vs=vPoint.dot(side);
   const surface=this.track.surface(w.point.x,w.point.z),mu=this.tune.grip*surface.grip*(input.hand&&!w.front?.53:1);
   const capacity=Math.max(0,mu*w.load),alpha=Math.atan2(vs,Math.max(2.2,Math.abs(vf)));
   const curve=a=>{const s=Math.abs(a)/.15;return Math.sign(a)*2*s/(1+s*s)*.70+Math.tanh(a*5)*.30;};
   let fy=-capacity*curve(alpha),fx=w.front?0:engine*.5;
   if(brake||input.hand&&!w.front){const force=(input.hand&&!w.front?capacity:capacity*.9);fx-=clamp(vf*800,-force,force);}
   fx-=vf*14;
   const usage=Math.hypot(fx,fy)/Math.max(capacity,1);if(usage>1){fx/=usage;fy/=usage;}
   const impulse=fwd.multiplyScalar(fx).addScaledVector(side,fy).multiplyScalar(dt);
   b.applyImpulseAtPoint(impulse,w.point,true);
   w.slip=clamp(Math.abs(alpha)*2.5+(input.hand&&!w.front?.65:0)+Math.max(0,usage-1)*.25,0,1);
   w.omega=approach(w.omega,(vf+(input.hand&&!w.front?-vf:.0))/this.radius,dt,.04);w.rotation+=w.omega*dt;
  }
  // Light yaw damping only when the rear is sliding; never force the heading.
  if(this.wheels.filter(w=>w.contact).length>=3&&!input.hand){const lateral=linear.dot(V(1,0,0).applyQuaternion(q));const torque=-angular.y*Math.min(1800,Math.abs(lateral)*420)*this.tune.assist;b.applyTorqueImpulse(V(0,torque*dt,0),true);}
 }
 afterStep(){this.read(this.current);}
 pose(alpha){return {p:this.previous.p.clone().lerp(this.current.p,alpha),q:this.previous.q.clone().slerp(this.current.q,alpha),lengths:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.lengths[i]??w.length,this.current.lengths[i]??w.length,alpha)),rotations:this.wheels.map((w,i)=>T.MathUtils.lerp(this.previous.rotations[i]??w.rotation,this.current.rotations[i]??w.rotation,alpha))};}
}