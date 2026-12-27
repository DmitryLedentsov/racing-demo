import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeFrames,createDiagnosticCapture} from '../diagnostic-capture.js';
test('motion analysis uses real elapsed time and detects stalls',()=>{
 const frame=(time,x)=>({time,cpuMs:2,position:[x,0,0],camera:[x,0,0],physicalSpeed:10});
 const r=analyzeFrames([frame(0,0),frame(10,.1),frame(20,.1),frame(60,.5)]);
 assert.equal(r.stationaryMoving,1);assert.equal(r.longFrames.length,1);assert.equal(r.visualSpeed.max,10);
});
test('capture is opt-in and reports overflow',()=>{
 const c=createDiagnosticCapture(1);c.record('gpu',10);c.start(0);c.record('gpu',2);c.record('gpu',3);const r=c.stop(5);assert.equal(r.overflow,true);assert.equal(r.gpuMs.mean,2);assert.equal(c.active,false);
});
