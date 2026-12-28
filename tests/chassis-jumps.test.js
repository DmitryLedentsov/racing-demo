import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import R from 'rapier';
import * as T from 'three';
import {Vehicle} from '../vehicle.js';
import {makeTrack,tileData,TILE,SEG} from '../rural-data.js';
import {createRoadPhysics} from '../road-physics.js';
import {hullBounds} from '../chassis-hull.js';
await R.init();
const rows=JSON.parse(fs.readFileSync(new URL('./imported-hull-fixture.json',import.meta.url)));
const fixture=rows.find(r=>r.id==='impala').geometry;
const zero={gas:0,reverse:0,steer:0,hand:false};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
function finish(job){let r;do{r=job.next()}while(!r.done);return r.value;}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
test('actual 16 model envelopes round-trip across worker clone; crush and repair keep a single collider',()=>{
 const world=new R.World({x:0,y:-9.81,z:0});try{
  const track=makeTrack(),v=new Vehicle(world,track);
  for(const row of rows){
   v.configureGeometry(structuredClone(row.geometry));assert.ok(v.hullInfo,row.id);
   assert.equal(v.collider.shapeType(),R.ShapeType.ConvexPolyhedron);
   assert.deepEqual(v.hullInfo,hullBounds(row.geometry.hull));
   assert.deepEqual(v.geometryConfig().hull,row.geometry.hull);
   const {center,half}=v.hullInfo,id=v.collider.handle,mass=v.body.mass();
   v.crushBody(V(center[0],center[1],center[2]+half[2]),V(0,0,-1),.3,.5);
   assert.ok(v.crushBounds.max[2]<half[2]);assert.equal(v.collider.handle,id);
   assert.ok(Math.abs(v.body.mass()-mass)<.01);
   v.clearDamage();assert.deepEqual(v.crushBounds.max,half);assert.equal(v.collider.handle,id);
  }
  assert.equal(world.colliders.len(),1);
 }finally{world.free();}
});
test('a corner of the original Impala rectangular collision box is empty space in actual chassis hull',()=>{
 const world=new R.World({x:0,y:0,z:0});try{
  const track=makeTrack(),old=new Vehicle(world,track),now=new Vehicle(world,track);
  let legacy={...fixture};delete legacy.hull;old.configureGeometry(legacy);now.configureGeometry(fixture);
  for(const v of [old,now]){v.body.setTranslation(V(),true);v.body.setRotation(new T.Quaternion(),true);}
  world.step();
  let falseCorners=0;
  // Old box's extreme overhangs were solid even beyond the body. Probe
  // several points inside the old cuboid rather than outside both shapes.
  for(const sign of [-1,1])for(const x of [-.90,.90])for(const z of [2.57,2.64]){
   const point=V(x,-.10,z*sign);if(old.collider.containsPoint(point)&&!now.collider.containsPoint(point))falseCorners++;
  }
  assert.ok(falseCorners>0,'convex shape must remove invisible bumper corners');
  console.log('Removed old phantom corner points:',falseCorners);
  // Real bumper still collides and mass is unchanged.
  assert.ok(now.collider.containsPoint(V(0,.15,2.35)));assert.ok(Math.abs(old.body.mass()-now.body.mass())<.01);
 }finally{world.free();}
});
test('render triangle heights equal physical heightfield through both map seams and crests',()=>{
 for(const map of ['rural','forest']){
  const track=makeTrack(map),world=new R.World({x:0,y:0,z:0}),road=createRoadPhysics(world),grids=new Map();
  try{
   for(let z=0;z<4;z++)for(let x=-1;x<=1;x++){const data=finish(tileData(track,x,z,map==='forest'?5:4,map==='forest'?7:11,{physicsOnly:true}));const c=road.createTerrain(x,z,data.grid);road.registerTerrain(c);grids.set(x+','+z,data.grid);}
   world.step();let worst=0;
   for(let z=1;z<285;z+=.73){
    const x=track.center(z)+Math.sin(z*.1)*2,tx=Math.floor(x/TILE),tz=Math.floor(z/TILE),grid=grids.get(tx+','+tz),n=SEG+1;
    const u=(x-tx*TILE)*SEG/TILE,v=(z-tz*TILE)*SEG/TILE,i=Math.min(SEG-1,Math.floor(u)),j=Math.min(SEG-1,Math.floor(v)),a=u-i,b=v-j;
    const A=grid[i*n+j],B=grid[(i+1)*n+j],C=grid[i*n+j+1],D=grid[(i+1)*n+j+1];
    const y=a+b<=1?A*(1-a-b)+B*a+C*b:D*(a+b-1)+B*(1-b)+C*(1-a);
    const hit=world.castRay(new R.Ray(V(x,100,z),V(0,-1,0)),200,true);assert.ok(hit);
    worst=Math.max(worst,Math.abs(y-(100-hit.timeOfImpact)));
   }
   console.log(map,'physical/visual maximum height error',worst);assert.ok(worst<.0002);
  }finally{world.free();}
 }
});
// Genuine 120 Hz Rapier jump/landing with imported hull on rural ramp.
// No props: isolate contact with the actual terrain and takeoff.
test('high-speed ramp launches stay continuous when there is no surface contact',()=>{
 const track=makeTrack(),world=new R.World({x:0,y:-9.81,z:0}),road=createRoadPhysics(world);track.isTerrain=road.isTerrain;
 try{
  for(let tz=0;tz<=4;tz++)for(let tx=-1;tx<=1;tx++){const d=finish(tileData(track,tx,tz,4,11,{physicsOnly:true}));const c=road.createTerrain(tx,tz,d.grid);road.registerTerrain(c);}
  const v=new Vehicle(world,track);v.configureGeometry(fixture);
  const start=115;v.reset(track.spawnAt(start));world.step();
  for(let i=0;i<100;i++){v.step(1/120,zero);world.step();v.afterStep();}
  v.body.setLinvel(V(Math.sin(track.spawnAt(start).yaw)*27,0,Math.cos(track.spawnAt(start).yaw)*27),true);
  let flight=0,airborne=0,maxLoss=0,maxAirChange=0,maxHeight=0,nearContacts=0;
  for(let i=0;i<360;i++){
   const p=v.body.translation(),vel=v.body.linvel(),q=v.body.rotation();
   const heading=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));
   const target=Math.atan2(track.center(p.z+12)-p.x,12),err=Math.atan2(Math.sin(target-heading),Math.cos(target-heading));
   v.step(1/120,{...zero,steer:clamp(err*2,-.8,.8),gas:.2});
   const before=v.body.linvel(),speed=Math.hypot(before.x,before.z),supported=v.wheels.some(w=>w.contact);
   world.step();v.afterStep();const after=v.body.linvel(),pos=v.body.translation();
   let contact=false;world.contactPairsWith(v.collider,other=>{world.contactPair(v.collider,other,m=>{if(m.numContacts()>0)contact=true;});});
   const loss=speed-Math.hypot(after.x,after.z);maxLoss=Math.max(maxLoss,loss);
   if(!supported&&!contact){flight++;airborne++;maxAirChange=Math.max(maxAirChange,Math.abs(loss));}else{if(contact)nearContacts++;airborne=0;}
   maxHeight=Math.max(maxHeight,pos.y-track.height(pos.x,pos.z));assert.ok([pos.x,pos.y,pos.z,after.x,after.y,after.z].every(Number.isFinite));
  }
  console.log('rural ramp',{flightTicks:flight,maxAirChange,maxLoss,maxHeight,nearContacts,position:v.current.p.toArray()});
  assert.ok(flight>10,'must genuinely launch');assert.ok(maxAirChange<.1,'no abrupt braking without any contact');assert.ok(v.current.p.z>start+35);
 }finally{world.free();}
});
