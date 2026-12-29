import test from 'node:test';
import assert from 'node:assert/strict';
import {createDiagnosticCapture} from '../diagnostic-capture.js';
test('isolation capture retains cross-thread traces and resets between runs',()=>{
 const c=createDiagnosticCapture(2);c.start(0);
 for(const kind of ['requests','workerTrace','events','longTasks'])c.record(kind,{time:1});
 const r=c.stop(2);for(const kind of ['requests','workerTrace','events','longTasks'])assert.equal(r[kind].length,1);
 c.start(3);assert.equal(c.stop(4).workerTrace.length,0);
});
