import {T,R} from './physics-dependencies.js';
import {Vehicle,steeringLimit} from './vehicle.js?v=mt09';
import {makeTrack,tileData,TILE} from './rural-data.js?v=mt21';
import {createRoadPhysics} from './road-physics.js?v=mt09';
import {createDamagePhysics} from './damage-physics.js?v=mt09';
import {createImpacts} from './impacts.js?v=mt09';
import {createRaceSimulation} from './race-simulation.js?v=mt19b';
import {STRIDE,DEBRIS_STRIDE} from './simulation-snapshot.js?v=mt08';
import {Simulation} from './simulation.js?v=mt19';
const ZERO={gas:0,reverse:0,steer:0,hand:false};
const NAMES=['YOU','BORIS','NIKITA','SANYA','MISHKA','VASYA'];
// Headless world. The caller must supply the actual model geometry before use.
export async function createWorkerSimulation({cars,mode='race',damageMode='full',damageMultiplier=1.75,weather={},treeCount=4,plantCount=11}={},emit=()=>{},trace=()=>{}){
 if(!Array.isArray(cars)||cars.length!==6)throw new Error('Six car configurations required');
 trace('Rapier init begin');await R.init();trace('Rapier init done');
 trace('World creation begin');const world=new R.World({x:0,y:-9.81,z:0});
 try{
 const track=makeTrack(),physics=createRoadPhysics(world),tiles=new Set();
 track.isTerrain=physics.isTerrain;
 for(const k of ['wetness','target','override'])if(weather[k]!==undefined)track.weather[k]=weather[k];
 trace('Track ready; cars begin');const entries=cars.map((config,id)=>{
  const vehicle=new Vehicle(world,track);Object.assign(vehicle.tune,config.tune);vehicle.configureGeometry(config.geometry);
  return {id,name:NAMES[id],vehicle,active:true,input:ZERO,route:'main',pace:[.25,.9,.45,0,-.55,-.9][id],maxSpeed:[25.5,26.5,25.9,25.2,24.5,23.8][id],aggression:[.62,.90,.48,.83,.68,.39][id],aiClock:0,stuck:0,recover:0,fallen:0};
 });
 trace('Cars ready; damage begin');const player=entries[0].vehicle;
 const damage=createDamagePhysics(world,entries.map(e=>e.vehicle),{geometry:id=>cars[id].damage,emit});
 const impacts=createImpacts(world,({point,normal,...event})=>emit({type:'impact',point:point.toArray(),normal:normal.toArray(),...event}));
 damage.setMultiplier(damageMultiplier);damage.setMode(damageMode);
 function stream(z,x,positions=[]){
  physics.updateAnchors(positions,{x,z});const wanted=new Map();
  function want(i,j){wanted.set(`${i},${j}`,[i,j]);}
  const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE);
  for(let j=tz-2;j<=tz+3;j++)for(let i=tx-2;i<=tx+2;i++)want(i,j);
  for(const a of physics.anchors){const u=Math.floor(a.x/TILE),v=Math.floor(a.z/TILE);for(let j=v-1;j<=v+1;j++)for(let i=u-1;i<=u+1;i++)want(i,j);}
  for(const [key,[i,j]] of wanted)if(!tiles.has(key)){
   const it=tileData(track,i,j,treeCount,plantCount,{physicsOnly:true});let result;do{result=it.next();}while(!result.done);
   const {grid,props}=result.value,terrain=physics.createTerrain(i,j,grid);physics.registerTerrain(terrain);physics.addTile(key,i,j,terrain,props);tiles.add(key);
  }
  for(const key of tiles)if(!wanted.has(key)){for(const _ of physics.removeTile(key)){}tiles.delete(key);}
  // Synchronous streaming is intentionally provisional; no visual tile dependency.
  while(physics.pumpProps()){}
 }
 function detectObstacle(e,p,heading,speed){
  const origin={x:p.x,y:p.y+.27,z:p.z},range=T.MathUtils.clamp(5+speed*.88,6,26),ray=a=>new R.Ray(origin,{x:Math.sin(a),y:0,z:Math.cos(a)});
  const hit=world.castRayAndGetNormal(ray(heading),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);
  if(!hit||hit.normal.y>.65)return null;
  const sides=[-1,1].map(side=>{const h=world.castRay(ray(heading+side*.47),range,true,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,undefined,e.vehicle.body);return {side,space:h?(h.timeOfImpact??h.toi):range};});
  sides.sort((a,b)=>b.space-a.space);return {distance:hit.timeOfImpact??hit.toi,side:sides[0].side};
 }
 function repair(){impacts.reset();damage.repair();}
 const rules=createRaceSimulation({world,track,player,entries,damage,impacts,repair,stream,detectObstacle,steeringLimit});
 trace('Initial terrain streaming begin');stream(track.spawn.z,track.spawn.x);trace('Initial terrain streaming done; world.step begin');world.step();trace('Initial world.step done; race mode begin');rules.setMode(mode);if(mode==='free')player.reset();trace('Race mode ready');
 const race=Object.create(rules);Object.assign(race,{entries,damage});
 const simulation=new Simulation({world,track,race});
 function reset(){if(rules.mode==='race'){rules.reset();return;}const p=player.body.translation();repair();track.spawn=track.spawnAt(p.z,p.x);stream(track.spawn.z,track.spawn.x);world.step();player.reset();}
 function settings(config){for(let i=0;i<entries.length;i++)Object.assign(entries[i].vehicle.tune,config.tunes[i]);track.weather.target=config.weather.target;track.weather.override=config.weather.override;damage.setMultiplier(config.damageMultiplier);damage.setMode(config.damageMode);}
 function setMode(mode){rules.setMode(mode);}
 function cameraRay({origin,direction,length}){const hit=world.castRay(new R.Ray(origin,direction),length,true,undefined,undefined,undefined,player.body);return hit?(hit.timeOfImpact??hit.toi):null;}
 return {settings,setMode,cameraRay,tick:()=>simulation.tick,step(input,samples=null,dt){const start=samples?performance.now():0;const p=rules.streamFocus;stream(p.z,p.x,entries.filter(e=>e.active).map(e=>e.vehicle.body.translation()));if(!samples)return simulation.step(input,null,dt);const streaming=performance.now()-start;return simulation.step(input,{add(pre,solve,post){samples.push({tick:simulation.tick,streaming,pre,solve,post});}},dt);},snapshotBytes:()=> (entries.length*STRIDE+damage.debrisPoses().length*DEBRIS_STRIDE)*8,snapshot:buffer=>({...simulation.snapshot(buffer),simTime:simulation.time,wetness:track.weather.wetness}),start:rules.start,reset,dispose:()=>world.free()};
 }catch(error){world.free();throw error;}
}
