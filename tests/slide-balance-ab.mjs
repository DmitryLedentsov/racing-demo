import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
const out='handling-ab';mkdirSync(out,{recursive:true});
const server=resolve('tests/static-server.mjs');
const servers=[spawn(process.execPath,[server,'8072'],{cwd:resolve('original-build'),stdio:'inherit'}),spawn(process.execPath,[server,'8073'],{cwd:resolve('before-build'),stdio:'inherit'}),spawn(process.execPath,[server,'8074'],{stdio:'inherit'})];
let browser;
try{
 for(const port of [8072,8073,8074])for(let i=0;i<50;i++){try{await fetch('http://127.0.0.1:'+port);break;}catch{await new Promise(r=>setTimeout(r,200));}}
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const results={};
 let originalHalf;
 for(const [label,port] of [['original',8072],['before',8073],['tuned',8074]]){
  const page=await browser.newPage({viewport:{width:640,height:360}});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+port+'/?review=1');
  await page.waitForFunction(()=>window.nightshift?.review&&document.querySelector('#loading').hidden,null,{timeout:120000});
  const report=await page.evaluate(async({label,originalHalf})=>{
   const n=window.nightshift,{vehicle:v,world,track,district,race,review}=n;
   const R=(await import('rapier')).default;
   const dt=1/120,zero={gas:0,reverse:0,steer:0,hand:false};
   const clamp=(a,b,c)=>Math.max(b,Math.min(c,a)),deg=x=>x*180/Math.PI;
   const heading=q=>Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));
   function state(){
    const b=v.body,p=b.translation(),q=b.rotation(),l=b.linvel(),yaw=heading(q),velYaw=Math.atan2(l.x,l.z);
    const slip=Math.atan2(Math.sin(velYaw-yaw),Math.cos(velYaw-yaw));
    return {x:p.x,y:p.y,z:p.z,yaw:deg(yaw),slip:deg(slip),speed:Math.hypot(l.x,l.z)*3.6,yawRate:deg(b.angvel().y),up:1-2*(q.x*q.x+q.z*q.z),contacts:v.wheels.filter(w=>w.contact).length,shock:v.rearShock||0,recovery:v.hitRecovery||0,steer:v.steerCommand,loads:v.wheels.map(w=>w.load)};
   }
   function tick(cmd={}){race.beforeStep(dt,{...zero,...cmd});world.step();race.afterStep(dt);}
   review.pause();review.reset(4);for(let i=0;i<180;i++)tick();
   const geometry={half:{...v.collider.halfExtents()},radius:v.radius,mounts:v.wheels.map(w=>w.mount.toArray()),tune:{...v.tune},weather:track.weather?{wetness:track.weather.wetness,target:track.weather.target,override:track.weather.override}:null};
   const baseline={...v.tune,slideSideAssist:1,rearGripBias:0,rearSlipAngle:.052,slideFalloff:.13,rearShockLoss:.68};
 const balanced={...baseline,grassBoost:.02,slideSideAssist:.45,rearGripBias:.02,rearSlipAngle:.049,rearShockLoss:.55,slideFalloff:.17};
 const profiles=label==='tuned'?{
 'current':baseline,
 'balanced':{...balanced,grassBoost:0},
 'balanced-02':balanced,
 'balanced-65':{...balanced,slideSideAssist:.65},
 'balanced-75':{...balanced,slideSideAssist:.75},
 'light-02':{...balanced,slideSideAssist:.60,rearGripBias:.01,rearSlipAngle:.050,rearShockLoss:.58,slideFalloff:.16},
 'light-03':{...balanced,grassBoost:.03,slideSideAssist:.60,rearGripBias:.01,rearSlipAngle:.050,rearShockLoss:.58,slideFalloff:.16},
 'no-extra-grass':{...balanced,grassBoost:0,slideSideAssist:.65}
 }:{[label]:{}};
 const variants=Object.keys(profiles);
   const cases=[];
   function prepare(z,km,offset,variant){
    Object.assign(v.tune,profiles[variant]);review.reset(z);
    if(offset){const spawn=track.spawnAt(z);v.reset({...spawn,x:spawn.x+offset});}
    world.step();for(let i=0;i<180;i++)tick();
    review.setSpeed(km);
   }
   function run({name,z,km,offset=0,kind,variant}){
    prepare(z,km,offset,variant);
    const start=state(),frames=[],cmds=[];let movingSlipSum=0,slipTicks=0,peakSlip=0,peakYaw=0,minContacts=4,minUp=1,shock=0,peakMovingSlip=0,firstRecovery=null,recoverCount=0,loss=0;
    if(kind==='slip'||kind==='impact'){
     const yaw=heading(v.body.rotation()),angle=yaw-Math.PI/5;
     v.body.setLinvel({x:Math.sin(angle)*km/3.6,y:0,z:Math.cos(angle)*km/3.6},true);
     v.body.setAngvel({x:0,y:1.55,z:0},true);
     if(kind==='impact'){v.rearShock=.65;v.hitRecovery=.9;}
    }
    for(let i=0;i<360;i++){
     const s=state();let cmd;
     if(kind==='reversal')cmd={gas:.6,steer:i<60?1:i<120?-1:0};
     else if(kind==='handbrake'&&i<54)cmd={gas:.65,steer:1,hand:true};
     else cmd={gas:.5,steer:clamp(s.slip/24-s.yawRate/180,-1,1)};
     if(i%30===0)cmds.push(cmd);
     tick(cmd);
     const a=state();peakSlip=Math.max(peakSlip,Math.abs(a.slip));if(a.speed>15){peakMovingSlip=Math.max(peakMovingSlip,Math.abs(a.slip));movingSlipSum+=Math.abs(a.slip);slipTicks++;}peakYaw=Math.max(peakYaw,Math.abs(a.yawRate));minContacts=Math.min(minContacts,a.contacts);minUp=Math.min(minUp,a.up);shock=Math.max(shock,a.shock);
     const release=kind==='reversal'?120:kind==='handbrake'?54:0;
     if(i>=release&&Math.abs(a.slip)<8&&Math.abs(a.yawRate)<25&&a.speed>12){recoverCount++;if(recoverCount>=18&&firstRecovery===null)firstRecovery=(i-release-17)*dt;}else recoverCount=0;
     if(a.contacts<3)loss++;
     if(i%30===29)frames.push(a);
    }
    cases.push({name,variant,z,km,offset,start,meanSlip:movingSlipSum/Math.max(1,slipTicks),peakSlip,peakMovingSlip,peakYaw,minContacts,minUp,shock,firstRecovery,contactLossSeconds:loss*dt,end:state(),frames,cmds});
   }
   for(const variant of variants)for(const cfg of [
    {name:'reversal-road45',z:4,km:45,kind:'reversal'},
    {name:'reversal-road70',z:60,km:70,kind:'reversal'},
    {name:'reversal-grass',z:60,km:55,offset:8,kind:'reversal'},
    {name:'crest-reversal',z:119,km:78,kind:'reversal'},
    {name:'handbrake-road',z:4,km:60,kind:'handbrake'},
    {name:'handbrake-grass',z:60,km:60,offset:8,kind:'handbrake'},
    {name:'slip-road',z:4,km:60,kind:'slip'},
    {name:'slip-grass',z:60,km:60,offset:8,kind:'slip'},
    {name:'impact-recovery',z:4,km:60,kind:'impact'},
    {name:'slip-road70',z:4,km:70,kind:'slip'},
    {name:'impact-grass',z:60,km:55,offset:8,kind:'impact'},
    {name:'slip-field-20',z:20,km:55,offset:-10,kind:'slip'},
    {name:'slip-field-92',z:92,km:60,offset:11,kind:'slip'},
    {name:'handbrake-field-40',z:40,km:65,offset:-10,kind:'handbrake'},
    {name:'slip-road-25',z:25,km:55,kind:'slip'},
    {name:'slip-road-80',z:80,km:65,kind:'slip'},
   ])run({...cfg,variant});
   // Compare height, surface normal and grip across the actual colliders.
   review.reset(60);
   const terrain=[];
   for(let z=50;z<80;z+=.73)for(const offset of [-6,-3,0,3,6]){
    const x=track.center(z)+offset,hit=world.castRayAndGetNormal(new R.Ray({x,y:track.height(x,z)+3,z},{x:0,y:-1,z:0}),8,true,undefined,undefined,undefined,v.body);
    terrain.push({x,z,h:hit?track.height(x,z)+3-(hit.timeOfImpact??hit.toi):null,normal:hit?{...hit.normal}:null,grip:(track.arcadeSurface??track.surface)(x,z,0).grip});
   }
   prepare(4,45,0,label==='tuned'?'current':label);review.advance(36,{gas:.5,steer:1});review.advance(48,{gas:.5,steer:-1});
   return {geometry,cases,terrain};
  },{label,originalHalf});
  if(label==='original')originalHalf=report.geometry.half;
  await page.screenshot({path:out+'/'+label+'-countersteer.png'});
  // Actual keyboard inputs and animation loop, not review.advance.
  const keyMetrics=await page.evaluate(()=>{
   const n=window.nightshift;n.review.pause();n.review.reset(4);n.review.advance(180);n.review.setSpeed(55);
   const v=n.vehicle,step=v.step.bind(v),frames=[],start=performance.now();let ticks=0,steerTicks=0;
   v.step=(dt,input)=>{ticks++;if(input.steer)steerTicks++;return step(dt,input);};
   let previous=start,running=true;function raf(now){if(!running)return;frames.push(now-previous);previous=now;requestAnimationFrame(raf);}requestAnimationFrame(raf);
   window.stopHandlingAB=()=>{running=false;v.step=step;return {ticks,steerTicks,wallMs:performance.now()-start,frameMs:frames.sort((a,b)=>a-b),speed:v.speed,p:{...v.body.translation()},yawRate:v.body.angvel().y};};
   n.review.resume();return true;
  });
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);await page.keyboard.down('KeyA');await page.waitForTimeout(500);await page.keyboard.up('KeyA');await page.keyboard.down('KeyD');await page.waitForTimeout(500);await page.keyboard.up('KeyD');await page.waitForTimeout(1200);await page.keyboard.up('KeyW');
  report.keyboard=await page.evaluate(()=>window.stopHandlingAB());report.errors=errors;
  await page.screenshot({path:out+'/'+label+'-keyboard.png'});await page.close();
  results[label]=report;
  console.log('GEOMETRY',label,JSON.stringify(report.geometry));
  console.log('KEYBOARD',label,JSON.stringify({...report.keyboard,frameMs:undefined,medianFrameMs:report.keyboard.frameMs[Math.floor(report.keyboard.frameMs.length/2)],p95FrameMs:report.keyboard.frameMs[Math.floor(report.keyboard.frameMs.length*.95)]}));
  for(const c of report.cases)console.log('CASE',JSON.stringify({name:c.name,variant:c.variant,peakSlip:c.peakSlip,peakMovingSlip:c.peakMovingSlip,meanSlip:c.meanSlip,peakYaw:c.peakYaw,minUp:c.minUp,firstRecovery:c.firstRecovery,contactLossSeconds:c.contactLossSeconds,end:{speed:c.end.speed,slip:c.end.slip},shock:c.shock}));
  writeFileSync(out+'/results.json',JSON.stringify(results,null,2));
 }
 let maxHeight=0,maxNormalAngle=0,sumHeight=0,sumAngle=0,maxGrip=0;const a=results.original.terrain,b=results.tuned.terrain;
 for(let i=0;i<a.length;i++){if(a[i].h===null||b[i].h===null)continue;const d=Math.abs(a[i].h-b[i].h);maxHeight=Math.max(maxHeight,d);sumHeight+=d;const n=a[i].normal,m=b[i].normal,angle=Math.acos(Math.max(-1,Math.min(1,n.x*m.x+n.y*m.y+n.z*m.z)))*180/Math.PI;maxNormalAngle=Math.max(maxNormalAngle,angle);sumAngle+=angle;maxGrip=Math.max(maxGrip,Math.abs(a[i].grip-b[i].grip));}
 console.log('TERRAIN',JSON.stringify({count:a.length,maxHeight,meanHeight:sumHeight/a.length,maxNormalAngle,meanNormalAngle:sumAngle/a.length,maxGrip}));
}finally{await browser?.close();servers.forEach(s=>s.kill());}
