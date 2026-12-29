import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker,MessageChannel} from 'node:worker_threads';

import {readFileSync} from 'node:fs';
import {makeTrack} from '../rural-data.js';
import {BODY_FIELDS,snapshotViews} from '../simulation-snapshot.js';
const read=name=>gunzipSync(readFileSync(new URL('../assets/vale/'+name,import.meta.url))).buffer;
const ZERO={gas:0,reverse:0,steer:0,hand:false};
const tune={spring:22500,damper:2650,grip:1.32,power:7600,steer:.83,tireModel:'brush',artificialWeightTransfer:false,weightShift:1,launch:1};
const models=JSON.parse(readFileSync(new URL('./imported-hull-fixture.json',import.meta.url)));
const geometry=profile=>structuredClone(models.find(m=>m.profile===profile).geometry);
function spawn(entry){return new Worker(new URL('./mt-physics-worker-host.mjs',import.meta.url),{workerData:{entry}});}
// Exercise actual worker entry, asynchronous MessageChannel terrain requests,
// snapshot acknowledgments/recycling, frame clock and race/free transitions.
test('Pinevale worker traverses the fixed stage, with single road and no generation',{timeout:300000},async t=>{
 const physics=spawn('../physics-worker.js');
 const survey=read('survey.bin'),track=makeTrack('vale',{survey,scenery:read('scenery.bin'),index:JSON.parse(readFileSync(new URL('../assets/vale/stage.json',import.meta.url)))});

 t.after(async()=>{port1.close();await physics.terminate();});
 let failure=null,latest=null,previous=null,frameDone=null,ready=false,events=[],seq=0,id=0;
physics.on('error',e=>failure=e);
 physics.on('message',m=>{
  if(m.type==='error')failure=Error(m.message);
  if(m.type==='ready')ready=true;
  if(m.type==='event')events.push(m.event);
  if(m.type==='frameDone')frameDone=m;
  if(m.type==='snapshot'){
   latest={...m.snapshot,buffer:m.snapshot.buffer.slice(0)};
   const recycled=previous?{slot:previous.slot,buffer:previous.snapshot.buffer}:null;
   physics.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);previous=m;
  }
 });
 const wait=async cond=>{for(let i=0;i<1000000;i++){if(failure)throw failure;if(cond())return;await new Promise(r=>setImmediate(r));}throw Error('Worker message timeout');};
 const {port1,port2}=new MessageChannel();port1.onmessage=({data:{key,id,tx,tz}})=>{
  const {grid,props}=track.tile(tx,tz,true);port1.postMessage({key,id,grid,props},[grid.buffer]);
 };
 const cars=['impala','poloWrc','niva','evo6','retro','subaruSti'].map(profile=>({geometry:geometry(profile),tune:{...tune},damage:{lens:[null,null,null,null],widths:[.1,.1,.1,.1]}}));
 physics.postMessage({type:'init',config:{cars,mode:'race',damageMode:'full',tilePort:port2,mapId:'vale',survey,treeCount:5,plantCount:7}},[port2]);
 await wait(()=>ready&&latest);assert.equal(latest.vehicleCount,6);assert.ok(latest.diagnostic.terrain.props>0);
 const send=(type,fields={})=>physics.postMessage({type,...fields});
 const input=values=>send('input',{sequence:++seq,input:{...ZERO,...values}});
 const value=field=>snapshotViews(latest).vehicles[BODY_FIELDS.indexOf(field)];
 const run=async(n)=>{const target=latest.tick+n;let count=0;while(latest.tick<target){
  const request=++id;send('advance',{id:request,dt:.05,events:1});await wait(()=>frameDone?.id===request);if(!frameDone.blocked)await wait(()=>latest.tick>=frameDone.tick);
  assert.ok(snapshotViews(latest).vehicles.every(Number.isFinite));if(++count>n+200)throw Error('Worker never progressed');
 }};
 send('resume');send('start');input({gas:1});await run(700);assert.equal(latest.race.mode,'race');assert.ok(latest.race.active.includes(0));console.log('Race speed',value('speed'));assert.ok(value('speed')>5);
 const epoch=latest.epoch;send('mode',{mode:'free'});await wait(()=>latest.epoch>epoch);assert.equal(latest.race.mode,'free');assert.deepEqual(latest.race.active,[0]);
 const setSurface=(override,cover=0)=>send('settings',{config:{tunes:cars.map(c=>c.tune),weather:{override,cover,target:0},damageMode:'off',damageMultiplier:1,air:{enabled:false}}});
 const reset=async()=>{const old=latest.epoch;send('reset');await wait(()=>latest.epoch>old);input(ZERO);await run(90);};
 for(const [surface,name,cover] of [['auto','GRAVEL',0],['auto','PACKED SNOW',-1]]){
  setSurface(surface,cover);await reset();const contacts=latest.surfaces[0].filter(Boolean);assert.ok(contacts.length>=2);
  assert.ok(contacts.every(s=>cover===-1?s.particle==='snow':s.name===name),JSON.stringify(contacts));
  input({gas:1});await run(90);assert.ok(value('speed')>=0&&value('speed')<70);
 }
 // Follow the centreline through real streamed forest tiles, at a moderate
 // cruise speed, including winding road and elevation. No debug teleport or
 // artificial terrain used in this part.
 setSurface('auto');await reset();const startZ=value('pz'),impactStart=events.length;
 let maxOffset=0,stopped=0,steps=0;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 while(value('pz')<startZ+(process.env.FULL_STAGE?7680:280)&&steps++<(process.env.FULL_STAGE?24000:1500)){
  const px=value('px'),pz=value('pz'),km=value('speed'),qx=value('qx'),qy=value('qy'),qz=value('qz'),qw=value('qw');
  const heading=Math.atan2(2*(qw*qy+qx*qz),1-2*(qx*qx+qy*qy));
  const look=7+km/7,desired=Math.atan2(track.center(pz+look)-px,look),error=Math.atan2(Math.sin(desired-heading),Math.cos(desired-heading));
  const target=41,gas=clamp((target-km)*.085,0,1),reverse=clamp((km-target-2)*.10,0,.8);
  input({gas,reverse,steer:clamp(2.4*error-.17*value('ay'),-1,1)});await run(6);if(steps%1000===0)console.log('Stage',pz,km,maxOffset);
  maxOffset=Math.max(maxOffset,Math.abs(track.edge(value('px'),value('pz'))));if(km<2&&steps>60)stopped++;
 }
 const driveImpacts=events.slice(impactStart).filter(e=>e.type==='impact');
 console.log('Centreline cruise',{distance:value('pz')-startZ,maxOffset,stopped,impacts:driveImpacts.map(e=>({source:e.source,point:e.point,impulse:e.impulse}))});
 assert.ok(value('pz')>startZ+(process.env.FULL_STAGE?7680:280),'route should be completed');assert.ok(maxOffset<3.0,'stay on the main road');assert.equal(stopped,0,'no unexplained stop');assert.ok(!driveImpacts.some(e=>e.source==='prop'),'no scenery collision on this centreline');
 console.log('Production worker ticks',latest.tick,'stream',latest.diagnostic.terrain,'impacts',events.filter(e=>e.type==='impact').length);
 for(const e of events.filter(e=>e.type==='impact')){assert.ok(['vehicle','terrain','prop','debris'].includes(e.source));assert.ok(Number.isInteger(e.tick));assert.ok(e.impulse>0);}
});
