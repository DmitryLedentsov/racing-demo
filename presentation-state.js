import * as T from 'three';
import {snapshotViews,BODY_FIELDS,WHEEL_FIELDS,STRIDE,DEBRIS_STRIDE} from './simulation-snapshot.js?v=mt08';
// Stable presentation objects keep shader uniform references intact.
export function createPresentationState(){
 const entries=[],byId=new Map();
 function read(snapshot,older=null,prediction=0){
  const {vehicles,debris}=snapshotViews(snapshot);const prior=older?snapshotViews(older).vehicles:null;entries.length=0;
  for(let i=0;i<snapshot.vehicleCount;i++){
   const o=i*STRIDE,id=vehicles[o];let e=byId.get(id);
   if(!e){const v={position:new T.Vector3(),velocity:new T.Vector3(),current:{p:new T.Vector3(),q:new T.Quaternion()},previous:{p:new T.Vector3(),q:new T.Quaternion()},lampHealth:new T.Vector4(),scars:Array.from({length:4},()=>new T.Vector4()),wheels:Array.from({length:4},(_,j)=>({point:new T.Vector3(),mount:new T.Vector3(),front:j<2}))};
    v.angularVelocity=new T.Vector3();
    v.pose=alpha=>{const p=v.previous.p.clone().lerp(v.current.p,alpha),q=v.previous.q.clone().slerp(v.current.q,alpha);const t=v.prediction;if(t>0){p.addScaledVector(v.velocity,t);const speed=v.angularVelocity.length();if(speed>1e-8)q.premultiply(new T.Quaternion().setFromAxisAngle(v.angularVelocity.clone().multiplyScalar(1/speed),speed*t));}return {p,q,lengths:v.wheels.map(w=>T.MathUtils.lerp(w.previousLength,w.length,alpha)),rotations:v.wheels.map(w=>T.MathUtils.lerp(w.previousRotation,w.rotation,alpha)+w.omega*t)};};
    e={id,vehicle:v,input:{}};byId.set(id,e);}
   const v=e.vehicle,b=k=>vehicles[o+BODY_FIELDS.indexOf(k)];e.active=!!b('active');v.active=e.active;
   v.current.p.set(b('px'),b('py'),b('pz'));v.current.q.set(b('qx'),b('qy'),b('qz'),b('qw'));v.previous.p.set(b('prevX'),b('prevY'),b('prevZ'));v.previous.q.set(b('prevQx'),b('prevQy'),b('prevQz'),b('prevQw'));if(prior&&prior[o]===id&&!!prior[o+1]===e.active){const a=k=>prior[o+BODY_FIELDS.indexOf(k)];v.previous.p.set(a('px'),a('py'),a('pz'));v.previous.q.set(a('qx'),a('qy'),a('qz'),a('qw'));}else if(older){v.previous.p.copy(v.current.p);v.previous.q.copy(v.current.q);}v.position.copy(v.current.p);v.velocity.set(b('vx'),b('vy'),b('vz'));v.angularVelocity.set(b('ax'),b('ay'),b('az'));v.prediction=e.active?prediction:0;
   for(const k of ['speed','rpm','gear','throttle','steer','impact','longitudinalAccel','structuralDamage','disabled'])v[k]=b(k);
   Object.assign(e.input,{gas:b('gas'),reverse:b('reverse'),steer:b('inputSteer'),hand:!!b('hand')});v.lampHealth.set(b('lamp0'),b('lamp1'),b('lamp2'),b('lamp3'));
   let at=o+BODY_FIELDS.length;for(const scar of v.scars){scar.fromArray(vehicles,at);at+=4;}
   for(let j=0;j<4;j++){const w=v.wheels[j];for(let k=0;k<WHEEL_FIELDS.length;k++)w[WHEEL_FIELDS[k]]=vehicles[at+k];if(older){const valid=prior&&prior[o]===id&&!!prior[o+1]===e.active;w.previousLength=valid?prior[at+WHEEL_FIELDS.indexOf('length')]:w.length;w.previousRotation=valid?prior[at+WHEEL_FIELDS.indexOf('rotation')]:w.rotation;}at+=WHEEL_FIELDS.length;w.point.set(w.px,w.py,w.pz);w.mount.fromArray(snapshot.mounts[i][j]);w.groundSurface=snapshot.surfaces[i][j];}
   entries.push(e);
  }
  const pieces=[];for(let i=0;i<debris.length;i+=DEBRIS_STRIDE)pieces.push({id:debris[i],p:Array.from(debris.subarray(i+1,i+4)),q:Array.from(debris.subarray(i+4,i+8))});
  return {entries,player:byId.get(0).vehicle,race:snapshot.race,debris:pieces};
 }
 return {read};
}
