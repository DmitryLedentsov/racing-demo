import test from 'node:test';
import assert from 'node:assert/strict';
import {PhysicsTimes} from '../performance-hud.js';
test('physics timings report per-step averages and reset',()=>{
 const p=new PhysicsTimes();p.add(1,2,3);p.add(3,4,5);
 assert.deepEqual(p.snapshot(),{steps:2,beforeMs:2,worldMs:3,afterMs:4,totalMs:9});
 p.reset();assert.deepEqual(p.snapshot(),{steps:0,beforeMs:0,worldMs:0,afterMs:0,totalMs:0});
});
