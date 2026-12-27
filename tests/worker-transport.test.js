import test from 'node:test';
import assert from 'node:assert/strict';
import {createLatestSnapshotSender,createSnapshotPool,createInputSender,createInputReceiver,snapshotAlpha} from '../worker-transport.js';
test('three transferable slots bound outstanding snapshots and reuse returned memory',()=>{
 const pool=createSnapshotPool(),slots=Array.from({length:3},()=>pool.acquire(64));
 assert.equal(pool.acquire(64),null);
 const returned=structuredClone(slots[0].buffer,{transfer:[slots[0].buffer]});
 assert.equal(slots[0].buffer.byteLength,0);pool.release(slots[0].id,returned);
 assert.equal(pool.acquire(64).buffer,returned);
 pool.release(slots[1].id,slots[1].buffer);assert.equal(pool.acquire(80).buffer.byteLength,80);
 assert.throws(()=>pool.release(99,new ArrayBuffer(8)));
});
test('input coalesces held states and retains one-step taps until acknowledged',()=>{
 const messages=[],sender=createInputSender(m=>messages.push(m)),receiver=createInputReceiver();
 sender.update({gas:1,steer:0});sender.update({gas:0,steer:1},{hand:true});sender.update({gas:0,steer:-1});
 assert.equal(messages.length,1);receiver.receive(messages[0]);const first=receiver.step();assert.equal(first.input.gas,1);sender.ack(first.sequence);
 assert.equal(messages.length,2);receiver.receive(messages[1]);const second=receiver.step();assert.deepEqual(second.input,{gas:0,steer:-1,hand:true});assert.deepEqual(receiver.step().input,{gas:0,steer:-1});sender.ack(second.sequence);sender.update({gas:0,steer:-1});assert.equal(messages.length,2);
});
test('clear discards pending input and ignores obsolete acknowledgements',()=>{
 const messages=[],sender=createInputSender(m=>messages.push(m)),receiver=createInputReceiver();sender.update({gas:1});sender.update({gas:0},{hand:true});receiver.receive(messages[0]);sender.clear();receiver.clear();sender.update({gas:0});sender.ack(messages[0].sequence);assert.equal(messages.length,2);receiver.receive(messages[1]);assert.equal(receiver.step().input.gas,0);assert.equal(receiver.step().input.hand,undefined);
});
test('interpolation stays within completed endpoints',()=>{assert.equal(snapshotAlpha(90,100,.01),0);assert.equal(snapshotAlpha(105,100,.01),.5);assert.equal(snapshotAlpha(150,100,.01),1);});

for(const delay of [10,20,50,100,300])test(`latest snapshot after ${delay} ms simulated receiver stall`,()=>{
 const pool=createSnapshotPool(),messages=[];let tick=0,captures=0,misses=0;
 const sender=createLatestSnapshotSender(pool,()=>8,buffer=>{captures++;new Float64Array(buffer)[0]=tick;return {buffer,tick};},m=>messages.push(structuredClone(m,{transfer:[m.snapshot.buffer]})),()=>misses++);
 sender.publish();const first=messages.shift();
 for(let i=0;i<Math.ceil(delay*120/1000);i++){tick++;sender.publish();}
 assert.equal(messages.length,0);assert.equal(captures,1);
 assert.equal(sender.ack(first.sequence,null),true);const second=messages.shift();assert.equal(second.snapshot.tick,tick);
 assert.equal(sender.ack(first.sequence,null),false);
 tick++;sender.publish();assert.equal(messages.length,0);
 sender.ack(second.sequence,{slot:first.slot,buffer:first.snapshot.buffer});const third=messages.shift();assert.equal(third.snapshot.tick,tick);assert.equal(third.slot,first.slot);
 sender.ack(third.sequence,{slot:second.slot,buffer:second.snapshot.buffer});assert.equal(messages.length,0);assert.equal(misses,0);
});

test('a short steering tap lasts four physics ticks, pedals still last one',()=>{
 const controls=createInputReceiver(),idle={gas:0,steer:0};
 controls.receive({input:idle,tap:{steer:1,gas:1}});
 assert.deepEqual(controls.step().input,{gas:1,steer:1});
 controls.receive({input:idle});
 for(let i=0;i<3;i++)assert.deepEqual(controls.step().input,{gas:0,steer:1});
 assert.deepEqual(controls.step().input,idle);
 controls.receive({input:idle,tap:{steer:-1}});controls.clear();
 assert.equal(controls.step().input.steer,0);
});

test('steering reversal cancels buffered taps both in flight and between steps',()=>{
 const messages=[],sender=createInputSender(m=>messages.push(m)),receiver=createInputReceiver();
 sender.update({gas:1,steer:0});
 sender.update({gas:1,steer:0},{steer:1});
 sender.update({gas:1,steer:-1});sender.ack(1);
 receiver.receive(messages[1]);
 assert.deepEqual(receiver.step().input,{gas:1,steer:-1});
 receiver.receive({input:{steer:0},tap:{steer:1}});
 assert.equal(receiver.step().input.steer,1);
 receiver.receive({input:{steer:-1}});
 assert.equal(receiver.step().input.steer,-1);
 receiver.receive({input:{steer:0}});
 assert.equal(receiver.step().input.steer,0);
});
