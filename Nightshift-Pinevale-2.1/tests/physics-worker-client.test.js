import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorker} from '../physics-worker-client.js';
test('worker client routes snapshots, commands and failure',async()=>{
 const old=globalThis.Worker;let instance;
 globalThis.Worker=class{constructor(url,options){instance=this;this.messages=[];assert.equal(options.type,'module');}postMessage(m){this.messages.push(m);}terminate(){this.closed=true;}};
 try{
  const snapshots=[],events=[],errors=[];
  const client=createPhysicsWorker({cars:[]},{onSnapshot:s=>snapshots.push(s),onEvent:e=>events.push(e),onError:e=>errors.push(e)});
  assert.equal(instance.messages[0].type,'init');instance.onmessage({data:{type:'ready'}});await client.ready;
  client.resume();client.input({gas:1});client.pause();client.reset();
  assert.deepEqual(instance.messages.slice(1).map(m=>m.type),['resume','input','pause','reset']);
  instance.onmessage({data:{type:'snapshot',snapshot:{tick:1}}});instance.onmessage({data:{type:'event',event:{type:'dent'}}});
  assert.equal(snapshots[0].tick,1);assert.equal(events[0].type,'dent');
  instance.onmessage({data:{type:'error',message:'failure'}});assert.equal(errors[0].message,'failure');assert.equal(instance.closed,true);
 }finally{globalThis.Worker=old;}
});

test('worker client sends settings, mode and camera requests',async()=>{
 const old=globalThis.Worker;let worker;
 globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m){this.messages.push(m);}terminate(){}};
 try{
  const replies=[],client=createPhysicsWorker({}, {onCamera:m=>replies.push(m)});
  worker.onmessage({data:{type:'ready'}});await client.ready;
  client.settings({damageMode:'full'});client.mode('free');client.camera(7,{length:8});
  assert.deepEqual(worker.messages.slice(1),[{type:'settings',config:{damageMode:'full'}},{type:'mode',mode:'free'},{type:'camera',id:7,ray:{length:8}}]);
  worker.onmessage({data:{type:'camera',id:7,distance:3}});assert.equal(replies[0].distance,3);client.dispose();
 }finally{globalThis.Worker=old;}
});

test('client returns only superseded snapshot buffers using transfer ownership',async()=>{
 const old=globalThis.Worker;let worker;
 globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m,transfer=[]){this.messages.push(structuredClone(m,{transfer}));}terminate(){}};
 try{let latest;const client=createPhysicsWorker({}, {onSnapshot:s=>latest=s});worker.onmessage({data:{type:'ready'}});await client.ready;
 const a={tick:1,buffer:new ArrayBuffer(16)},b={tick:2,buffer:new ArrayBuffer(16)};
 worker.onmessage({data:{type:'snapshot',sequence:1,slot:0,snapshot:a}});assert.equal(a.buffer.byteLength,16);assert.deepEqual(worker.messages.at(-1),{type:'snapshotAck',sequence:1,recycled:null});
 worker.onmessage({data:{type:'snapshot',sequence:2,slot:1,snapshot:b}});assert.equal(a.buffer.byteLength,0);assert.equal(latest.buffer.byteLength,16);assert.equal(worker.messages.at(-1).sequence,2);assert.equal(worker.messages.at(-1).recycled.slot,0);assert.equal(worker.messages.at(-1).recycled.buffer.byteLength,16);client.dispose();
 }finally{globalThis.Worker=old;}
});

test('disposing during startup rejects readiness and ignores late events',async()=>{
 const old=globalThis.Worker;let worker;
 globalThis.Worker=class{constructor(){worker=this;}postMessage(){}terminate(){this.closed=true;}};
 try{let errors=0;const client=createPhysicsWorker({}, {onError:()=>errors++});client.dispose();await assert.rejects(client.ready,/closed/);worker.onmessage({data:{type:'ready'}});worker.onerror({message:'late'});assert.equal(errors,0);assert.equal(worker.closed,true);}
 finally{globalThis.Worker=old;}
});

 test('latest tick rejects older states and accepts same-tick reset publications',async()=>{
 const old=globalThis.Worker;let worker;
 globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m,transfer=[]){this.messages.push(structuredClone(m,{transfer}));}terminate(){}};
 try{const seen=[],client=createPhysicsWorker({}, {onSnapshot:s=>seen.push(s)});worker.onmessage({data:{type:'ready'}});await client.ready;
 const deliver=(tick,sequence,slot)=>{const snapshot={tick,buffer:new ArrayBuffer(16)};worker.onmessage({data:{type:'snapshot',tick,sequence,slot,snapshot}});return snapshot;};
 const first=deliver(10,1,0),stale=deliver(9,2,1);assert.equal(seen.length,1);assert.equal(first.buffer.byteLength,16);assert.equal(stale.buffer.byteLength,0);
 const reset=deliver(10,3,1);assert.equal(seen.length,2);assert.equal(first.buffer.byteLength,0);assert.equal(reset.buffer.byteLength,16);
 worker.onmessage({data:{type:'snapshot',sequence:3,slot:1,snapshot:reset}});assert.equal(seen.length,2);assert.equal(reset.buffer.byteLength,16);
 deliver(20,4,0);assert.deepEqual(seen.map(s=>s.tick),[10,10,20]);client.dispose();
 }finally{globalThis.Worker=old;}
 });

test('frame events coalesce and dispatch immediately on completion',async()=>{
 const old=globalThis.Worker;let worker;
 globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m){this.messages.push(m);}terminate(){}};
 try{const client=createPhysicsWorker({});worker.onmessage({data:{type:'ready'}});await client.ready;client.resume();
 assert.equal(client.advance(0),false);client.advance(.016);client.advance(.020);client.advance(.010);
 assert.deepEqual(worker.messages.at(-1),{type:'advance',id:1,dt:.016,events:1});
 worker.onmessage({data:{type:'frameDone',id:1}});
 assert.deepEqual(worker.messages.at(-1),{type:'advance',id:2,dt:.030,events:2});
 client.advance(.1);client.pause();worker.onmessage({data:{type:'frameDone',id:2}});
 assert.equal(worker.messages.at(-1).type,'pause');client.dispose();
 }finally{globalThis.Worker=old;}
});

test('snapshot callback failure terminates the worker instead of leaving an unacknowledged publication',async()=>{
 const old=globalThis.Worker;let worker,failure;
 globalThis.Worker=class{constructor(){worker=this;}postMessage(){}terminate(){this.closed=true;}};
 try{
  const client=createPhysicsWorker({}, {onSnapshot(){throw Error('callback');},onError:e=>{failure=e;}});
  worker.onmessage({data:{type:'ready'}});await client.ready;
  worker.onmessage({data:{type:'snapshot',sequence:1,snapshot:{tick:1}}});
  assert.equal(failure.message,'callback');assert(worker.closed);
 }finally{globalThis.Worker=old;}
});
