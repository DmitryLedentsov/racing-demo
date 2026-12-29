import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker,MessageChannel} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {snapshotViews} from '../simulation-snapshot.js';
const models=JSON.parse(readFileSync(new URL('./imported-hull-fixture.json',import.meta.url)));
const tune={spring:22500,damper:2650,grip:1.32,power:7600,steer:.83,tireModel:'brush',artificialWeightTransfer:false,weightShift:1,launch:1};
function spawn(entry){return new Worker(new URL('./mt-physics-worker-host.mjs',import.meta.url),{workerData:{entry}});}
// Exercise the real production clock and both dedicated tile workers. The
// consumer sends INPUT and snapshot acknowledgements, never advance commands.
test('autonomous physics keeps ticking when display/consumer are busy', {timeout:30000}, async t=>{
 const terrain=spawn('../rural-worker.js?map=forest&physicsOnly=1'),visual=spawn('../rural-worker.js?map=forest'),physics=spawn('../physics-worker.js');
 const workers=[terrain,visual,physics];assert.equal(new Set(workers.map(w=>w.threadId)).size,3);
 t.after(()=>Promise.all(workers.map(w=>w.terminate())));
 let failure=null,ready=false,latest=null,previous=null,received=0,displayReplies=0;
 visual.on('message',m=>{if(m.tile)displayReplies++;});
 for(const w of workers)w.on('error',e=>failure=e);
 physics.on('message',m=>{if(m.type==='error')failure=Error(m.message);if(m.type==='ready')ready=true;if(m.type==='snapshot'){
  latest={...m.snapshot,buffer:m.snapshot.buffer.slice(0)};received++;
  const recycled=previous?{slot:previous.slot,buffer:previous.snapshot.buffer}:null;
  physics.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);previous=m;
 }});
 const wait=async cond=>{for(let i=0;i<2000;i++){if(failure)throw failure;if(cond())return;await new Promise(r=>setTimeout(r,5));}throw Error('timeout');};
 const {port1,port2}=new MessageChannel();terrain.postMessage({type:'connect',port:port1,seed:[]},[port1]);
 const cars=models.slice(0,6).map(m=>({geometry:m.geometry,tune:{...tune},damage:{lens:[null,null,null,null],widths:[.1,.1,.1,.1]}}));
 physics.postMessage({type:'init',config:{cars,mode:'free',damageMode:'full',tilePort:port2,mapId:'forest',treeCount:5,plantCount:7,clockMode:'autonomous'}},[port2]);
 await wait(()=>ready&&latest);assert.ok(latest.diagnostic.terrain.props>0);
 physics.postMessage({type:'resume'});physics.postMessage({type:'input',sequence:1,input:{gas:1,reverse:0,steer:0,hand:false}});
 await wait(()=>latest.tick>=35);const start=latest.tick;
 // A synthetic 350 ms consumer stall. No input/frame messages or snapshot
 // acks can be received by the consumer during this interval.
 for(let i=0;i<24;i++)visual.postMessage({key:`${i},20`,tx:i,tz:20,treeCount:5,plantCount:7});
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,350);
 await wait(()=>latest.tick>=start+25);
 console.log('Autonomous ticks after 350ms consumer stall',latest.tick-start,'snapshots',received);
 assert.ok(snapshotViews(latest).vehicles.every(Number.isFinite));
 await wait(()=>displayReplies===24);
 physics.postMessage({type:'pause'});await new Promise(r=>setTimeout(r,160));const paused=latest.tick;
 await new Promise(r=>setTimeout(r,200));assert.equal(latest.tick,paused);
 physics.postMessage({type:'resume'});await wait(()=>latest.tick>=paused+20);
 console.log('Independent clock resumed; stream',latest.diagnostic.terrain);
});
