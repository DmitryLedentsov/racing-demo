import {T} from './physics-dependencies.js';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),clamp=T.MathUtils.clamp;
const vec=p=>V(p.x,p.y,p.z);
// Contact impulses are already applied by Rapier. Do not apply a second
// linear or angular impulse. A quarter-panel impact temporarily reduces
// rear tire authority as a gameplay transient. Rapier owns collision yaw.
export function reactToImpact(vehicle,point,normal,impulse,legacyYaw=false){
 const b=vehicle.body,q=b.rotation(),quat=new T.Quaternion(q.x,q.y,q.z,q.w),local=point.clone().sub(vec(b.translation())).applyQuaternion(quat.clone().invert());
 const side=Math.abs(normal.dot(V(1,0,0).applyQuaternion(quat))),strength=clamp((impulse/vehicle.mass-.42)/2.5,0,1);
 vehicle.impact=Math.max(vehicle.impact||0,strength*.90);
 const rear=local.z<-.72&&Math.abs(local.x)>.40&&side>.30;
 if(rear&&strength>.08){
  vehicle.rearShock=Math.max(vehicle.rearShock||0,.20+strength*.72);
  vehicle.hitRecovery=Math.max(vehicle.hitRecovery||0,.48+strength*.65);
  // Retain the old arcade accent only for the legacy single-thread backend.
  if(legacyYaw){const delta=b.angvel().y-(vehicle.preYaw||0);if(Math.abs(delta)>.08)b.applyTorqueImpulse(V(0,clamp(delta*.30,-.34,.34)*2050*strength,0),true);}
 }
 return {strength,rear};
}
export function createImpacts(world,onImpact=()=>{},{classifyCollider=()=>'obstacle',legacyYaw=false}={}){
 const seen=new Set(),byHandle=new Map();
 let clock=0,cooldowns=new Map(),damageTimes=new Map(),stats={hits:0,rearHits:0,maxImpulse:0};
 return {reset(){clock=0;cooldowns.clear();damageTimes.clear();stats={hits:0,rearHits:0,maxImpulse:0};},get stats(){return {...stats};},
 scan(vehicles,dt,recordDamage=null,threshold=1.6){
  clock+=dt;seen.clear();byHandle.clear();for(const v of vehicles)byHandle.set(v.collider.handle,v);
  for(const a of vehicles){if(!a.body.isEnabled())continue;
   world.contactPairsWith(a.collider,other=>{
    const b=byHandle.get(other.handle),key=a.collider.handle<=other.handle?`${a.collider.handle}/${other.handle}`:`${other.handle}/${a.collider.handle}`;
    if(seen.has(key))return;seen.add(key);
    let impulse=0,point=null,normal=null,strongest=0,axis=null,rotation=null,translation=null;
    world.contactPair(a.collider,other,(m,flipped)=>{
     const n=vec(m.normal());if(flipped)n.negate();if(Math.abs(n.y)>.67)return;
     axis??=n;
     for(let i=0;i<m.numContacts();i++){const j=Math.abs(m.contactImpulse(i));if(!Number.isFinite(j)||j<1)continue;impulse+=j;if(j>strongest){
      const local=flipped?m.localContactPoint2(i):m.localContactPoint1(i);
      if(!local)continue;if(!rotation){const q=a.collider.rotation();rotation=new T.Quaternion(q.x,q.y,q.z,q.w);translation=vec(a.collider.translation());}point=vec(local).applyQuaternion(rotation).add(translation);normal=n.clone();strongest=j;
     }}
    });
    // With CCD, the last substep can report a partial or empty manifold.
    // Use the normal component of momentum lost across the physics step
    // for damage only. Leave the existing handling and audio response intact.
    if(recordDamage&&axis&&(b||!other.parent()?.isDynamic())&&clock-(damageTimes.get(key)??-1)>.25){
     const direction=normal||axis;
     const lost=vec(a.preSolveVelocity??a.preVelocity).sub(vec(a.body.linvel())).dot(direction)*a.mass;
     const magnitude=Math.max(impulse,lost);
     if(magnitude>=threshold*a.mass){
      const contact=point||a.collider.contactCollider(other,.22)?.point1;
      if(contact){
       damageTimes.set(key,clock);
       recordDamage({a,b,point:vec(contact),normal:direction,impulse:magnitude});
      }
     }
    }
    if(!point||impulse<550)return;
    const prev=cooldowns.get(key);
    if(prev&&clock-prev.t<.19&&impulse<prev.impulse*1.65)return;
    cooldowns.set(key,{t:clock,impulse});const ra=reactToImpact(a,point,normal,impulse,legacyYaw),rb=b?reactToImpact(b,point,normal.clone().negate(),impulse,legacyYaw):null;
    stats.hits++;stats.rearHits+=Number(ra.rear)+Number(!!rb?.rear);stats.maxImpulse=Math.max(stats.maxImpulse,impulse);
    onImpact({point,normal,strength:Math.max(ra.strength,rb?.strength||0),impulse,metal:!!b,source:b?'vehicle':other.parent()?.isDynamic()?'debris':classifyCollider(other),colliderHandle:other.handle});
   });
  }
  if(damageTimes.size>128)for(const [k,t] of damageTimes)if(clock-t>1)damageTimes.delete(k);
  if(cooldowns.size>256)for(const [k,t] of cooldowns)if(clock-t.t>2)cooldowns.delete(k);
 }};
}
