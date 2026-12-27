import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
const out='driving-review';mkdirSync(out,{recursive:true});
const server=resolve('tests/static-server.mjs');
const builds=[['original',8072,'original-build'],['before',8073,'before-build'],['current',8074,'.']];
const servers=builds.map(([,port,dir])=>spawn(process.execPath,[server,String(port)],{cwd:resolve(dir),stdio:'ignore'}));
let browser;
try{
 for(const [,port] of builds)for(let i=0;i<50;i++){try{await fetch('http://127.0.0.1:'+port);break;}catch{await new Promise(r=>setTimeout(r,200));}}
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const result={};
 for(const [label,port] of builds){
  const page=await browser.newPage({viewport:{width:640,height:360}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port+'/?review=1');
  await page.waitForFunction(()=>window.nightshift?.review&&document.querySelector('#loading').hidden,null,{timeout:120000});
  const data=await page.evaluate(()=>{
   const {vehicle:v,track:t,world:w,race,review:r,district,steeringLimit}=window.nightshift;
   const dt=1/120,zero={gas:0,reverse:0,steer:0,hand:false};
   const deg=a=>a*180/Math.PI,clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
   const heading=q=>Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));
   function sample(){
    const b=v.body,p=b.translation(),q=b.rotation(),l=b.linvel(),ang=b.angvel(),yaw=heading(q);
    const slip=Math.atan2(Math.sin(Math.atan2(l.x,l.z)-yaw),Math.cos(Math.atan2(l.x,l.z)-yaw));
    return {p:{...p},speed:Math.hypot(l.x,l.z)*3.6,roll:deg(Math.atan2(2*(q.w*q.z+q.x*q.y),1-2*(q.x*q.x+q.z*q.z))),pitch:deg(Math.asin(clamp(2*(q.w*q.x-q.y*q.z),-1,1))),up:1-2*(q.x*q.x+q.z*q.z),slip:deg(slip),yawRate:deg(ang.y),yaw:deg(yaw),contacts:v.wheels.filter(x=>x.contact).length,lengths:v.wheels.map(x=>x.length),loads:v.wheels.map(x=>x.load),height:p.y-t.height(p.x,p.z),steer:v.steerCommand};
   }
   function tick(cmd=zero){race.beforeStep(dt,{...zero,...cmd});w.step();race.afterStep(dt);}
   function prepare(z,km,offset=0){r.pause();r.reset(z);if(offset){const s=t.spawnAt(z);v.reset({...s,x:s.x+offset});}w.step();for(let i=0;i<180;i++)tick();r.setSpeed(km);}
   function measure(name,z,km,steps,command,offset=0){
    prepare(z,km,offset);const start=sample(),frames=[];let minUp=1,air=0,partial=0,peakRoll=0,peakPitch=0,peakYaw=0,peakSlip=0,minLen=Infinity,maxLen=0,maxY=0,maxLoad=0;
    for(let i=0;i<steps;i++){
     if(i%12===0){const p=v.body.translation();district.updateStreaming(p,v.body.linvel());}
     tick(command(i,sample()));
     const s=sample();minUp=Math.min(minUp,s.up);if(!s.contacts)air++;if(s.contacts<3)partial++;peakRoll=Math.max(peakRoll,Math.abs(s.roll));peakPitch=Math.max(peakPitch,Math.abs(s.pitch));peakYaw=Math.max(peakYaw,Math.abs(s.yawRate));if(s.speed>15)peakSlip=Math.max(peakSlip,Math.abs(s.slip));minLen=Math.min(minLen,...s.lengths);maxLen=Math.max(maxLen,...s.lengths);maxY=Math.max(maxY,s.height);maxLoad=Math.max(maxLoad,...s.loads);if(i%12===11)frames.push(s);
    }
    return {name,start,end:sample(),minUp,airSeconds:air*dt,partialSeconds:partial*dt,peakRoll,peakPitch,peakYaw,peakSlip,minLen,maxLen,maxY,maxLoad,frames};
   }
   let rampZ=130,peak=0;for(let z=117;z<150;z+=.25){const f=t.feature(z);if(f.ramp>peak){peak=f.ramp;rampZ=z;}}
   const cases=[
    measure('launch-brake',4,0,240,i=>i<120?{gas:1}:{reverse:1}),
    measure('left-right-45',4,45,240,i=>({gas:.4,steer:i<60?1:i<120?-1:0})),
    measure('left-right-60',4,60,240,i=>({gas:.4,steer:i<60?.7:i<120?-.7:0})),
    measure('jump-78',rampZ-17,78,240,()=>({gas:.4})),
    measure('rough-grass',60,48,240,()=>({gas:.35}),8),
    measure('road-follow-65',4,65,720,(i,s)=>{
     const p=s.p,look=12,dx=t.center(p.z+look)-p.x,err=Math.atan2(Math.sin(Math.atan2(dx,look)-s.yaw*Math.PI/180),Math.cos(Math.atan2(dx,look)-s.yaw*Math.PI/180));
     const wb=Math.abs((v.wheels[0].mount.z+v.wheels[1].mount.z-v.wheels[2].mount.z-v.wheels[3].mount.z)*.5);
     const desired=Math.atan2(2*wb*Math.sin(err),Math.hypot(dx,look)),limit=steeringLimit(s.speed/3.6,wb,v.tune.steer);
     return {gas:s.speed<65?.5:0,reverse:s.speed>75?.25:0,steer:clamp(desired/limit,-1,1)};
    })
   ];
   return {build:window.nightshift.build,geometry:{half:{...v.collider.halfExtents()},radius:v.radius,rest:v.rest,tune:{...v.tune}},cases};
  });
  // Drive the real game loop through keyboard events. Hold each key for
  // a fixed number of physics updates, avoiding software-renderer FPS bias.
  await page.evaluate(()=>{
   const n=window.nightshift;n.review.pause();n.review.reset(4);n.review.advance(180);n.review.setSpeed(45);
   const v=n.vehicle,step=v.step.bind(v),frames=[],timings=[];let count=0,last=performance.now();
   v.step=(dt,input)=>{const a=step(dt,input);count++;const b=v.body,p=b.translation(),q=b.rotation(),l=b.linvel();frames.push({tick:count,gas:input.gas,steer:input.steer,hand:input.hand,p:{...p},speed:Math.hypot(l.x,l.z)*3.6,up:1-2*(q.x*q.x+q.z*q.z),yaw:2*Math.atan2(q.y,q.w),yawRate:b.angvel().y,contacts:v.wheels.filter(w=>w.contact).length});return a;};
   let active=true;function raf(now){if(!active)return;timings.push(now-last);last=now;requestAnimationFrame(raf);}requestAnimationFrame(raf);
   window.driveReview={count:()=>count,stop:()=>{active=false;v.step=step;return {frames,timings};}};
   n.review.resume();
  });
  async function hold(keys,ticks){
   for(const k of keys)await page.keyboard.down(k);
   const start=await page.evaluate(()=>window.driveReview.count());
   await page.waitForFunction(x=>window.driveReview.count()>=x,start+ticks,{timeout:60000});
   for(const k of keys.reverse())await page.keyboard.up(k);
  }
  await hold(['KeyW'],36);await hold(['KeyW','KeyA'],36);await hold(['KeyW','KeyD'],48);await hold(['KeyW'],36);await hold(['KeyW','Space','KeyD'],24);await hold(['KeyW','KeyA'],48);
  data.keyboard=await page.evaluate(()=>{window.nightshift.review.pause();return window.driveReview.stop();});data.errors=errors;
  await page.screenshot({path:out+'/'+label+'-keyboard.png'});
  await page.evaluate(()=>{const n=window.nightshift;n.review.reset(119);n.review.advance(150);n.review.setSpeed(78);n.review.advance(100,{gas:.4});});
  await page.screenshot({path:out+'/'+label+'-ramp.png'});
  result[label]=data;await page.close();
  console.log('BUILD',label,JSON.stringify(data.geometry));
  for(const c of data.cases)console.log('DRIVE',JSON.stringify({build:label,name:c.name,endSpeed:c.end.speed,peakRoll:c.peakRoll,peakPitch:c.peakPitch,peakSlip:c.peakSlip,peakYaw:c.peakYaw,minUp:c.minUp,air:c.airSeconds,partial:c.partialSeconds,minLen:c.minLen,maxLen:c.maxLen,maxY:c.maxY,maxLoad:c.maxLoad}));
  const k=data.keyboard,sorted=k.timings.slice().sort((a,b)=>a-b);
  console.log('KEYS',label,JSON.stringify({ticks:k.frames.length,steered:k.frames.filter(f=>f.steer).length,minUp:Math.min(...k.frames.map(f=>f.up)),peakYaw:Math.max(...k.frames.map(f=>Math.abs(f.yawRate))),end:k.frames.at(-1),medianMs:sorted[Math.floor(sorted.length/2)],errors}));
  writeFileSync(out+'/results.json',JSON.stringify(result,null,2));
 }
}finally{await browser?.close();servers.forEach(s=>s.kill());}
