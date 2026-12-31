// Leader-driven elimination: race progress is the world Z coordinate.
// A broad, one-way rear boundary follows the furthest active racer. No front cap,
// no pace car, and no reason for the leader to slow down.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const START_Z=4,COUNTDOWN=3,ROUND_LIMIT=145,GAP=160;
export function zoneAt(leader,track,previous=null){
 const progress=Math.max(START_Z,previous?.progress??START_Z,leader?.z??START_Z);
 return {x:track.center(progress),z:progress,progress,rear:progress-GAP,length:GAP,leaderId:leader?.id??0,speed:Math.max(0,leader?.speed??0)};
}
export function clearance(zone,p){return p.z-zone.rear;}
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
function routeCost(fn,z,neighbors,preferred){
 let length=0,lastX=fn(z),traffic=0,turn=0,lastAngle=null;
 for(let i=1;i<=8;i++){const nz=z+i*7,x=fn(nz),a=Math.atan2(x-lastX,7);length+=Math.hypot(x-lastX,7);if(lastAngle!==null)turn+=Math.abs(a-lastAngle);lastAngle=a;lastX=x;}
 for(const n of neighbors){if(n.z>z&&n.z<z+50&&Math.abs(n.x-fn(n.z))<3.8)traffic+=2.9;}
 return length+turn*11+traffic+(preferred?0:8);
}
export function botRoute(track,p,bot,neighbors){
 const main=track.center(p.z),alt=track.branch(p.z),sep=Math.abs(alt-main),ahead=p.z+24;
 const segment=Math.floor((p.z-12)/track.period);
 if(sep>9){if(bot.routeSegment===segment){const chosen=bot.route==='branch'?alt:main,other=bot.route==='branch'?main:alt;if(Math.abs(p.x-chosen)<Math.max(11,sep*.72)||Math.abs(p.x-other)>5)return bot.route||'main';}if(Math.abs(p.x-main)+5<Math.abs(p.x-alt))return 'main';if(Math.abs(p.x-alt)+5<Math.abs(p.x-main))return 'branch';return bot.route||'main';}
 if(bot.routeSegment===segment)return bot.route||'main';
 if(Math.abs(track.branch(ahead)-track.center(ahead))<4)return bot.route||'main';
 bot.routeSegment=segment;
 const prefers=(bot.id+segment)%3===0;
 return routeCost(track.branch,p.z,neighbors,prefers)<routeCost(track.center,p.z,neighbors,!prefers)?'branch':'main';
}
function curvature(fn,z){
 const d=4,a=fn(z-d),b=fn(z),c=fn(z+d),s=(c-a)/(2*d);
 return Math.abs(c-2*b+a)/(d*d*Math.pow(1+s*s,1.5));
}
export function botCommand({track,zone,bot,pose,neighbors=[],obstacle=null,surfaceGrip=null}){
 const {p,velocity,heading,yawRate}=pose,speed=Math.hypot(velocity.x,velocity.z),forwardX=Math.sin(heading),forwardZ=Math.cos(heading);
 const course=botRoute(track,p,bot,neighbors);bot.route=course;
 const route=course==='branch'?track.branch:track.center;
 const look=clamp(7+speed*.49,9,21),targetZ=p.z+look,base=route(targetZ);
 const aggression=bot.aggression??.6;
 // Plan braking from available traction and upcoming curvature.
 const grip=Math.min(1,(surfaceGrip??track.surface?.(p.x,p.z,speed)?.grip??.70)/.70);
 const horizon=Math.max(36,Math.min(240,speed*speed/(10.4*Math.max(.2,grip))));
 // On a clear straight ask for full throttle at any current speed.
 let targetSpeed=speed+8;
 for(let d=0;d<=horizon;d+=6){const k=curvature(route,p.z+d),corner=Math.sqrt((course==='branch'?7.3:8.9)*grip/Math.max(.000001,k));targetSpeed=Math.min(targetSpeed,Math.sqrt(corner*corner+2*5.2*grip*d));}
 const routeWidth=course==='branch'?1.65:2.1,preferred=(bot.id%2===0?-1:1)*routeWidth*.65;
 const nearby=neighbors.map(n=>{const dx=n.x-p.x,dz=n.z-p.z;return {...n,forward:dx*forwardX+dz*forwardZ,side:dx*forwardZ-dz*forwardX};}).filter(n=>n.forward>-8&&n.forward<28&&Math.abs(n.side)<8);
 const candidates=[-routeWidth,-routeWidth*.48,0,routeWidth*.48,routeWidth];
 if(nearby.some(n=>n.forward>0&&n.forward<14))candidates.push(-routeWidth-1.0,routeWidth+1.0);
 let best=preferred,bestScore=Infinity;
 for(const lane of candidates){
  let score=Math.abs(lane-preferred)*.17+Math.abs(lane-(bot.lane??preferred))*.47+Math.max(0,Math.abs(lane)-routeWidth)*1.6;
  for(const n of nearby){
   const t=clamp(n.forward/Math.max(5,speed),0,.8),nz=n.z+(n.vz??n.speed??0)*t,nx=n.x+(n.vx??0)*t;
   const gap=Math.abs(nx-(route(nz)+lane));
   const closing=speed-(n.speed||0),ahead=n.forward>0;
   if(ahead&&gap<2.8)score+=(2.8-gap)*(1+Math.max(0,closing)*.3)*clamp((25-n.forward)/12,.1,2.1);
   if(!ahead&&n.forward> -5&&gap<1.6)score+=(1.6-gap)*2.1;
   // Door-to-door pressure is deliberately allowed for aggressive drivers:
   // favour a close parallel line rather than always fleeing the opponent.
   if(aggression>.62&&Math.abs(n.forward)<5.5&&gap>1.65&&gap<3.3)score-=aggression*.65;
  }
  if(obstacle){score+=Math.sign(lane||.001)===obstacle.side?-1.3:2.8;}
  if(score<bestScore){bestScore=score;best=lane;}
 }
 bot.lane=(bot.lane??preferred)+(best-(bot.lane??preferred))*.38;
 let targetX=base+bot.lane;
 bot.tactic=nearby.some(n=>n.forward>0&&n.forward<18&&Math.abs(n.side)<3.6)?'passing':'racing';
 // A slower car directly ahead only forces braking when the chosen passing
 // corridor is genuinely blocked. Close racing and real bumper contact remain.
 for(const n of nearby){const gap=Math.abs(n.x-(route(n.z)+bot.lane)),safe=3.0+speed*.16;
  if(n.forward>0&&n.forward<safe&&gap<1.8){targetSpeed=Math.min(targetSpeed,Math.max(4,(n.speed||0)+(aggression>.7?1.8:.35)+(n.forward-3)*.65));}}
 if(obstacle){bot.tactic='avoid';targetX+=obstacle.side*clamp((15-obstacle.distance)*.29,1.0,3.8);targetSpeed=Math.min(targetSpeed,Math.sqrt(4+2*6.5*Math.max(0,obstacle.distance-2)));}
 else if(aggression>.72&&speed>7&&speed<27&&clearance(zone,p)>17){
  // Brief tactical side pressure against a nearby parallel rival. Use the same
  // steering and acceleration controller; the contact impulse comes solely from
  // Rapier. Avoid head-on rams, tight bends and fighting on the rear line.
  const opponent=nearby.filter(n=>Math.abs(n.forward)<4.1&&Math.abs(n.side)>1.65&&Math.abs(n.side)<3.8&&Math.abs(speed-(n.speed||0))<4.2&&Math.abs(n.x-route(n.z))<routeWidth+1.25).sort((a,b)=>Math.abs(a.forward)-Math.abs(b.forward))[0];
  if(opponent&&curvature(route,p.z+look*.5)<.013){const offset=opponent.x-route(opponent.z)-Math.sign(opponent.side)*1.58;
   const pressureLane=clamp(offset,-routeWidth-.3,routeWidth+.3);
   const localLane=p.x-route(p.z);
   // Only initiate pressure if this moves towards the opponent, never across its nose.
   if((pressureLane-localLane)*opponent.side>0){targetX=base+clamp(localLane+clamp(pressureLane-localLane,-1.2,1.2),-routeWidth-.3,routeWidth+.3);bot.tactic='pressure';targetSpeed=Math.max(targetSpeed,(opponent.speed||0)+.7);}
  }
 }
 // Preview path from the actual position and compensate for lateral velocity.
 const targetHeading=Math.atan2(targetX-p.x,targetZ-p.z),error=Math.atan2(Math.sin(targetHeading-heading),Math.cos(targetHeading-heading));
 const courseYaw=speed>3?Math.atan2(velocity.x,velocity.z):heading,slip=Math.atan2(Math.sin(courseYaw-heading),Math.cos(courseYaw-heading));
 const desired=Math.atan2(2*pose.wheelbase*Math.sin(error-slip*.27),Math.max(5,Math.hypot(targetX-p.x,targetZ-p.z)));
 const rolling=Math.atan(pose.wheelbase*13.8/Math.max(1,speed*speed))+.045;
 const t=clamp((speed*3.6-23)/31,0,1),blend=t*t*(3-2*t);
 const limit=pose.lock+(Math.min(pose.lock,rolling)-pose.lock)*blend;
 let steer=clamp(desired/Math.max(.06,limit)-yawRate*.13,-1,1);
 if(Math.abs(error)>1.15){steer=Math.sign(error);targetSpeed=Math.min(targetSpeed,6);}
 const delta=targetSpeed-speed;
 bot.targetSpeed=targetSpeed;
 return {gas:clamp(delta*.46,0,1),reverse:clamp(-delta*.55,0,1),steer,hand:false};
}
