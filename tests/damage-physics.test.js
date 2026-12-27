import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import R from 'rapier';
import {Vehicle} from '../vehicle.js';
import {createDamagePhysics} from '../damage-physics.js';

await R.init();
test('damage physics runs without a scene and emits cloneable events and debris poses',t=>{
 const world=new R.World({x:0,y:-9.81,z:0});t.after(()=>world.free());
 const vehicle=new Vehicle(world,{height:()=>0,spawn:{x:0,z:0,yaw:0},surface:()=>({grip:1})});
 const events=[],config={lens:[null,null,null,null],widths:[.11,.11,.11,.11]};
 const damage=createDamagePhysics(world,[vehicle],{geometry:()=>config,emit:e=>events.push(structuredClone(e))});
 damage.setMode('full');events.length=0;
 const w=vehicle.wheels[0];
 const point=w.mount.clone().applyQuaternion(new T.Quaternion().copy(vehicle.body.rotation())).add(vehicle.body.translation());
 for(let i=0;i<20&&!w.detached;i++){
  damage.record({a:vehicle,point,normal:new T.Vector3(1,0,0),impulse:vehicle.mass*20});damage.step(1/120);
 }
 assert.ok(w.detached);assert.ok(vehicle.structuralDamage>0);
 const detach=events.find(e=>e.type==='detach');assert.equal(detach.vehicleId,0);assert.equal(detach.wheel,0);
 assert.ok(events.some(e=>e.type==='dent'));
 assert.ok(structuredClone(damage.debrisPoses()).some(p=>p.id===detach.id));
 damage.repair(vehicle);assert.equal(damage.looseCount,0);assert.equal(w.detached,false);
 assert.ok(events.some(e=>e.type==='remove'&&e.id===detach.id));
 assert.equal(events.at(-1).type,'repair');
});
