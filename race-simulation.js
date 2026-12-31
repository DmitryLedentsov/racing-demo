import {START_Z,COUNTDOWN,zoneAt,clearance,decideRound,spawnGrid,botCommand} from './race-core.js?v=drive4';
const ZERO={gas:0,reverse:0,steer:0,hand:false};
// Race rules and AI own their state; presentation is notified through hooks.
export function createRaceSimulation({world,track,player,entries,damage,impacts,repair,stream,detectObstacle,steeringLimit,aiJobs=null,onMode=()=>{},onActive=()=>{},onResetBegin=()=>{},onResetEntry=()=>{},onResetEnd=()=>{},onFree=()=>{},onStart=()=>{}}){
 let planningTick=0;
 let mode='race',phase='ready',time=0,countdown=COUNTDOWN,zone=zoneAt(null,track),reason='',finishOrder=[],contacts=0,pressureDecisions=0,passDecisions=0,contactClock=0;
 const show=(e,on)=>{e.active=on;e.vehicle.body.setEnabled(on);onActive(e,on);};
 function reset(){
  planningTick=0;aiJobs?.reset();time=0;countdown=COUNTDOWN;zone=zoneAt(null,track);phase='ready';reason='';finishOrder=[];contacts=pressureDecisions=passDecisions=contactClock=0;repair();onResetBegin();
  stream(START_Z,track.center(START_Z));
  for(const e of entries){show(e,true);e.input=ZERO;e.vehicle.reset(spawnGrid(track,e.id));e.route='main';e.routeSegment=null;e.lane=undefined;e.tactic='racing';e.aiClock=e.id*.011;e.pendingAI=null;e.stuck=e.recover=e.fallen=0;onResetEntry(e);}
  onResetEnd();
 }
 function setMode(next){
  mode=next==='free'?'free':'race';aiJobs?.reset();for(const e of entries)e.pendingAI=null;onMode(mode);
  if(mode==='free'){repair();phase='free';onFree();for(const e of entries)show(e,e.id===0);return;}
  reset();
 }
 function start(){if(mode==='race'&&phase==='ready'){phase='countdown';countdown=COUNTDOWN;onStart();}}
 function eliminate(e,why='OUTSIDE ZONE'){
  if(!e.active)return;if(e.pendingAI)aiJobs?.cancel(e.pendingAI.id);e.pendingAI=null;show(e,false);finishOrder.push({id:e.id,name:e.name,reason:why,time});
  if(e.id===0){reason=why;phase='lost';}
 }
 function checkOutcome(){
  if(track.fixed){
   // First timing beam crossing wins, even when the last rival has already
   // dropped behind the wall. Resolve close finishes within the physics tick.
   let first=null,best=Infinity;
   for(const e of entries){
    if(!e.active)continue;
    const p=e.vehicle.current.p;
    if(p.z<track.finishZ)continue;
    const prev=e.vehicle.previous?.p??p;
    const f=Math.max(0,Math.min(1,(track.finishZ-prev.z)/Math.max(1e-8,p.z-prev.z)));
    const x=prev.x+f*(p.x-prev.x);
    if(Math.abs(x-track.center(track.finishZ))>5.7){eliminate(e,'MISSED FINISH');continue;}
    if(f<best){best=f;first=e;}
   }
   if(first&&phase==='running'){
    phase=first.id===0?'won':'lost';reason=first.id===0?'FINISH':first.name+' FINISHED FIRST';
    finishOrder.push({id:first.id,name:first.name,reason:'FINISH',time});
   }
   return;
  }
  const result=decideRound(entries,time);
  if(result==='finish'){
   // At the time cap, the actual race leader wins.
   const ranked=entries.filter(e=>e.active).map(e=>({e,margin:clearance(zone,e.vehicle.current.p)})).sort((a,b)=>b.margin-a.margin).map(v=>v.e);
   for(const e of ranked.slice(1))eliminate(e,'TIME LIMIT');
   phase=ranked[0]?.id===0?'won':'lost';reason='TIME LIMIT';
  }else if(result!=='running')phase=result;
 }
 function applyPlan(e,plan){
  if(!plan)return e.input;
  for(const key of ['route','routeSegment','lane','tactic','targetSpeed'])e[key]=plan.bot[key];
  e.input=plan.input;
  if(e.id!==0){if(e.tactic==='pressure')pressureDecisions++;else if(e.tactic==='passing')passDecisions++;}
  return e.input;
 }
 function ai(e,dt){
  e.aiClock-=dt;const v=e.vehicle,speed=Math.max(0,v.speed||0)/3.6;
  if(speed<.75&&e.input.gas>.6)e.stuck+=dt;else e.stuck=Math.max(0,e.stuck-dt*2);
  if(e.stuck>1.3){e.recover=.95;e.stuck=0;}
  if(e.recover>0){if(e.pendingAI)aiJobs?.cancel(e.pendingAI.id);e.pendingAI=null;e.recover-=dt;e.input={gas:0,reverse:.75,steer:e.id%2?-.8:.8,hand:false};return e.input;}
  if(e.pendingAI){
   if(planningTick<e.pendingAI.due)return e.input;
   const plan=aiJobs.join(e.pendingAI.id);e.pendingAI=null;applyPlan(e,plan);
  }
  if(e.aiClock>0)return e.input;e.aiClock+=.075+e.id*.004;
  const p=v.body.translation(),q=v.body.rotation(),vel=v.body.linvel(),heading=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));
  const wb=Math.max(1.9,Math.abs((v.wheels[0].mount.z+v.wheels[1].mount.z-v.wheels[2].mount.z-v.wheels[3].mount.z)*.5));
  const neighbors=entries.filter(n=>n!==e&&n.active).map(n=>{const p=n.vehicle.body.translation(),v=n.vehicle.body.linvel();return {x:p.x,z:p.z,vx:v.x,vz:v.z,speed:Math.hypot(v.x,v.z),id:n.id};});
  const bot={id:e.id,route:e.route,routeSegment:e.routeSegment,lane:e.lane,tactic:e.tactic,aggression:e.aggression,targetSpeed:e.targetSpeed};
  const input={zone:{...zone},bot,pose:{p,velocity:vel,heading,yawRate:v.body.angvel().y,wheelbase:wb,lock:steeringLimit(speed,wb,v.tune.steer)},neighbors,obstacle:detectObstacle(e,p,heading,speed),surfaceGrip:track.surface?.(p.x,p.z,Math.hypot(vel.x,vel.z))?.grip};
  // Fork only plain immutable inputs. Join after two ticks at a fixed point;
  // on a late result compute the identical job locally and discard the reply.
  if(aiJobs&&e.id!==0){e.pendingAI={id:aiJobs.submit(input),due:planningTick+2};return e.input;}
  return applyPlan(e,{bot,input:botCommand({...input,track})});
 }
 function beforeStep(dt,input){
  planningTick++;
  if(track.fixed&&(phase==='won'||phase==='lost'))return ZERO;
  if(mode==='free'){entries[0].input=input;player.step(dt,input);return input;}
  if(phase==='ready'&&input.gas>.25)start();
  if(phase==='countdown'){countdown-=dt;if(countdown<=0){phase='running';time=0;}}
  if(phase==='running')time+=dt;
  const running=phase==='running';
  for(const e of entries){if(!e.active)continue;e.input=e.id===0?(running?input:ZERO):(running?ai(e,dt):ZERO);e.vehicle.step(dt,e.input);}
  return running?input:ZERO;
 }
 function afterStep(dt){
  const record=damage.mode==='off'?null:damage.record,threshold=1.6/Math.sqrt(damage.multiplier);
  if(mode==='free'){
   impacts.scan([player],dt,record,threshold);damage.step(dt);player.afterStep();
   const p=player.current.p;
   if(track.fixed&&track.outside(p.x,p.z)){
    const spawn=track.spawnAt(Math.max(4,Math.min(track.finishZ-40,p.z)));
    if(p.z>track.finishZ)spawn.yaw+=Math.PI;
    player.reset(spawn);
   }
   return;
  }
  if(phase==='running')impacts.scan(entries.filter(e=>e.active).map(e=>e.vehicle),dt,record,threshold);
  damage.step(dt);
  // Snapshot after collision/damage processing, before any elimination.
  for(const e of entries)if(e.active)e.vehicle.afterStep();
  if(phase==='running'){let leader=null;for(const e of entries)if(e.active&&(!leader||e.vehicle.current.p.z>leader.vehicle.current.p.z))leader=e;if(leader){zone=zoneAt({id:leader.id,z:leader.vehicle.current.p.z,speed:(leader.vehicle.speed||0)/3.6},track,zone);}}
  for(const e of entries){if(!e.active)continue;if(phase!=='running')continue;
   const p=e.vehicle.current.p,q=e.vehicle.current.q,upright=1-2*(q.x*q.x+q.z*q.z);
   if(upright<.27||p.y<track.height(p.x,p.z)-3)e.fallen+=dt;else e.fallen=0;
   if(track.fixed&&track.outside(p.x,p.z))eliminate(e,'OFF STAGE');else if(clearance(zone,p)<0)eliminate(e,'OUTSIDE ZONE');else if(e.fallen>1.6)eliminate(e,'ROLLED OVER');
  }
  if(phase==='running'){contactClock+=dt;if(contactClock>.08){contactClock=0;const active=entries.filter(e=>e.active);for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++){const a=active[i].vehicle,b=active[j].vehicle,p=a.current.p,q=b.current.p;if(Math.hypot(p.x-q.x,p.z-q.z)>6)continue;world.contactPair(a.collider,b.collider,manifold=>{if(manifold.numContacts()>0)contacts++;});}}checkOutcome();}
  if(track.fixed&&(phase==='won'||phase==='lost')){
   for(const e of entries)if(e.active)e.vehicle.body.setEnabled(false);
  }
 }
 return {reset,start,setMode,beforeStep,afterStep,reviewPilot(dt){return phase==='running'?ai(entries[0],dt):ZERO;},eliminatePlayer(why){eliminate(entries[0],why);},get mode(){return mode;},get phase(){return phase;},get countdown(){return countdown;},get reason(){return reason;},get finishOrder(){return finishOrder.slice();},get zone(){return zone;},get streamFocus(){const active=entries.filter(e=>e.active);if(!active.length)return player.body.translation();const p=active.map(e=>e.vehicle.body.translation());return {x:(Math.min(...p.map(v=>v.x))+Math.max(...p.map(v=>v.x)))/2,z:(Math.min(...p.map(v=>v.z))+Math.max(...p.map(v=>v.z)))/2};},get time(){return time;},get state(){return {mode,phase,time,zone:{...zone},active:entries.filter(e=>e.active).map(e=>e.id),positions:entries.map(e=>({id:e.id,active:e.active,p:e.vehicle.body.translation(),speed:e.vehicle.speed,route:e.route,targetSpeed:e.targetSpeed,lane:e.lane,tactic:e.tactic})),finishOrder:finishOrder.slice(),combat:{contacts,pressureDecisions,passDecisions,...impacts.stats}};}};
}
