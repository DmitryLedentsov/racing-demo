// Run with node tests/worker-stream-replay.mjs. Exercise both production
// worker entry points with local npm modules, without a renderer or a GPU.
import assert from 'node:assert/strict';
import {Worker,MessageChannel} from 'node:worker_threads';
import {setTimeout as delay} from 'node:timers/promises';
import {defaults} from '../vehicle.js';
import {snapshotViews} from '../simulation-snapshot.js';

function moduleWorker(name){
 return new Worker(new URL('data:text/javascript,'+encodeURIComponent(`
  import {parentPort} from 'node:worker_threads';
  globalThis.self=globalThis;
  globalThis.onmessage=null;
  globalThis.postMessage=(m,list)=>parentPort.postMessage(m,list);
  globalThis.close=()=>parentPort.close();
  await import(${JSON.stringify(new URL('../'+name,import.meta.url).href)});
  parentPort.on('message',data=>globalThis.onmessage({data}));
 `)));
}
const terrain=moduleWorker('rural-worker.js'),simulation=moduleWorker('physics-worker.js');
const {port1,port2}=new MessageChannel();
const cars=Array.from({length:6},()=>({tune:{...defaults},
 geometry:{width:1.64,length:3.82,radius:.34,rest:.48,wheels:[{x:-.8,z:1.35},{x:.8,z:1.35},{x:-.8,z:-1.34},{x:.8,z:-1.34}]},
 damage:{lens:[null,null,null,null],widths:[.1,.1,.1,.1]}}));
let last,resolve,waiting,blocked=0,steps=0,peak=0,loadedAtStart;
const samples=[];
function waitFor(type){
 waiting=type;
 return new Promise(ok=>{resolve=ok;});
}
function fatal(e){console.error(e);process.exit(1);}
simulation.on('error',fatal);terrain.on('error',fatal);
simulation.on('message',m=>{
 if(m.type==='error')fatal(Error(m.message));
 if(m.type==='snapshot'){
  const {snapshot,slot,sequence}=m;
  assert(snapshotViews(snapshot).vehicles.every(Number.isFinite));
  assert(snapshot.tick>=(last?.tick??0));
  const {terrain,timing}=snapshot.diagnostic;
  loadedAtStart??=terrain.received;
  assert(terrain.wanted<=54);
  assert(terrain.loaded<=108);
  if(timing)assert(timing.steps<=6&&timing.debt<=.1);
  peak=Math.max(peak,terrain.loaded);
  last=snapshot;
  simulation.postMessage({type:'snapshotAck',sequence,recycled:{slot,buffer:snapshot.buffer}},[snapshot.buffer]);
 }
 if(m.type==='trace'){
  assert.equal(m.sample.steps,m.sample.samples.length);steps+=m.sample.steps;
  samples.push(m.sample.streaming);
 }
 if(m.type==='frameDone'&&m.blocked){blocked++;console.warn('Waiting for terrain at frame',m.id);}
 if(m.type===waiting){waiting=null;resolve(m);}
});
const timeout=setTimeout(()=>fatal(Error('Replay stalled')),90000);
try{
 const ready=waitFor('ready');
 terrain.postMessage({type:'connect',port:port1,seed:[]},[port1]);
 simulation.postMessage({type:'init',config:{cars,tilePort:port2}},[port2]);
 await ready;
 for(const type of ['resume','start','diagnostics'])simulation.postMessage({type,enabled:true});
 simulation.postMessage({type:'input',sequence:1,input:{gas:1,reverse:0,steer:0,hand:false}});
 const start=performance.now();
 for(let id=1;id<=1800;id++){
  const remaining=start+(id-1)*1000/60-performance.now();
  if(remaining>0)await delay(remaining);
  const done=waitFor('frameDone');
  simulation.postMessage({type:'advance',id,dt:1/60,events:1});
  assert.equal((await done).id,id);
 }
 assert.equal(steps,last.tick);
 assert(Math.abs(last.simTime-last.tick/120)<1e-8);
 assert(last.diagnostic.terrain.received>loadedAtStart);
 assert(last.tick>=3500);
 samples.sort((a,b)=>a-b);
 console.log(JSON.stringify({ticks:last.tick,seconds:last.simTime,blocked,loadedAtStart,peak,
  planP99:samples[Math.ceil(.99*samples.length)-1],maxPlan:samples.at(-1),terrain:last.diagnostic.terrain,clock:last.diagnostic.timing}));
}finally{clearTimeout(timeout);await Promise.all([terrain.terminate(),simulation.terminate()]);}
