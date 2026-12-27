import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createTileProducer} from '../rural-worker.js';
import {createPhysicsStream} from '../physics-stream.js';
import {createPhysicsClock} from '../physics-clock.js';
import {createInputReceiver} from '../worker-transport.js';
import {STEP} from '../simulation.js';
import {SEG,TILE} from '../rural-data.js';
import {createRoadPhysics} from '../road-physics.js';
import R from 'rapier';
await R.init();

test('frame rates give identical fixed step counts, even above 120 FPS',()=>{
 for(const hz of [20,30,60,90,120,144,240]){
  const clock=createPhysicsClock();let steps=0,result;
  for(let i=0;i<hz*5;i++)result=clock.advance(1/hz,()=>{steps++;return true;});
  assert.equal(steps,600);assert.ok(result.debt<1e-8);
 }
});
test('bounded debt, pause and taps across a stall or a fractional frame',()=>{
 const clock=createPhysicsClock(),controls=createInputReceiver(),gas=[];
 controls.receive({input:{gas:0},tap:{gas:1}});
 const run=()=>{gas.push(controls.step().input.gas);return true;};
 assert.equal(clock.advance(STEP/2,run).steps,0);
 assert.equal(clock.advance(STEP/2,()=>false).steps,0);
 assert.equal(clock.advance(.1,run).steps,6);
 assert.deepEqual(gas,[1,0,0,0,0,0]);
 const result=clock.advance(.1,()=>false,.2);
 assert.equal(result.debt,.1);assert.ok(result.dropped>.24);
 clock.clear();assert.deepEqual(clock.advance(STEP,run),{steps:1,debt:0,dropped:0});
});
test('visual and collision consumers can transfer buffers in either order',()=>{
 for(const first of ['physics','visual']){
  const producer=createTileProducer(),q={tx:-2,tz:3,key:'-2,3',treeCount:4,plantCount:11,id:1};
  const move=data=>structuredClone(data,{transfer:[data.grid.buffer]});
  let visual;
  if(first==='visual')visual=move(producer.forDisplay(q));
  const collision=move(producer.forPhysics(q));
  visual??=move(producer.forDisplay(q));
  assert.deepEqual(collision.grid,visual.grid);
  assert.deepEqual(collision.props,visual.props);
  assert.deepEqual(producer.forPhysics(q),collision);
 }
});
test('a late tile after teleport cannot unblock the wrong car or leak a collider',{timeout:5000},async()=>{
 const world=new R.World({x:0,y:-9.81,z:0});
 const requests=[],port={postMessage(q){requests.push(q);},close(){}};
 const stream=createPhysicsStream(createRoadPhysics(world),port,{},e=>{throw e;});
 function reply(){
  const q=requests.shift();
  port.onmessage({data:{...q,grid:new Float32Array((SEG+1)**2),props:[]}});
 }
 try{
  const a={x:1,z:1},b={x:10*TILE,z:-12*TILE};
  assert.equal(stream.plan([a],a,true),false);
  assert.equal(requests.length,1);
  assert.equal(stream.plan([b],b,true),false);
  reply();assert.equal(stream.status().discarded,1);
  assert.equal(world.colliders.len(),0);assert(stream.blocked);
  while(requests.length)reply();
  await stream.ready;
  assert.equal(world.colliders.len(),9);
  assert.equal(stream.plan([b],b),true);
  // A second nearby car can be added and removed without losing coverage.
  assert(stream.plan([b,{x:b.x+2,z:b.z+2}],b));
  assert(stream.plan([b],b));
  // A new outer row can arrive later. Entering the safety radius must wait.
  const c={x:b.x-6,z:b.z};
  assert(stream.plan([c],c));assert.equal(requests.length,1);
  assert(!stream.plan([{x:b.x-50,z:b.z}],c));
  while(requests.length)reply();
  for(let i=0;i<100&&(stream.blocked||world.colliders.len()!==9);i++)await turn();
  assert(!stream.blocked);assert.equal(world.colliders.len(),9);
 }finally{stream.close();world.free();}
});
