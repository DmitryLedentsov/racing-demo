import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkerSimulation} from '../physics-worker-core.js';
import {snapshotViews} from '../simulation-snapshot.js';
import {createTileProducer} from '../rural-worker.js';
import {setImmediate as turn} from 'node:timers/promises';
import {defaults} from '../vehicle.js';
const zero={gas:0,reverse:0,steer:0,hand:false};
test('headless worker core initializes, steps, changes mode and resets',{timeout:10000},async t=>{
 const cars=Array.from({length:6},()=>({tune:{...defaults},geometry:{width:1.64,length:3.82,radius:.34,rest:.48,wheels:[{x:-.8,z:1.35},{x:.8,z:1.35},{x:-.8,z:-1.34},{x:.8,z:-1.34}]},damage:{lens:[null,null,null,null],widths:[.1,.1,.1,.1]}}));
 const source=createTileProducer(),{port1,port2}=new MessageChannel();
 t.after(()=>port1.close());
 port1.onmessage=({data})=>{
  const r=source.forPhysics(data);
  port1.postMessage(r,[r.grid.buffer]);
 };
 const core=await createWorkerSimulation({cars,tilePort:port2});
 try{
  assert.equal(core.snapshot().vehicleCount,6);core.start();
  for(let i=0;i<12;i++)core.step(zero);
  assert.equal(core.snapshot().tick,12);assert.ok(snapshotViews(core.snapshot()).vehicles.every(Number.isFinite));
  core.setMode('free');while(!core.prepare())await turn();core.step({...zero,gas:1});assert.equal(core.snapshot().race.mode,'free');
  core.reset();assert.equal(core.snapshot().race.mode,'free');
  core.settings({air:{enabled:true,speed:12,direction:270,gust:0,slipstream:true},tunes:cars.map(c=>c.tune),weather:{target:1,override:'auto'},damageMode:'off',damageMultiplier:1});
  assert.equal(core.snapshot().race.damageMode,'off');
  assert.deepEqual(core.snapshot().air,{enabled:true,speed:12,direction:270,gust:0,slipstream:true,wakes:0});
  core.settings({air:{enabled:false},tunes:cars.map(c=>c.tune),weather:{target:1,override:'auto'},damageMode:'off',damageMultiplier:1});
  for(const cover of [-1,0]){
   core.settings({tunes:cars.map(c=>c.tune),weather:{cover,target:0,override:'auto'},damageMode:'off',damageMultiplier:1});
   core.reset();while(!core.prepare())await turn();
   for(let i=0;i<60;i++)core.step(zero);
   const contacts=core.snapshot().surfaces[0].filter(Boolean);
   assert.ok(contacts.length>0);
   assert.ok(contacts.every(surface=>(surface.particle==='snow')===(cover<0)));
  }
 }finally{core.dispose();}
});
