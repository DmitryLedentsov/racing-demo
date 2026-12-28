import test from 'node:test';
import assert from 'node:assert/strict';
import {createRaceResetGate} from '../race-reset-gate.js';
function fixture(){
 let timer=null,shown=0,hidden=0;
 const gate=createRaceResetGate({show:()=>shown++,hide:()=>hidden++,
  setTimer:(callback,delay)=>{assert.equal(delay,300);timer=callback;return 1;},clearTimer:()=>{timer=null;}});
 return {gate,expire:()=>timer?.(),get counts(){return [shown,hidden];}};
}
test('fast reset ignores stale frame and never flashes the splash',()=>{
 const f=fixture(),g=f.gate;
 assert.equal(g.begin(8),true);assert.equal(g.begin(8),false);
 g.snapshot(8,false);g.blocked(false);assert.equal(g.awaitingEpoch,true);
 g.snapshot(9,false);assert.equal(g.pending,false);f.expire();assert.deepEqual(f.counts,[0,0]);
});
test('slow reset shows splash until the new epoch has collision coverage',()=>{
 const f=fixture(),g=f.gate;
 g.begin(2);g.snapshot(3,true);assert.equal(g.awaitingEpoch,false);f.expire();
 assert.deepEqual(f.counts,[1,0]);g.blocked(false);assert.deepEqual(f.counts,[1,1]);assert.equal(g.pending,false);
});
test('fallback cancels the splash and does not leave a timer',()=>{
 const f=fixture();f.gate.begin(1);f.expire();f.gate.cancel();f.expire();assert.deepEqual(f.counts,[1,1]);
});
