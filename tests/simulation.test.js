import test from 'node:test';
import assert from 'node:assert/strict';
import {Simulation,STEP} from '../simulation.js';
import {PhysicsTimes} from '../performance-hud.js';

function fixture(clock){
 const calls=[],input={gas:1},applied={gas:.5};
 const world={step(){calls.push(['world']);}};
 const track={weather:{step(dt){calls.push(['weather',dt]);}}};
 const race={beforeStep(dt,command){calls.push(['before',dt,command]);return applied;},afterStep(dt){calls.push(['after',dt]);}};
 const simulation=new Simulation({world,track,race,clock});
 return {simulation,world,calls,input,applied,expected:[['weather',1/120],['before',1/120,input],['world'],['after',1/120]]};
}

test('simulation preserves fixed tick order, input and applied command without clock reads',()=>{
 const f=fixture(()=>{throw new Error('unexpected clock read');});
 assert.equal(STEP,1/120);
 assert.equal(f.world.timestep,STEP);
 assert.equal(f.simulation.step(f.input),f.applied);
 assert.deepEqual(f.calls,f.expected);
 f.simulation.step(f.input);
 assert.deepEqual(f.calls,[...f.expected,...f.expected]);
});

test('profiled simulation preserves tick order and timing boundaries',()=>{
 const times=[10,12,15,19];
 const f=fixture(()=>times.shift()),profile=new PhysicsTimes();
 assert.equal(f.simulation.step(f.input,profile),f.applied);
 assert.deepEqual(f.calls,f.expected);
 assert.deepEqual(times,[]);
 assert.deepEqual(profile.snapshot(),{steps:1,beforeMs:2,worldMs:3,afterMs:4,totalMs:9});
});
