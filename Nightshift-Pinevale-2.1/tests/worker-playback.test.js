import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkerPlayback} from '../worker-playback.js';
const STEP=1/120;
const snap=(tick,epoch=0)=>({tick,epoch,buffer:new Float64Array([tick]).buffer});
test('irregular multi-tick publications interpolate monotonically across gaps',()=>{
 const p=createWorkerPlayback(STEP);p.push(snap(0));p.push(snap(3));p.push(snap(7));
 let prev=0;
 for(let i=0;i<5;i++){const s=p.sample(STEP);assert.ok(s.tick>prev);assert.ok(s.alpha>=0&&s.alpha<=1);assert.ok(Math.abs(s.a.tick+(s.b.tick-s.a.tick)*s.alpha-s.tick)<1e-9);prev=s.tick;}
});
test('history survives transferable recycling and reset does not interpolate teleports',()=>{
 const p=createWorkerPlayback(STEP),a=snap(1);p.push(a);structuredClone(a.buffer,{transfer:[a.buffer]});assert.equal(new Float64Array(p.sample(0).a.buffer)[0],1);
 p.push(snap(8,1));const s=p.sample(STEP);assert.equal(s.a.tick,8);assert.equal(s.b.tick,8);
});
test('underrun holds completed state and resumes without backwards motion',()=>{
 const p=createWorkerPlayback(STEP);p.push(snap(0));p.push(snap(4));assert.equal(p.sample(1).tick,4);assert.equal(p.sample(1).tick,4);p.push(snap(6));assert.equal(p.sample(STEP).tick,4);p.push(snap(9));assert.ok(p.sample(STEP).tick>4);p.rebuffer();assert.equal(p.sample(STEP).tick,9);
});

test('variable playback resumes immediately after underrun',async()=>{
 const {createEventPlayback}=await import('../worker-playback.js');const p=createEventPlayback({maxPrediction:0});
 p.push({...snap(0),simTime:0});p.push({...snap(1),simTime:.02});
 assert.equal(p.sample(.1).alpha,1);p.push({...snap(2),simTime:.05});
 const s=p.sample(.01);assert.ok(s.alpha>0&&s.alpha<1);
});

test('event playback predicts during missing publications, caps prediction and resets epoch',async()=>{
 const {createEventPlayback}=await import('../worker-playback.js');const p=createEventPlayback();
 p.push({...snap(0),simTime:0});p.push({...snap(1),simTime:.02});
 const a=p.sample(.04),b=p.sample(.02);assert.ok(a.prediction>0);assert.ok(b.prediction>a.prediction);
 assert.ok(Math.abs(p.sample(1).prediction-.12)<1e-9);
 p.push({...snap(2,1),simTime:.03});assert.equal(p.sample(0).prediction,0);
});
