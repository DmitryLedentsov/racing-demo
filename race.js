import {rutsFor} from './soft-ground.js';
import {createBoundaryMaterial} from './effect-materials.js';
import * as T from 'three';
import R from 'rapier';
import {createDamage} from './damage.js?v=wgperf1';
import {createImpacts} from './impacts.js?v=physics-audit1';
import {Vehicle,steeringLimit} from './vehicle.js?v=cars2';
import {clearance} from './race-core.js?v=drive3';
import {createRaceSimulation} from './race-simulation.js?v=join1';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),ZERO={gas:0,reverse:0,steer:0,hand:false};
const COLORS=[0xf1dfb8,0x93aeb5,0xb79579,0xa5ad7f,0x9990a9,0xc0a67e];
const NAMES=['YOU','BORIS','NIKITA','SANYA','MISHKA','VASYA'];
const clamp=T.MathUtils.clamp;
function makeBoundary(scene,groundHeight,nodeMaterials){
 const N=100,p=new Float32Array((N+1)*2*3),uv=new Float32Array((N+1)*2*2),ix=[],line=new Float32Array((N+1)*3);
 for(let i=0;i<=N;i++){uv.set([i/N,0,i/N,1],i*4);if(i<N){const k=i*2;ix.push(k,k+1,k+2,k+1,k+3,k+2);}}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setIndex(ix);
 const mat=createBoundaryMaterial(nodeMaterials);
 const wall=new T.Mesh(g,mat);wall.frustumCulled=false;wall.renderOrder=2;
 const lg=new T.BufferGeometry();lg.setAttribute('position',new T.BufferAttribute(line,3).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));const rim=new T.Line(lg,new T.LineBasicMaterial({color:0xff9b54,transparent:true,opacity:.88,depthWrite:false}));rim.frustumCulled=false;rim.renderOrder=3;
 const group=new T.Group();group.add(wall,rim);scene.add(group);group.visible=false;
 let lastX,lastRear;
 return {group,update(zone,time){
  mat.uniforms.time.value=time;
  if(lastX===zone.x&&lastRear===zone.rear)return;
  lastX=zone.x;lastRear=zone.rear;
  for(let i=0;i<=N;i++){const x=zone.x+(i/N-.5)*620,z=zone.rear,y=groundHeight(x,z)+.13;p.set([x,y,z,x,y+5.0,z],i*6);line.set([x,y+.025,z],i*3);}g.attributes.position.needsUpdate=true;lg.attributes.position.needsUpdate=true;}};
}
export function createRace({world,track,scene,player,car,district,ui,initialFree=false,nodeMaterials=false,onMap=()=>false,onReset=()=>{},onMode=()=>{},onImpact=()=>{}}){
 const entries=[{id:0,name:NAMES[0],vehicle:player,active:true,input:ZERO,view:null,route:'main',pace:.25,aggression:.62,aiClock:0,stuck:0,recover:0,fallen:0}];
 for(let id=1;id<=5;id++){const vehicle=new Vehicle(world,track),view=car.createRival(vehicle,COLORS[id]);entries.push({id,name:NAMES[id],vehicle,view,active:true,input:ZERO,route:'main',pace:[0,.9,.45,0,-.55,-.9][id],aggression:[0,.90,.48,.83,.68,.39][id],aiClock:0,stuck:0,recover:0,fallen:0});}
 const boundary=makeBoundary(scene,district.groundHeight,nodeMaterials);
 const damage=createDamage(world,scene,entries,car,nodeMaterials);
 const impacts=createImpacts(world,onImpact,{legacyYaw:true});
 function repair(){impacts.reset();damage.repair();rutsFor(track).clear();}
 let uiClock=0;
 const setText=(el,value)=>{if(el.textContent!==value)el.textContent=value;};
 function detectObstacle(e,p,heading,speed){
  const origin=V(p.x,p.y+.27,p.z),range=clamp(5+speed*.88,6,26),dir=V(Math.sin(heading),0,Math.cos(heading));
  const hit=world.castRayAndGetNormal(new R.Ray(origin,dir),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);
  if(!hit||hit.normal.y>.65)return null;
  const distance=hit.timeOfImpact??hit.toi;
  // Sample both escape lines, choosing the one with more free distance.
  const sides=[-1,1].map(side=>{const a=heading+side*.47,h=world.castRay(new R.Ray(origin,V(Math.sin(a),0,Math.cos(a))),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);return {side,space:h?(h.timeOfImpact??h.toi):range};});
  sides.sort((a,b)=>b.space-a.space);return {distance,side:sides[0].side};
 }
 const sim=createRaceSimulation({world,track,player,entries,damage,impacts,repair,stream:(z,x)=>district.stream(z,x,true),detectObstacle,steeringLimit,onMode,
  onActive:(e,on)=>e.view?.visible(on),onResetBegin:()=>{uiClock=1;},onResetEntry:e=>e.view?.update(e.vehicle.pose(1),ZERO),
  onResetEnd:()=>{boundary.group.visible=true;boundary.update(sim.zone,sim.time);onReset();updateUI();},
  onFree:()=>{boundary.group.visible=false;car.updateRivalLights([],player.current.p);},onStart:updateUI});
 function setMode(next){sim.setMode(next);ui.root.hidden=sim.mode==='free';}
 function updateUI(frame){
  const {mode,phase,zone,countdown,reason,finishOrder,time:simTime}=frame?.race??sim;
  const display=frame?.entries??entries;
  if(mode==='free')return;
  const playerPosition=frame?.player.position??player.body.translation(),alive=display.filter(e=>e.active).length,m=clearance(zone,playerPosition);
  setText(ui.count,alive+' / '+entries.length);const rank=1+display.filter(e=>e.active&&e.id!==0&&(e.vehicle.position??e.vehicle.body.translation()).z>playerPosition.z).length;setText(ui.speed,rank+' / '+alive);setText(ui.margin,Math.max(0,Math.round(m))+' M');const marginColor=m<15?'rgb(255, 139, 103)':'';if(ui.margin.style.color!==marginColor)ui.margin.style.color=marginColor;
  setText(ui.phase,phase==='ready'?(track.fixed?'PINEVALE · 8.22 KM':'CHASE THE LEADER'):phase==='countdown'?String(Math.max(1,Math.ceil(countdown))):phase==='running'?m<15?'FLOOR IT!':'RACE FOR THE LEAD':phase==='won'?'YOU WIN':'ELIMINATED');
  if(ui.message.hidden!==(phase==='running'))ui.message.hidden=phase==='running';setText(ui.message,phase==='ready'?'W / START RUN':phase==='countdown'?'GET READY':phase==='won'?(track.fixed?'FINISH · '+Math.floor(simTime/60)+':'+(simTime%60).toFixed(2).padStart(5,'0')+' · R TO RESTART':'LAST CAR STANDING · R TO RESTART'):phase==='lost'?reason+' · R TO RESTART':'');
  const hideStart=phase!=='ready'&&phase!=='won'&&phase!=='lost';if(ui.start.hidden!==hideStart)ui.start.hidden=hideStart;setText(ui.start,phase==='ready'?'START RUN':'RESTART');
  if(ui.root.dataset.phase!==phase)ui.root.dataset.phase=phase;
  setText(ui.feed,finishOrder.slice(-2).map(e=>e.name+' · '+e.reason).join('   /   '));
  const mapData={zone:{...zone},track,entries:display.filter(e=>e.active||e.id===0).map(e=>{const p=e.vehicle.position??e.vehicle.body.translation();return {id:e.id,x:p.x,z:p.z,color:e.id===0?0xfff1c8:COLORS[e.id]};})};
  onMap(mapData);
 }
 function update(dt,alpha,frame){
  const {mode,zone,time}=frame?.race??sim;
  damage.update(frame?.debris,dt);
  boundary.group.visible=mode==='race';
  if(frame)for(const e of entries){const display=frame.entries.find(x=>x.id===e.id);if(e.id)e.view.visible(mode==='race'&&!!display?.active);}
  if(mode==='free')return;
  for(const e of entries){const display=frame?.entries.find(x=>x.id===e.id)??e;if(e.id&&display.active)e.view.update(display.vehicle.pose(alpha),display.input,display.vehicle); }car.updateRivalLights(entries.filter(e=>e.id&&(frame?.entries.find(x=>x.id===e.id)?.active??e.active)).map(e=>e.view),(frame?.player.current.p??player.current.p));
  uiClock+=dt;if(uiClock>.10){uiClock=0;boundary.update(zone,time);updateUI(frame);}
 }
 ui.start.onclick=()=>{ui.start.blur();if(sim.phase==='won'||sim.phase==='lost')sim.reset();sim.start();};
 setMode(initialFree?'free':'race');
 return Object.defineProperties({entries,damage,repair,reset:sim.reset,start:sim.start,setMode,beforeStep:sim.beforeStep,afterStep:sim.afterStep,update,reviewPilot:sim.reviewPilot,eliminatePlayer:sim.eliminatePlayer},Object.fromEntries(['mode','phase','zone','streamFocus','time','state','countdown','reason'].map(key=>[key,{enumerable:true,get:()=>sim[key]}])));
}
