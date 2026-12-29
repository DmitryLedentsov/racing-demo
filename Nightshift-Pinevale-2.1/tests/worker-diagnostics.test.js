import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkerDiagnostics} from '../worker-diagnostics.js';
test('measures gaps, tick rate, delivery, pool pressure and frame clamps',()=>{
 const d=new WorkerDiagnostics();d.snapshot(10,100,98,{poolMisses:2,pumpMax:4});d.snapshot(13,125,120,{poolMisses:4,pumpMax:15});d.frame(13,1,7);d.frame(13,.5,9);d.cameraReply(12);
 const r=d.drain();assert.equal(r.hz,120);assert.equal(r.skipped,2);assert.equal(r.poolMisses,2);assert.equal(r.intervalMs.p99,25);assert.equal(r.deliveryMs.p99,5);assert.equal(r.frameAgeMs.p99,9);assert.equal(r.pumpMax,15);assert.equal(r.clamped,1);assert.equal(r.repeated,1);assert.equal(r.cameraMs.p99,12);assert.equal(d.latest,r);
 d.snapshot(14,135,134,{poolMisses:4});assert.equal(d.report().skipped,0);d.reset();assert.equal(d.latest,null);assert.equal(d.report().hz,null);
});
test('missing timestamps and backwards ticks do not produce invalid rates',()=>{const d=new WorkerDiagnostics();d.snapshot(8,10,NaN);d.snapshot(0,20,NaN);assert.equal(d.report().deliveryMs,null);assert.equal(d.report().hz,null);});
test('fixed substeps delivered together are not skipped ticks',()=>{
 const d=new WorkerDiagnostics();
 d.snapshot(10,100,98);d.snapshot(14,132,130,{timing:{steps:4}});
 assert.equal(d.report().skipped,0);
 d.snapshot(18,166,164,{timing:{steps:2}});
 assert.equal(d.report().skipped,2);
});
