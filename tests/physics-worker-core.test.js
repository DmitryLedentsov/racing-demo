import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkerSimulation} from '../physics-worker-core.js';
import {snapshotViews} from '../simulation-snapshot.js';
import {defaults} from '../vehicle.js';
const zero={gas:0,reverse:0,steer:0,hand:false};
test('headless worker core initializes, steps, changes mode and resets',async()=>{
 const cars=Array.from({length:6},()=>({tune:{...defaults},geometry:{width:1.64,length:3.82,radius:.34,rest:.48,wheels:[{x:-.8,z:1.35},{x:.8,z:1.35},{x:-.8,z:-1.34},{x:.8,z:-1.34}]},damage:{lens:[null,null,null,null],widths:[.1,.1,.1,.1]}}));
 const core=await createWorkerSimulation({cars});
 try{
  assert.equal(core.snapshot().vehicleCount,6);core.start();
  for(let i=0;i<12;i++)core.step(zero);
  assert.equal(core.snapshot().tick,12);assert.ok(snapshotViews(core.snapshot()).vehicles.every(Number.isFinite));
  core.setMode('free');core.step({...zero,gas:1});assert.equal(core.snapshot().race.mode,'free');
  core.reset();assert.equal(core.snapshot().race.mode,'free');
  core.settings({tunes:cars.map(c=>c.tune),weather:{target:1,override:'auto'},damageMode:'off',damageMultiplier:1});
  assert.equal(core.snapshot().race.damageMode,'off');
 }finally{core.dispose();}
});
