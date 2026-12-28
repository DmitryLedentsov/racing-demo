import {parentPort} from 'node:worker_threads';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {T,R} from '../physics-dependencies.js';
import {Vehicle} from '../vehicle.js';
import {vehicleSpecs} from '../vehicle-specs.js';
import {surfaces,resolveSurface,createSurfaceWeather,weatherSurface} from '../surface-physics.js';
import {makeTrack,tileData,TILE,SEG} from '../rural-data.js';
import {createRoadPhysics} from '../road-physics.js';
import {tireForces} from '../tire-models.js';
import {createWorkerPlayback} from '../worker-playback.js';
import {createImpacts} from '../impacts.js';
import {createSceneryBatches} from '../scenery-batches.js';
const dt=1/120,ZERO={gas:0,reverse:0,steer:0,hand:false};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
await R.init();
const metrics={com:{},surfaces:{},topSpeed:{}};
const models=JSON.parse(readFileSync(new URL('./mt-vehicle-geometry.json',import.meta.url)));
function fixture(profile='impala',surface='asphalt',model='brush'){
 const world=new R.World(V(0,-9.81,0));world.timestep=dt;
 const floor=world.createCollider(R.ColliderDesc.cuboid(200,.2,9000).setTranslation(0,-.2,0));
 const track={spawn:{x:0,z:0,yaw:0},height:()=>0,isTerrain:c=>c.handle===floor.handle,surface:(x,z,speed)=>resolveSurface(surfaces[surface],0,'auto',speed)};
 const v=new Vehicle(world,track);v.tune.tireModel=model;
 if(models[profile]&&!models[profile].unsupported)v.configureGeometry(structuredClone(models[profile]));
 world.step();v.reset();
 const step=(n,input={})=>{for(let i=0;i<n;i++){v.step(dt,{...ZERO,...input});world.step();v.afterStep();assert.ok(Number.isFinite(v.speed));}};
 return {world,track,v,step};
}
try{
 for(const [profile,s] of Object.entries(vehicleSpecs)){
  const {world,v,step}=fixture(profile);try{
   step(480);const com=v.body.worldCom(),local=v.body.localCom(),load=v.wheels.map(w=>w.load),total=load.reduce((a,b)=>a+b,0),front=(load[0]+load[1])/total;
   metrics.com[profile]={local,worldHeight:com.y,frontWeight:front,totalLoad:total};
   assert.ok(Math.abs(v.body.mass()-s.mass)<.01);assert.ok(Math.abs(total-s.mass*9.81)<s.mass*9.81*.035);
   assert.ok(Math.abs(com.y-s.cgHeight)<.04);assert.ok(Math.abs(front-s.frontWeight)<.03);assert.ok(v.wheels.every(w=>w.contact));
   // Physical pitch transfers load rearward on acceleration and forward on braking.
   step(90,{gas:1});const driven=(v.wheels[0].load+v.wheels[1].load)/v.wheels.reduce((a,w)=>a+w.load,0);
   step(35,{reverse:1});const braking=(v.wheels[0].load+v.wheels[1].load)/v.wheels.reduce((a,w)=>a+w.load,0);
   metrics.com[profile].accelFront=driven;metrics.com[profile].brakeFront=braking;assert.ok(driven<front&&braking>front);
   const clone=new Vehicle(world,{...v.track,spawn:{x:50,z:-100,yaw:0}});clone.tune.spring=31000;clone.configureGeometry(structuredClone(v.geometryConfig(s.width,s.length)));
   assert.deepEqual(clone.body.localCom(),v.body.localCom());world.removeRigidBody(clone.body);
   v.reset();step(240);
   const seen=new Set();for(let i=0;i<100;i++){step(120,{gas:1});seen.add(v.gear);}
   metrics.topSpeed[profile]={kmh:v.speed,gears:[...seen]};assert.ok(Math.abs(v.speed-s.topKmh)<5,profile+' top speed '+v.speed);assert.equal(seen.size,s.gears.length,profile);
  }finally{world.free();}
 }
 // The second quattro asset uses the same profile/gearbox but different
 // actual mount coordinates. Retro now uses its own compact-car profile.
 for(const name of ['quattro_optimized','retro']){
  const {world,v,step}=fixture(name);try{step(400);const load=v.wheels.map(w=>w.load),total=load.reduce((a,b)=>a+b,0),front=(load[0]+load[1])/total,com=v.body.worldCom();
  assert.ok(Math.abs(total-v.mass*9.81)<v.mass*9.81*.035);assert.ok(v.wheels.every(w=>w.contact));assert.ok(Math.abs(front-(name==='retro'?vehicleSpecs.retro.frontWeight:vehicleSpecs.quattro.frontWeight))<.035);
  metrics.com[name]={local:v.body.localCom(),worldHeight:com.y,frontWeight:front,totalLoad:total};
  step(240,{gas:1});assert.ok(v.speed>8);
  }finally{world.free();}
 }
 assert.deepEqual(models.fulvia,{unsupported:true,wheelMeshes:6});
 for(const model of ['brush','pacejka','legacy']){
  const results={};for(const surface of Object.keys(surfaces)){
   const {world,v,step}=fixture('quattro',surface,model);try{
    step(360);step(360,{gas:1});const acceleration=v.speed;
    v.body.setLinvel(V(0,0,20),true);v.body.setAngvel(V(),true);for(const w of v.wheels)w.omega=20/v.radius;
    const z=v.body.translation().z;step(120,{reverse:1});const braked=v.speed,distance=v.body.translation().z-z;
    assert.ok(braked<72);assert.ok(distance>0&&distance<21);assert.ok(v.wheels.every(w=>Number.isFinite(w.omega)&&w.load>=0));
    results[surface]={acceleration,braked,distance};
   }finally{world.free();}
  }metrics.surfaces[model]=results;assert.ok(results.asphalt.acceleration>results.ice.acceleration*1.6);assert.ok(results.ice.distance>results.asphalt.distance*1.2);assert.ok(results.wet.distance>results.asphalt.distance);
 }
 for(const model of ['brush','pacejka'])for(const surface of Object.values(surfaces))for(const slip of [-3,-.4,0,.4,3])for(const alpha of [-1,-.1,0,.1,1]){
  const f=tireForces(model,slip,alpha,4000,true,surface);assert.ok(Math.hypot(f.fx,f.fy)<=4000+1e-8);assert.ok(f.fx*slip>=0&&f.fy*alpha<=0);
 }
 // Suspension must see floor, not a floating fixed or dynamic obstacle in its ray.
 {const {world,v,step}=fixture();try{step(360);const ref=v.wheels[0].load,m=v.wheels[0].point;
  world.createCollider(R.ColliderDesc.cuboid(.15,.06,.15).setTranslation(m.x,.18,m.z));
  const debris=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(m.x,.32,m.z));world.createCollider(R.ColliderDesc.ball(.07),debris);
  world.step();v.step(dt,ZERO);assert.ok(v.wheels[0].point.y<.03);assert.ok(Math.abs(v.wheels[0].load-ref)<1000);
 }finally{world.free();}}
 // Brakes are proportional to analogue commands, not a boolean full lock.
 {const speedAfter=pedal=>{const {world,v,step}=fixture();try{step(360);v.body.setLinvel(V(0,0,20),true);for(const w of v.wheels)w.omega=20/v.radius;step(100,{reverse:pedal});return v.speed;}finally{world.free();}};
  const partial=speedAfter(.2),full=speedAfter(1);assert.ok(partial>full+10);metrics.braking={partial,full};}
 // A genuine obstacle still collides and is identified; excluding it from
 // suspension queries must not disable the chassis collider.
 {const {world,v,step}=fixture();try{step(360);world.createCollider(R.ColliderDesc.cuboid(5,1,.3).setTranslation(0,1,10));v.body.setLinvel(V(0,0,16),true);for(const w of v.wheels)w.omega=16/v.radius;
  const events=[],impacts=createImpacts(world,e=>events.push(e),{classifyCollider:()=> 'prop'});for(let i=0;i<180;i++){step(1);impacts.scan([v],dt);}
  assert.ok(events.some(e=>e.source==='prop'&&e.impulse>550));assert.ok(v.body.translation().z<10);metrics.realObstacleImpact=events[0].impulse;
 }finally{world.free();}}
 // Genuine rear-quarter contact has solver yaw, but the MT impact scanner
 // may not add an extra angular impulse. Legacy keeps its old accent.
 {const {world,v:a,track}=fixture('retro');try{
  const b=new Vehicle(world,track);b.configureGeometry(structuredClone(models.retro));b.reset({x:-3.6,z:-1.35,yaw:0});
  for(let i=0;i<60;i++){a.step(dt,ZERO);b.step(dt,ZERO);world.step();a.afterStep();b.afterStep();}
  a.body.setLinvel(V(0,0,10),true);b.body.setLinvel(V(8,0,10),true);for(const w of a.wheels)w.omega=10/a.radius;for(const w of b.wheels)w.omega=10/b.radius;
  const events=[],impacts=createImpacts(world,e=>events.push(e));let peak=0;
  for(let i=0;i<150;i++){a.step(dt,ZERO);b.step(dt,ZERO);world.step();const ay=a.body.angvel().y,by=b.body.angvel().y;impacts.scan([a,b],dt);assert.equal(a.body.angvel().y,ay);assert.equal(b.body.angvel().y,by);peak=Math.max(peak,Math.abs(ay),Math.abs(by));a.afterStep();b.afterStep();}
  assert.ok(events.some(e=>e.source==='vehicle'));assert.ok(peak>.1);metrics.realCollisionYaw=peak;
 }finally{world.free();}}
 // Near collidable trunks remain visible in reduced-rendering modes.
 {const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,100),batches=createSceneryBatches(scene);camera.updateMatrixWorld();
  const part={g:new T.BoxGeometry(),m:new T.MeshBasicMaterial(),tree:{crown:false,far:true}},source=new T.InstancedMesh(part.g,part.m,1);
  source.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,-10));source.computeBoundingSphere();batches.add(part,source,new Map());
  batches.setTrees({mode:'noTrees',distance:0});batches.update(camera,[V()]);assert.ok(scene.children[0]?.visible);batches.update(camera,[V(0,0,200)]);assert.equal(scene.children[0].visible,false);
 }
 // Terrain edge blend continuity and exact manual override even in active weather.
 {const track=makeTrack();let maxJump=0;for(let z=-30;z<=300;z+=3)for(let x=track.center(z)-8;x<track.center(z)+8;x+=.02){const a=track.surface(x,z,20),b=track.surface(x+.02,z,20);maxJump=Math.max(maxJump,Math.abs(a.grip-b.grip));}
 assert.ok(maxJump<.025,maxJump);metrics.edgeMaxGripStep=maxJump;
 const w=createSurfaceWeather();w.cover=-1;w.wetness=1;w.override='asphalt';assert.equal(weatherSurface(surfaces.grass,w,0,0,40).grip,1);
 assert.ok(resolveSurface(surfaces.damp,1,'auto',40).grip<resolveSurface(surfaces.damp,0,'auto',40).grip);}
 // Verify actual heightfield triangulation and nearest road clearance on generated tiles.
 {const track=makeTrack(),world=new R.World(V(0,-9.81,0)),physics=createRoadPhysics(world);let maxError=0,minClearance=Infinity;
 try{for(let tz=-1;tz<=1;tz++)for(let tx=-1;tx<=1;tx++){const it=tileData(track,tx,tz,4,11,{physicsOnly:true});let r;do{r=it.next();}while(!r.done);const {grid,props}=r.value;const c=physics.createTerrain(tx,tz,grid);physics.registerTerrain(c);world.step();for(let i=0;i<SEG;i+=4)for(let j=0;j<SEG;j+=4){const x=(tx+(i+.3)/SEG)*TILE,z=(tz+(j+.4)/SEG)*TILE,n=SEG+1;const expected=.3*grid[i*n+j]+.3*grid[(i+1)*n+j]+.4*grid[i*n+j+1];const hit=world.castRayAndGetNormal(new R.Ray(V(x,30,z),V(0,-1,0)),60,true);assert.ok(hit);maxError=Math.max(maxError,Math.abs(30-hit.timeOfImpact-expected));}for(const p of props){minClearance=Math.min(minClearance,track.roadInfo(p.x,p.z).distance-(p.box?Math.hypot(p.box[0],p.box[2]):p.rad));}}
 assert.ok(maxError<.0001);assert.ok(minClearance>0);metrics.terrain={maxError,minClearance};
 }finally{world.free();}}
 // Playback cannot show future, unsolved states during worker starvation.
 {const playback=createWorkerPlayback(dt);for(const tick of [0,4,8])playback.push({tick,epoch:0,buffer:new ArrayBuffer(8)});assert.equal(playback.sample(1).tick,8);assert.equal(playback.sample(1).tick,8);playback.push({tick:12,epoch:0,buffer:new ArrayBuffer(8)});assert.ok(playback.sample(dt).tick>=8);}
 parentPort.postMessage({ok:true,metrics});
}catch(e){parentPort.postMessage({ok:false,error:e.stack,metrics});}
