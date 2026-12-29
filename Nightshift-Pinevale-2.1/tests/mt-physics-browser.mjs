// Actual browser module Workers, with real pinned offline WASM/Three imports.
// This intentionally does not create GPU render targets, so it also runs on CI.
// Stage: python3 android/stage_web.py android/.build/assets/web
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const models=JSON.parse(readFileSync(new URL('./mt-vehicle-geometry.json',import.meta.url)));
const web=process.env.NIGHTSHIFT_WEB_ROOT||'android/.build/assets/web';
const server=spawn('python3',['-m','http.server','8077','--bind','127.0.0.1','--directory',web],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch('http://127.0.0.1:8077/index.html')).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--disable-gpu']});
 const page=await browser.newPage(),errors=[],workers=[],external=[];
 page.on('worker',w=>workers.push(w.url()));page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:8077/'))external.push(r.url());});
 page.on('console',m=>{if(m.type()==='error'||m.text().includes('[physics-debug]'))console.log(m.text().slice(0,2000));});
 await page.route('http://127.0.0.1:8077/mt-audit.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>MT physics audit</title>'}));
 await page.goto('http://127.0.0.1:8077/mt-audit.html');
 const result=await page.evaluate(async models=>{
  const terrain=new Worker('/rural-worker.js',{type:'module'}),physics=new Worker('/physics-worker.js',{type:'module'});
  const channel=new MessageChannel(),zero={gas:0,reverse:0,steer:0,hand:false};
  const tune={spring:22500,damper:2650,grip:1.32,power:7600,steer:.83,tireModel:'brush',artificialWeightTransfer:false,weightShift:1,launch:1};
  const cars=['impala','poloWrc','niva','evo6','retro','subaruSti'].map(profile=>({tune:{...tune},geometry:models[profile],damage:{lens:[null,null,null,null],widths:[.1,.1,.1,.1]}}));
  let ready=false,latest=null,previous=null,done=null,error=null,id=0,sequence=0;
  physics.onerror=terrain.onerror=e=>error=Error(e.message);
  physics.onmessage=({data:m})=>{
   if(m.type==='error')error=Error(m.message);
   if(m.type==='ready')ready=true;
   if(m.type==='frameDone')done=m;
   if(m.type==='snapshot'){
    latest={...m.snapshot,buffer:m.snapshot.buffer.slice(0)};
    const recycled=previous?{slot:previous.slot,buffer:previous.snapshot.buffer}:null;
    physics.postMessage({type:'snapshotAck',sequence:m.sequence,recycled},recycled?[recycled.buffer]:[]);previous=m;
   }
  };
  const send=(type,fields={},transfer=[])=>physics.postMessage({type,...fields},transfer);
  const wait=async f=>{const start=performance.now();while(!f()){if(error)throw error;if(performance.now()-start>30000)throw Error('Browser worker timed out');await new Promise(r=>setTimeout(r,2));}if(error)throw error;};
  const run=async n=>{const target=latest.tick+n;while(latest.tick<target){const request=++id;send('advance',{id:request,dt:.05,events:1});await wait(()=>done?.id===request);if(!done.blocked)await wait(()=>latest.tick>=done.tick);if(!new Float64Array(latest.buffer).every(Number.isFinite))throw Error('Nonfinite physics snapshot');}};
  try{
   terrain.postMessage({type:'connect',port:channel.port1,seed:[]},[channel.port1]);send('init',{config:{cars,mode:'race',tilePort:channel.port2}},[channel.port2]);
   await wait(()=>ready&&latest);send('start');send('resume');send('input',{sequence:++sequence,input:{...zero,gas:1}});await run(500);
   const epoch=latest.epoch;send('mode',{mode:'free'});await wait(()=>latest.epoch>epoch);send('settings',{config:{tunes:cars.map(c=>c.tune),weather:{override:'ice',cover:1,target:1},damageMode:'off',damageMultiplier:1}});const resetEpoch=latest.epoch;send('reset');await wait(()=>latest.epoch>resetEpoch);send('input',{sequence:++sequence,input:zero});await run(120);
   const contacts=latest.surfaces[0].filter(Boolean);if(contacts.length<2||contacts.some(s=>s.name!=='ICE'))throw Error('Wrong contact material');
   send('input',{sequence:++sequence,input:{...zero,gas:1}});await run(120);return {tick:latest.tick,mode:latest.race.mode,surfaces:latest.surfaces[0],terrain:latest.diagnostic.terrain};
  }finally{terrain.terminate();physics.terminate();}
 },models);
 assert.equal(result.mode,'free');assert.ok(result.tick>=740);assert.ok(result.terrain.props>0);
 assert.ok(workers.some(url=>url.includes('physics-worker.js')));assert.ok(workers.some(url=>url.includes('rural-worker.js')));
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('Real browser worker OK',JSON.stringify(result),workers);
}finally{await browser?.close();server.kill();}
