import test from 'node:test';
import assert from 'node:assert/strict';
import {createAirflow,airDrag} from '../airflow.js';
import {Vehicle} from '../vehicle.js';
import R from 'rapier';
await R.init();
const v=(x=0,y=0,z=0)=>({x,y,z});
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('world wind direction, gusts and disable are deterministic',()=>{
 const air=createAirflow({enabled:true,speed:8,direction:90,gust:0});
 const out=v();air.sample(0,0,0,out);eq(out.x,8);eq(out.z,0);
 air.configure({direction:180});air.sample(0,0,0,out);eq(out.x,0);eq(out.z,-8);
 air.configure({direction:450,gust:3});air.prepare(2,[]);air.sample(3,1,7,out);
 const a={...out};air.prepare(2,[]);air.sample(3,1,7,out);assert.deepEqual(a,out);
 air.prepare(4,[]);air.sample(3,1,7,out);assert.notDeepEqual(a,out);
 air.configure({enabled:false});air.sample(0,0,0,out);assert.deepEqual(out,v());
});
test('headwind increases drag, tailwind reduces it, crosswind creates lateral force',()=>{
 const speed=v(0,0,30),right=v(1),out=v();
 airDrag(speed,v(),right,.5,out);eq(out.z,-450);
 airDrag(speed,v(0,0,-10),right,.5,out);assert.ok(out.z<-450);
 airDrag(speed,v(0,0,10),right,.5,out);assert.ok(out.z>-450&&out.z<0);
 airDrag(speed,v(10),right,.5,out);assert.ok(out.x>0);
});
test('slipstream reduces drag behind a leader, not in front or far to the side',()=>{
 const air=createAirflow({enabled:true,speed:0,gust:0,slipstream:true});
 const leader={position:v(0,1,20),velocity:v(0,0,30)},follower={position:v(0,1,10),velocity:v(0,0,30)};
 air.prepare(0,[{vehicle:leader,active:true},{vehicle:follower,active:true}]);
 const out=v(),force=v();air.sample(0,1,10,out,follower);assert.ok(out.z>4&&out.z<15);
 airDrag(follower.velocity,out,v(1),.5,force);assert.ok(force.z>-450&&force.z<0);
 air.sample(8,1,10,out,follower);eq(out.z,0);
 air.sample(0,1,30,out,follower);eq(out.z,0);
 air.prepare(0,[{vehicle:leader,active:true}]);air.sample(0,1,10,out,leader);eq(out.z,0);
 air.configure({slipstream:false});air.prepare(1,[leader]);air.sample(0,1,10,out);eq(out.z,0);
});
test('real Rapier vehicle receives the wind impulse; disabled wind preserves legacy drag',()=>{
 function run(enabled,direction,speed,leader=false){
  const world=new R.World(v(0,-9.81,0)),air=createAirflow({enabled,direction,speed,gust:0,slipstream:leader});
  const track={air,spawn:{x:0,z:0,yaw:0},height:()=>0,surface:()=>({grip:1})};
  try{
   const car=new Vehicle(world,track);world.step();car.reset();car.body.setTranslation(v(0,10,0),true);
   car.body.setLinvel(v(0,0,30),true);
   air.prepare(0,leader?[{vehicle:car,active:true},{vehicle:{position:v(0,10,10),velocity:v(0,0,30)},active:true}]:[{vehicle:car}]);
   car.step(1/120,{gas:0,reverse:0,steer:0,hand:false});
   world.step();const vel=car.body.linvel();return {...vel};
  }finally{world.free();}
 }
 const legacy=run(false,0,0),still=run(true,0,0);
 eq(legacy.z,still.z);
 assert.ok(run(true,180,15).z<still.z);
 assert.ok(run(true,0,15).z>still.z);
 assert.ok(run(true,90,15).x>still.x);
 assert.ok(run(true,0,0,true).z>still.z);
});
