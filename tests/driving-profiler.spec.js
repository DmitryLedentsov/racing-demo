import {test,expect} from '@playwright/test';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://localhost:8087';
test.use({viewport:{width:416,height:234},deviceScaleFactor:1,launchOptions:{
 executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),
 args:process.env.TEST_NATIVE?['--no-sandbox','--disable-dev-shm-usage','--enable-gpu']:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']
}});
test.setTimeout(240000);
async function serve(page){
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(/shader error|GL_INVALID|GPUValidationError|Startup failed|worker failed/i.test(m.text()))errors.push(m.text().slice(0,400));});
 await page.context().route(origin+'/**',async route=>{
  const file=path.resolve(root,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
  if(!file.startsWith(root+path.sep)||!existsSync(file)||!statSync(file).isFile())return route.fulfill({status:404});
  await route.fulfill({path:file});
 });
 await page.addInitScript(()=>localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k'));
 return errors;
}

for(const api of ['webgl','webgpu'])test('Standard driving profiler / '+api,async({page})=>{
 const errors=await serve(page);
 await page.goto(origin+'/index.html?review=1&map=vale&mode=free&renderer='+api+'&lighting=standard',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.profile&&document.getElementById('loading').hidden||document.getElementById('loadText').textContent.startsWith('Startup failed'));
 expect(errors).toEqual([]);
 expect(await page.locator('#loadText').textContent()).not.toContain('Startup failed');
 test.skip(api==='webgpu'&&!await page.evaluate(()=>nightshift.renderer.isWebGPURenderer),'WebGPU unavailable');
 const result=await page.evaluate(async()=>{
  const n=nightshift;
  for(const id of ['treeDistance','grassDistance']){
   const e=document.getElementById(id);e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const wait=async count=>{for(let i=0;i<count;i++)await new Promise(requestAnimationFrame);};
  async function measure(driving=false){
   const start=n.profile.status().tick;
   while(n.profile.status().tick<start+24)await wait(1);
   n.diagnosticCapture.start();
   // Follow the centreline at 82 km/h, including during tile changes. Sample
   // rendered game frames only, even when WebGPU skips animation callbacks.
   const body=n.vehicle.body;
   let previous=-1;
   while(n.diagnosticCapture.frameCount<(n.renderer.isWebGPURenderer?120:30)){
    if(driving&&previous!==n.diagnosticCapture.frameCount){
     previous=n.diagnosticCapture.frameCount;
     const {x,z}=body.translation(),slope=(n.track.center(z+10)-x)/10;
     const forward=82/3.6/Math.hypot(slope,1);
     body.setLinvel({x:slope*forward,y:body.linvel().y,z:forward},true);
    }
    await wait(1);
   }
   const report=n.diagnosticCapture.stop(),{frames,profile}=report;
   const peak=Math.max(...frames.map(f=>f.queue?.pending??0));
   return {peak,fps:profile.fps,cpu:profile.cpuMs.mean,physics:report.summary.physicsStepMs,stages:report.summary.stagesMs,
    distance:frames.at(-1).position[2]-frames[0].position[2],trees:n.district.treeStats.triangles,
    grass:n.district.sceneryStats.grassTriangles,gpuMs:report.gpuMs?.mean,scene:Object.values(report.passes)[0],
    memory:report.memory.estimatedBytes,bytes:report.memory.bytes,tracked:report.memory.renderer.total};
  }
  const idle=await measure();
  n.review.setSpeed(82);
  const moving=await measure(true);
  n.review.pause();
  const {world,vehicle:v}=n,R=(await import('rapier')).default;
  n.review.reset();n.review.benchmark(60,{gas:0});
  const ccd=()=>v.body.isCcdEnabled();
  n.review.setSpeed(82);n.review.benchmark(10,{gas:0});
  const cruising=ccd();
  const {x,y,z}=v.body.translation();
  const obstacle=world.createCollider(R.ColliderDesc.cuboid(.1,1,.1).setTranslation(x,y,z+3.8));
  n.review.benchmark(2,{gas:0});
  const approaching=ccd();
  world.removeCollider(obstacle,false);
  n.review.setSpeed(220);n.review.benchmark(2,{gas:0});
  const fast=ccd();
  v.body.setTranslation({x,y:y+4,z},true);
  n.review.setSpeed(20);n.review.benchmark(2,{gas:0});
  return {idle,moving,cruising,approaching,fast,jumping:ccd(),lighting:n.northwoodDiagnostics().lighting};
 });
 for(const row of [result.idle,result.moving]){
  console.log(api,JSON.stringify({peak:row.peak,meters:row.distance,fps:row.fps,cpu:row.cpu,gpu:row.gpuMs,scene:row.scene,
   physics:row.stages.physicsDispatchOrStep.mean,solve:row.physics.worldMs.mean,render:row.stages.render.mean}));
  expect(row).toMatchObject({trees:0,grass:0,scene:{count:api==='webgpu'?120:30}});
  expect(row.bytes.targets).toBeGreaterThan(0);
  expect(row.bytes.textures).toBeGreaterThan(0);
  expect(row.bytes.vertices).toBeGreaterThan(0);
  if(api==='webgpu'){expect(row.peak).toBeGreaterThan(0);expect(row.peak).toBeLessThanOrEqual(2);expect(row.tracked).toBeGreaterThan(0);}
 }
 expect(result).toMatchObject({lighting:'standard',cruising:false,approaching:true,fast:true,jumping:true});
 expect(result.moving.distance).toBeGreaterThan(3);
 expect(result.moving.fps).toBeGreaterThan(result.idle.fps*.65);
 expect(errors).toEqual([]);
});

test('Worker profiling, live HUD and JSON export',async({page})=>{
 const errors=await serve(page);
 page.setDefaultTimeout(90000);
 await page.setViewportSize({width:720,height:540});
 await page.goto(origin+'/index.html?map=rural&mode=free&renderer=webgl&physics=worker',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.diagnosticCapture&&document.getElementById('loading').hidden);
 expect(await page.evaluate(()=>nightshift.physicsMode())).toBe('worker');
 await page.evaluate(()=>nightshift.graphics.setResolution(.5,'fixed'));
 await page.locator('#settings').click();
 await expect(page.locator('#framePacing')).toBeChecked();
 await page.locator('#showPerf').check();
 await page.locator('#profileRecord').click();
 await expect(page.locator('#profileRec')).toBeVisible();
 await page.waitForFunction(()=>nightshift.diagnosticCapture.frameCount>=6);
 await expect(page.locator('#perfPhysics')).toContainText('world');
 await expect(page.locator('#perfMemory')).toContainText('MiB');
 await page.keyboard.press('F3');
 await expect(page.locator('#perfHUD')).toBeHidden();
 await page.locator('#profileRecord').click();
 await expect(page.locator('#profileStatus')).toContainText('frames');
 await expect(page.locator('#profileSummary')).toContainText('worldMs');
 await expect(page.locator('#profileSummary')).toContainText('Game starts');
 const download=page.waitForEvent('download');
 await page.locator('#profileSave').click();
 const file=await download;
 expect(file.suggestedFilename()).toMatch(/^nightshift-.*\.json$/);
 expect(await file.failure()).toBeNull();
 await page.locator('#framePacing').uncheck();
 expect(await page.evaluate(()=>localStorage.getItem('nightshift-webgl-pacing-v1'))).toBe('off');
 const next=await page.evaluate(async()=>{
  const n=nightshift;
  n.diagnosticCapture.start();
  while(n.diagnosticCapture.frameCount<3)await new Promise(requestAnimationFrame);
  const r=n.diagnosticCapture.stop();
  return {pacing:r.summary.pacing,raw:r.frames.every(f=>f.time===f.rafTime),count:r.frames.length,traces:r.workerTrace.length,active:n.diagnosticCapture.active,steps:r.summary.physicsStepMs.worldMs?.count};
 });
 expect(next).toMatchObject({count:3,active:false,raw:true,pacing:{enabledFrames:0,deferredMs:null,frameStartMs:{count:2}}});
 expect(next.traces).toBeGreaterThan(0);
 expect(next.steps).toBeGreaterThan(0);
 expect(errors).toEqual([]);
});
