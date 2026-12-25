// Deterministic race rules and steering controller. Coordinates are in metres;
// the zone is a moving circle in the ground plane, independent of elevation.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const START_Z=4,COUNTDOWN=3,ROUND_LIMIT=145;
export function zoneAt(time,track){
 const t=Math.max(0,time);
 // Analytic integration of a linear speed ramp, then constant speed.
 const ramp=Math.min(t,78),speed=8.2+.147*ramp,z=START_Z+8.2*ramp+.5*.147*ramp*ramp+speed*Math.max(0,t-ramp);
 const radius=44-18*Math.min(1,t/96);
 return {x:(track.center(z)+track.branch(z))*.5,z,radius,speed};
}
export function clearance(zone,p){return zone.radius-Math.hypot(p.x-zone.x,p.z-zone.z);}
export function decideRound(entries,time){
 const active=entries.filter(e=>e.active);
 if(!active.some(e=>e.id===0))return 'lost';
 if(active.length===1)return 'won';
 if(time>=ROUND_LIMIT)return 'finish';
 return 'running';
}
export function spawnGrid(track,id){
 const z=START_Z-Math.floor(id/2)*8.5,x=track.center(z)+(id%2===0?-1.42:1.42);
 return {x,z,yaw:Math.atan2(track.slope(z),1)};
}
export function botRoute(track,p,zone,id,previous='main'){
 const near=track.center(p.z),alt=track.branch(p.z),sep=Math.abs(alt-near);
 // Commit to the chosen branch until the next merge. Near a junction, a
 // mix of route preferences produces overtakes and different lines.
 if(sep>8){if(Math.abs(p.x-near)+3<Math.abs(p.x-alt))return 'main';if(Math.abs(p.x-alt)+3<Math.abs(p.x-near))return 'branch';return previous;}
 const segment=Math.floor((p.z-12)/track.period),ahead=p.z+24;
 const predicted=zone.z+24,zoneX=(track.center(predicted)+track.branch(predicted))*.5;
 const prefers=(id+segment)%3===0;
 if(prefers&&Math.abs(track.branch(ahead)-zoneX)<zone.radius-7)return 'branch';
 return 'main';
}
export function botCommand({track,zone,bot,pose,neighbors=[],obstacle=null}){
 const {p,velocity,heading,yawRate}=pose,speed=Math.hypot(velocity.x,velocity.z),forwardX=Math.sin(heading),forwardZ=Math.cos(heading);
 const course=botRoute(track,p,zone,bot.id,bot.route);bot.route=course;
 const route=course==='branch'?track.branch:track.center;
 const look=clamp(7+speed*.50,8,18),targetZ=p.z+look,margin=clearance(zone,p);
 const lateral=(bot.id%2===0?-1:1)*(course==='branch'?1.0:1.35);
 let targetX=route(targetZ)+lateral;
 // Head toward the circle when the chosen route will leave it; do not
 // insist on the road if a safe cross-country line is needed.
 const futureZ=zone.z+zone.speed*.7, futureX=(track.center(futureZ)+track.branch(futureZ))*.5;
 if(Math.hypot(targetX-futureX,targetZ-futureZ)>zone.radius-5)targetX=targetX*.45+futureX*.55;
 let targetSpeed=clamp(zone.speed+(zone.z+(bot.id%3-1)*5-p.z)*.40+bot.pace,5,bot.maxSpeed);
 if(margin<8&&p.z<zone.z)targetSpeed=Math.min(bot.maxSpeed,targetSpeed+2.6);
 if(p.z>zone.z+zone.radius*.58)targetSpeed=Math.min(targetSpeed,zone.speed*.75);
 // Braking for curvature and slower vehicles ahead. Change lane before
 // braking hard; the actual rigid bodies still collide if lines intersect.
 const bend=Math.abs(route(p.z+look*2)-2*route(targetZ)+route(p.z));
 targetSpeed=Math.min(targetSpeed,clamp(19-bend*.42,9.5,19));
 for(const n of neighbors){const dx=n.x-p.x,dz=n.z-p.z,forward=dx*forwardX+dz*forwardZ,side=dx*forwardZ-dz*forwardX;
  if(forward>0&&forward<12&&Math.abs(side)<2.9){targetX-=Math.sign(side||bot.id%2-.5)*clamp((12-forward)*.36,0,2.4);if(forward<6)targetSpeed=Math.min(targetSpeed,Math.max(3,(n.speed||0)-.5));}}
 if(obstacle){targetX+=obstacle.side*2.7;targetSpeed=Math.min(targetSpeed,obstacle.distance<5?3.5:8);}
 const targetHeading=Math.atan2(targetX-p.x,targetZ-p.z),error=Math.atan2(Math.sin(targetHeading-heading),Math.cos(targetHeading-heading));
 const desired=Math.atan2(2*pose.wheelbase*Math.sin(error),Math.max(5,Math.hypot(targetX-p.x,targetZ-p.z)));
 // The physical model limits rolling wheel angle at speed, so normalize
 // against that angle rather than the much larger parking steering lock.
 const rolling=Math.atan(pose.wheelbase*13.8/Math.max(1,speed*speed))+.045;
 const t=clamp((speed*3.6-23)/31,0,1),blend=t*t*(3-2*t);
 const limit=pose.lock+(Math.min(pose.lock,rolling)-pose.lock)*blend;
 let steer=clamp(desired/Math.max(.06,limit)-yawRate*.13,-1,1);
 if(Math.abs(error)>1.3){steer=Math.sign(error);targetSpeed=Math.min(targetSpeed,5);}
 const delta=targetSpeed-speed;
 return {gas:clamp(delta*.46,0,1),reverse:clamp(-delta*.55,0,1),steer,hand:false};
}
