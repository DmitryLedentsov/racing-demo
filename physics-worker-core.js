import {rutsFor} from './soft-ground.js';
import {T,R} from './physics-dependencies.js';
import {Vehicle,steeringLimit} from './vehicle.js?v=profiler1';
import {makeTrack} from './rural-data.js?v=northwood32';
import {createPhysicsStream} from './physics-stream.js?v=join1';
import {createRoadPhysics} from './road-physics.js?v=rain2';
import {createDamagePhysics} from './damage-physics.js?v=physics-audit1';
import {createImpacts} from './impacts.js?v=physics-audit1';
import {createRaceSimulation} from './race-simulation.js?v=join1';
import {STRIDE,DEBRIS_STRIDE} from './simulation-snapshot.js?v=mt08';
import {createPhysicsAIPool} from './physics-ai-pool.js';
import {Simulation,STEP} from './simulation.js?v=air1';
const ZERO={gas:0,reverse:0,steer:0,hand:false};
const NAMES=['YOU','BORIS','NIKITA','SANYA','MISHKA','VASYA'];
// Headless world. The caller must supply the actual model geometry before use.
export async function createWorkerSimulation({cars,mode='race',damageMode='full',damageMultiplier=1.75,weather={},air={},treeCount=4,plantCount=11,mapId='rural',survey,roadMasks,tilePort,aiPorts=[]}={},emit=()=>{},trace=()=>{},onFailure=error=>{throw error;}){
 if(!Array.isArray(cars)||cars.length!==6)throw new Error('Six car configurations required');
 if(!tilePort)throw Error('Missing terrain port');
 let terrain,aiJobs;
 trace('Rapier init begin');await R.init();trace('Rapier init done');
 trace('World creation begin');const world=new R.World({x:0,y:-9.81,z:0});world.timestep=STEP;
 try{
 const track=makeTrack(mapId,{survey,roadMasks}),physics=createRoadPhysics(world);
 track.isTerrain=physics.isTerrain;track.air.configure(air);
 for(const k of ['cover','wetness','target','override'])if(weather[k]!==undefined)track.weather[k]=weather[k];
 trace('Track ready; cars begin');const entries=cars.map((config,id)=>{
  const vehicle=new Vehicle(world,track);Object.assign(vehicle.tune,config.tune);vehicle.configureGeometry(config.geometry);
  return {id,name:NAMES[id],vehicle,active:true,input:ZERO,route:'main',pace:[.25,.9,.45,0,-.55,-.9][id],aggression:[.62,.90,.48,.83,.68,.39][id],aiClock:0,stuck:0,recover:0,fallen:0};
 });
 trace('Cars ready; damage begin');const player=entries[0].vehicle;
 const damage=createDamagePhysics(world,entries.map(e=>e.vehicle),{geometry:id=>cars[id].damage,emit});
 const impacts=createImpacts(world,({point,normal,...event})=>emit({type:'impact',point:point.toArray(),normal:normal.toArray(),tick:simulation.tick+1,...event}),{classifyCollider:collider=>physics.isTerrain(collider)?'terrain':'prop'});
 damage.setMultiplier(damageMultiplier);damage.setMode(damageMode);
 terrain=createPhysicsStream(physics,tilePort,{treeCount,plantCount,hasTile:track.hasTile},onFailure);
 function prepare(reset=false){
  const active=[];
  for(const e of entries)if(e.active)active.push(e.vehicle.current.p);
  return terrain.plan(active,player.current.p,reset);
 }
 function detectObstacle(e,p,heading,speed){
  const origin={x:p.x,y:p.y+.27,z:p.z},range=T.MathUtils.clamp(5+speed*.88,6,26),ray=a=>new R.Ray(origin,{x:Math.sin(a),y:0,z:Math.cos(a)});
  const hit=world.castRayAndGetNormal(ray(heading),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);
  if(!hit||hit.normal.y>.65)return null;
  const sides=[-1,1].map(side=>{const h=world.castRay(ray(heading+side*.47),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);return {side,space:h?(h.timeOfImpact??h.toi):range};});
  sides.sort((a,b)=>b.space-a.space);return {distance:hit.timeOfImpact??hit.toi,side:sides[0].side};
 }
 function repair(){impacts.reset();damage.repair();rutsFor(track).clear();}
 if(aiPorts.length)aiJobs=createPhysicsAIPool(track,aiPorts);
 const rules=createRaceSimulation({world,track,player,entries,damage,impacts,repair,stream:()=>{},detectObstacle,steeringLimit,aiJobs});
 // Use the actual starting grid, not the centre of a visual chunk window.
 rules.setMode(mode);
 if(mode==='free')player.reset();
 trace('Waiting for collision tiles');
 prepare(true);await terrain.ready;
 world.step();
 if(mode==='free')player.reset();else rules.reset();
 trace('Race mode ready');
 const race=Object.create(rules);Object.assign(race,{entries,damage});
 const simulation=new Simulation({world,track,race});
 function reset(){
  if(rules.mode==='race')rules.reset();
  else{
   const p=player.body.translation();repair();
   track.spawn=track.spawnAt(p.z,p.x);player.reset();
  }
  prepare(true);
 }
 function settings(config){if(config.air)track.air.configure(config.air);for(let i=0;i<entries.length;i++)Object.assign(entries[i].vehicle.tune,config.tunes[i]);track.weather.cover=config.weather.cover??0;track.weather.target=config.weather.target;track.weather.override=config.weather.override;damage.setMultiplier(config.damageMultiplier);damage.setMode(config.damageMode);}
 function setMode(mode){rules.setMode(mode);prepare(true);}
 function cameraRay({origin,direction,length}){const hit=world.castRay(new R.Ray(origin,direction),length,true,undefined,undefined,undefined,player.body);return hit?(hit.timeOfImpact??hit.toi):null;}
 return {
  settings,setMode,cameraRay,prepare,plannerFailed:index=>aiJobs?.fail(index),streamStatus:()=>({...terrain.status(),colliders:world.colliders.len(),bodies:world.bodies.len(),planning:aiJobs?.stats()}),
  tick:()=>simulation.tick,
  step(input,samples=null){
   if(terrain.blocked)throw Error('Terrain not ready');
   return simulation.step(input,samples?{add(pre,solve,post){
    samples.push({tick:simulation.tick,streaming:0,pre,solve,post});
   }}:null);
  },
  snapshotBytes:()=> (entries.length*STRIDE+damage.looseCount*DEBRIS_STRIDE)*8,
  snapshot:buffer=>({...simulation.snapshot(buffer),simTime:simulation.time,wetness:track.weather.wetness,air:{...track.air.config,wakes:track.air.wakeCount}}),
  start:rules.start,reset,dispose(){aiJobs?.dispose();terrain.close();world.free();}
 };
 }catch(error){aiJobs?.dispose();terrain?.close();world.free();throw error;}
}
