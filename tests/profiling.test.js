import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfiler,summarize} from '../profiling.js';
test('profile uses raw intervals and nearest-rank percentiles',()=>{
 const p=createProfiler();p.start(0,'single',10);p.frame(10,2,'single');p.frame(20,4,'single');p.frame(120,6,'single');const r=p.stop(1000,130);
 assert.equal(r.fps,1000/55);assert.equal(r.frameMs.p99,100);assert.equal(r.cpuMs.mean,4);assert.equal(r.ticksPerSecond,120);assert.equal(r.invalid,null);assert.equal(p.active,false);
});
test('capture invalidates mode changes, pauses and capacity overflow',()=>{
 const p=createProfiler({capacity:1});p.start(0,'worker',0);p.frame(10,1,'worker');p.frame(20,1,'worker');assert.match(p.stop(30,2).invalid,/capacity/);
 p.start(0,'worker',0);p.frame(10,1,'single');assert.match(p.stop(20,2).invalid,/mode/);
 p.start(0,'single',0);p.invalidate('paused');assert.equal(p.stop(10,0).invalid,'paused');assert.equal(summarize([]),null);
});
