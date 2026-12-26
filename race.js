import * as T from 'three';
import R from 'rapier';
import {createDamage} from './damage.js?v=20261226tires1';
import {createImpacts} from './impacts.js?v=20261226rap3';
import {Vehicle,steeringLimit} from './vehicle.js?v=20261226collision1';
import {START_Z,COUNTDOWN,ROUND_LIMIT,zoneAt,clearance,decideRound,spawnGrid,botCommand} from './race-core.js?v=20261225v';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),ZERO={gas:0,reverse:0,steer:0,hand:false};
const COLORS=[0xf1dfb8,0x93aeb5,0xb79579,0xa5ad7f,0x9990a9,0xc0a67e];
const NAMES=['YOU','BORIS','NIKITA','SANYA','MISHKA','VASYA'];
const clamp=T.MathUtils.clamp;
function makeBoundary(scene,groundHeight){
 const N=100,p=new Float32Array((N+1)*2*3),uv=new Float32Array((N+1)*2*2),ix=[],line=new Float32Array((N+1)*3);
 for(let i=0;i<=N;i++){uv.set([i/N,0,i/N,1],i*4);if(i<N){const k=i*2;ix.push(k,k+1,k+2,k+1,k+3,k+2);}}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3).setUsage(T.DynamicDrawUsage));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setIndex(ix);
 const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{time:{value:0}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform float time;varying vec2 vUv;void main(){float stripe=.6+.4*sin(vUv.x*6.283*60.-time*2.);float edge=pow(1.-vUv.y,4.);float a=(.055+.23*edge)*stripe*(1.-smoothstep(.72,1.,vUv.y));gl_FragColor=vec4(1.,.34,.12,a);}'});
 const wall=new T.Mesh(g,mat);wall.frustumCulled=false;wall.renderOrder=2;
 const lg=new T.BufferGeometry();lg.setAttribute('position',new T.BufferAttribute(line,3).setUsage(T.DynamicDrawUsage));const rim=new T.Line(lg,new T.LineBasicMaterial({color:0xff9b54,transparent:true,opacity:.88,depthWrite:false}));rim.frustumCulled=false;rim.renderOrder=3;
 const group=new T.Group();group.add(wall,rim);scene.add(group);group.visible=false;
 let lastX,lastRear;
 return {group,update(zone,time){
  mat.uniforms.time.value=time;
  if(lastX===zone.x&&lastRear===zone.rear)return;
  lastX=zone.x;lastRear=zone.rear;
  for(let i=0;i<=N;i++){const x=zone.x+(i/N-.5)*620,z=zone.rear,y=groundHeight(x,z)+.13;p.set([x,y,z,x,y+5.0,z],i*6);line.set([x,y+.025,z],i*3);}g.attributes.position.needsUpdate=true;lg.attributes.position.needsUpdate=true;}};
}
function drawMap(canvas,zone,entries,track){
 const c=canvas.getContext('2d'),W=canvas.width,H=canvas.height,scale=(H-22)/(zone.length+38),centerZ=zone.z-zone.length*.34,px=x=>W/2+(x-zone.x)*scale,py=z=>H/2-(z-centerZ)*scale;
 c.clearRect(0,0,W,H);c.fillStyle='#171418dc';c.fillRect(0,0,W,H);
 const rearY=py(zone.rear);c.fillStyle='#e65d3b35';c.fillRect(0,rearY,W,H-rearY);
 c.strokeStyle='#cbaa7b70';c.lineWidth=2.8;
 for(const fn of [track.center,track.branch]){c.beginPath();for(let i=0;i<=64;i++){const z=zone.rear-15+i*(zone.length+55)/64,x=px(fn(z)),y=py(z);if(i)c.lineTo(x,y);else c.moveTo(x,y);}c.stroke();}
 c.strokeStyle='#ef965c';c.lineWidth=2;c.beginPath();c.moveTo(0,rearY);c.lineTo(W,rearY);c.stroke();
 c.setLineDash([3,5]);c.strokeStyle='#e6d3ad60';c.beginPath();c.moveTo(0,py(zone.z));c.lineTo(W,py(zone.z));c.stroke();c.setLineDash([]);
 for(const e of entries){if(!e.active&&e.id!==0)continue;const p=e.vehicle.body.translation(),x=clamp(px(p.x),5,W-5),y=clamp(py(p.z),5,H-5);c.fillStyle=e.id===0?'#fff1c8':'#'+COLORS[e.id].toString(16).padStart(6,'0');c.beginPath();c.arc(x,y,e.id===0?4:3,0,Math.PI*2);c.fill();if(e.id===0||e.id===zone.leaderId){c.strokeStyle=e.id===0?'#252025':'#ef965c';c.lineWidth=1.5;c.stroke();}}
}
export function createRace({world,track,scene,player,car,district,ui,initialFree=false,onReset=()=>{},onMode=()=>{},onImpact=()=>{}}){
 const entries=[{id:0,name:NAMES[0],vehicle:player,active:true,input:ZERO,view:null,route:'main',pace:.25,maxSpeed:25.5,aggression:.62,aiClock:0,stuck:0,recover:0,fallen:0}];
 for(let id=1;id<=5;id++){const vehicle=new Vehicle(world,track),view=car.createRival(vehicle,COLORS[id]);entries.push({id,name:NAMES[id],vehicle,view,active:true,input:ZERO,route:'main',pace:[0,.9,.45,0,-.55,-.9][id],maxSpeed:[0,26.5,25.9,25.2,24.5,23.8][id],aggression:[0,.90,.48,.83,.68,.39][id],aiClock:0,stuck:0,recover:0,fallen:0});}
 const boundary=makeBoundary(scene,district.groundHeight);
 const damage=createDamage(world,scene,entries,car);
 const impacts=createImpacts(world,onImpact);
 function repair(){impacts.reset();damage.repair();}
 let mode='race',phase='ready',time=0,countdown=COUNTDOWN,zone=zoneAt(null,track),uiClock=0,reason='',finishOrder=[],lastBoundary=null,contacts=0,pressureDecisions=0,passDecisions=0,contactClock=0;
 const show=(e,on)=>{e.active=on;e.vehicle.body.setEnabled(on);e.view?.visible(on);};
 function reset(){
  time=0;countdown=COUNTDOWN;zone=zoneAt(null,track);phase='ready';reason='';finishOrder=[];lastBoundary=null;contacts=pressureDecisions=passDecisions=contactClock=0;repair();uiClock=1;
  district.stream(START_Z,track.center(START_Z));
  for(const e of entries){show(e,true);e.input=ZERO;e.vehicle.reset(spawnGrid(track,e.id));e.route='main';e.routeSegment=null;e.lane=undefined;e.tactic='racing';e.aiClock=0;e.stuck=e.recover=e.fallen=0;e.view?.update(e.vehicle.pose(1),ZERO);}
  boundary.group.visible=true;boundary.update(zone,time);
  onReset();updateUI();
 }
 function setMode(next){
  mode=next==='free'?'free':'race';onMode(mode);
  if(mode==='free'){repair();phase='free';boundary.group.visible=false;car.updateRivalLights([],player.current.p);for(const e of entries)show(e,e.id===0);ui.root.hidden=true;return;}
  reset();ui.root.hidden=false;
 }
 function start(){if(mode==='race'&&phase==='ready'){phase='countdown';countdown=COUNTDOWN;updateUI();}}
 function eliminate(e,why='OUTSIDE ZONE'){
  if(!e.active)return;show(e,false);finishOrder.push({id:e.id,name:e.name,reason:why,time});
  if(e.id===0){reason=why;phase='lost';}
 }
 function checkOutcome(){
  const result=decideRound(entries,time);
  if(result==='finish'){
   // At the time cap, the actual race leader wins.
   const ranked=entries.filter(e=>e.active).map(e=>({e,margin:clearance(zone,e.vehicle.current.p)})).sort((a,b)=>b.margin-a.margin).map(v=>v.e);
   for(const e of ranked.slice(1))eliminate(e,'TIME LIMIT');
   phase=ranked[0]?.id===0?'won':'lost';reason='TIME LIMIT';
  }else if(result!=='running')phase=result;
 }
 function detectObstacle(e,p,heading,speed){
  const origin=V(p.x,p.y+.27,p.z),range=clamp(5+speed*.88,6,26),dir=V(Math.sin(heading),0,Math.cos(heading));
  const hit=world.castRayAndGetNormal(new R.Ray(origin,dir),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);
  if(!hit||hit.normal.y>.65)return null;
  const distance=hit.timeOfImpact??hit.toi;
  // Sample both escape lines, choosing the one with more free distance.
  const sides=[-1,1].map(side=>{const a=heading+side*.47,h=world.castRay(new R.Ray(origin,V(Math.sin(a),0,Math.cos(a))),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);return {side,space:h?(h.timeOfImpact??h.toi):range};});
  sides.sort((a,b)=>b.space-a.space);return {distance,side:sides[0].side};
 }
 function ai(e,dt){
  e.aiClock-=dt;const v=e.vehicle,p=v.body.translation(),q=v.body.rotation(),vel=v.body.linvel(),speed=Math.hypot(vel.x,vel.z),heading=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));
  if(speed<.75&&e.input.gas>.6)e.stuck+=dt;else e.stuck=Math.max(0,e.stuck-dt*2);
  if(e.stuck>1.3){e.recover=.95;e.stuck=0;}
  if(e.recover>0){e.recover-=dt;e.input={gas:0,reverse:.75,steer:e.id%2?-.8:.8,hand:false};return e.input;}
  if(e.aiClock>0)return e.input;e.aiClock=.075+e.id*.004;
  const wb=Math.max(1.9,Math.abs((v.wheels[0].mount.z+v.wheels[1].mount.z-v.wheels[2].mount.z-v.wheels[3].mount.z)*.5));
  const neighbors=entries.filter(n=>n!==e&&n.active).map(n=>{const p=n.vehicle.body.translation(),v=n.vehicle.body.linvel();return {x:p.x,z:p.z,vx:v.x,vz:v.z,speed:Math.hypot(v.x,v.z),id:n.id};});
  e.input=botCommand({track,zone,bot:e,pose:{p,velocity:vel,heading,yawRate:v.body.angvel().y,wheelbase:wb,lock:steeringLimit(speed,wb,v.tune.steer)},neighbors,obstacle:detectObstacle(e,p,heading,speed)});
  if(e.id!==0){if(e.tactic==='pressure')pressureDecisions++;else if(e.tactic==='passing')passDecisions++;}
  return e.input;
 }
 function beforeStep(dt,input){
  if(mode==='free'){player.step(dt,input);return input;}
  if(phase==='ready'&&input.gas>.25)start();
  if(phase==='countdown'){countdown-=dt;if(countdown<=0){phase='running';time=0;}}
  if(phase==='running')time+=dt;
  const running=phase==='running';
  for(const e of entries){if(!e.active)continue;e.input=e.id===0?(running?input:ZERO):(running?ai(e,dt):ZERO);e.vehicle.step(dt,e.input);}
  return running?input:ZERO;
 }
 function afterStep(dt){
  const record=damage.mode==='off'?null:damage.record,threshold=1.6/Math.sqrt(damage.multiplier);
  if(mode==='free'){impacts.scan([player],dt,record,threshold);damage.step(dt);player.afterStep();return;}
  if(phase==='running')impacts.scan(entries.filter(e=>e.active).map(e=>e.vehicle),dt,record,threshold);
  damage.step(dt);
  // Snapshot after collision/damage processing, before any elimination.
  for(const e of entries)if(e.active)e.vehicle.afterStep();
  if(phase==='running'){let leader=null;for(const e of entries)if(e.active&&(!leader||e.vehicle.current.p.z>leader.vehicle.current.p.z))leader=e;if(leader){zone=zoneAt({id:leader.id,z:leader.vehicle.current.p.z,speed:(leader.vehicle.speed||0)/3.6},track,zone);}}
  for(const e of entries){if(!e.active)continue;if(phase!=='running')continue;
   const p=e.vehicle.current.p,q=e.vehicle.current.q,upright=1-2*(q.x*q.x+q.z*q.z);
   if(upright<.27||p.y<track.height(p.x,p.z)-3)e.fallen+=dt;else e.fallen=0;
   if(clearance(zone,p)<0)eliminate(e,'OUTSIDE ZONE');else if(e.fallen>1.6)eliminate(e,'ROLLED OVER');
  }
  if(phase==='running'){contactClock+=dt;if(contactClock>.08){contactClock=0;const active=entries.filter(e=>e.active);for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++){const a=active[i].vehicle,b=active[j].vehicle,p=a.current.p,q=b.current.p;if(Math.hypot(p.x-q.x,p.z-q.z)>6)continue;world.contactPair(a.collider,b.collider,manifold=>{if(manifold.numContacts()>0)contacts++;});}}checkOutcome();}
 }
 function updateUI(){
  if(mode==='free')return;
  const playerPosition=player.body.translation(),alive=entries.filter(e=>e.active).length,m=clearance(zone,playerPosition);
  ui.count.textContent=alive+' / '+entries.length;const rank=1+entries.filter(e=>e.active&&e.id!==0&&e.vehicle.body.translation().z>playerPosition.z).length;ui.speed.textContent=rank+' / '+alive;ui.margin.textContent=Math.max(0,Math.round(m))+' M';ui.margin.style.color=m<15?'#ff8b67':'';
  ui.phase.textContent=phase==='ready'?'CHASE THE LEADER':phase==='countdown'?String(Math.max(1,Math.ceil(countdown))):phase==='running'?m<15?'FLOOR IT!':'RACE FOR THE LEAD':phase==='won'?'YOU WIN':'ELIMINATED';
  ui.message.hidden=phase==='running';ui.message.textContent=phase==='ready'?'W / START RUN':phase==='countdown'?'GET READY':phase==='won'?'LAST CAR STANDING · R TO RESTART':phase==='lost'?reason+' · R TO RESTART':'';
  ui.start.hidden=phase!=='ready'&&phase!=='won'&&phase!=='lost';ui.start.textContent=phase==='ready'?'START RUN':'RESTART';
  ui.root.dataset.phase=phase;
  ui.feed.textContent=finishOrder.slice(-2).map(e=>e.name+' · '+e.reason).join('   /   ');
  drawMap(ui.map,zone,entries,track);
 }
 function update(dt,alpha){
  damage.update();
  if(mode==='free')return;
  for(const e of entries){if(e.id&&e.active)e.view.update(e.vehicle.pose(alpha),e.input);}car.updateRivalLights(entries.filter(e=>e.id&&e.active).map(e=>e.view),player.current.p);
  uiClock+=dt;if(uiClock>.10){uiClock=0;boundary.update(zone,time);updateUI();}
 }
 ui.start.onclick=()=>{ui.start.blur();if(phase==='won'||phase==='lost')reset();start();};
 setMode(initialFree?'free':'race');
 return {entries,damage,repair,reset,start,setMode,beforeStep,afterStep,update,reviewPilot(dt){return phase==='running'?ai(entries[0],dt):ZERO;},eliminatePlayer(why){eliminate(entries[0],why);},get mode(){return mode;},get phase(){return phase;},get zone(){return zone;},get streamFocus(){const active=entries.filter(e=>e.active);if(!active.length)return player.body.translation();const p=active.map(e=>e.vehicle.body.translation());return {x:(Math.min(...p.map(v=>v.x))+Math.max(...p.map(v=>v.x)))/2,z:(Math.min(...p.map(v=>v.z))+Math.max(...p.map(v=>v.z)))/2};},get time(){return time;},get state(){return {mode,phase,time,zone:{...zone},active:entries.filter(e=>e.active).map(e=>e.id),positions:entries.map(e=>({id:e.id,active:e.active,p:e.vehicle.body.translation(),speed:e.vehicle.speed,route:e.route,targetSpeed:e.targetSpeed,lane:e.lane,tactic:e.tactic})),finishOrder:finishOrder.slice(),combat:{contacts,pressureDecisions,passDecisions,...impacts.stats}};}};
}
