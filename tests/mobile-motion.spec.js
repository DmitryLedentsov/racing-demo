import {test,expect} from '@playwright/test';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://localhost:8087';
test.use({hasTouch:true,deviceScaleFactor:2,viewport:{width:480,height:270},
 launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),
 args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']}});
test.setTimeout(180000);

for(const map of ['rural','vale'])test('Mobile Auto in motion / '+map,async({page})=>{
 const errors=[],assets=[];
 page.on('worker',worker=>{if(worker.url().endsWith('/vale-asset-worker.js'))assets.push(worker.url());});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(/shader error|GL_INVALID|Startup failed|worker failed|worker fallback/i.test(m.text()))errors.push(m.text().slice(0,400));});
 await page.context().route(origin+'/**',async route=>{
  const file=path.resolve(root,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
  if(!file.startsWith(root+path.sep)||!existsSync(file))return route.fulfill({status:404});
  await route.fulfill({path:file});
 });
 await page.goto(origin+'/index.html?mode=free&physics=single&renderer=webgl&map='+map,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.profile&&document.getElementById('loading').hidden||document.getElementById('loadText').textContent.startsWith('Startup failed'));
 expect(errors).toEqual([]);
 await page.keyboard.down('w');
 await page.waitForFunction(()=>Number(document.getElementById('speed').textContent)>28);
 const result=await page.evaluate(async()=>{
  const n=nightshift;
  n.diagnosticCapture.start();
  for(let i=0;i<32;i++)await new Promise(requestAnimationFrame);
  const {profile,frames}=n.diagnosticCapture.stop(),g=n.graphics.info;
  const stages={};
  for(const f of frames)for(const [key,value] of Object.entries(f.stages))stages[key]=(stages[key]??0)+value/frames.length;
  const {beautyTrees,scenery}=n.northwoodDiagnostics();
  return {stages,trees:beautyTrees?.triangles,grass:scenery.grassTriangles,liveProbe:!!n.northwoodDiagnostics().carReflections,mobile:n.mobileDevice,profile,distance:frames.at(-1).position[2]-frames[0].position[2],
   width:g.renderWidth,height:g.renderHeight,hdr:g.hdr,bloom:g.bloom,worker:n.district.streaming.worker,workerTiles:n.district.streaming.workerTiles,
   texture:document.getElementById('northTextureStatus').textContent,blur:g.speedBlur};
 });
 await page.keyboard.up('w');
 console.log(map,JSON.stringify(result));
 expect(result.mobile).toBe(true);
 expect(result.distance).toBeGreaterThan(1);
 expect(result.profile.invalid).toBeNull();
 expect(result.worker).toBe(true);
 expect(result.workerTiles).toBeGreaterThan(0);
 expect(result).toMatchObject({width:408,height:229,hdr:false,bloom:false,liveProbe:false});
 if(map==='vale'){
  expect(assets.length).toBeGreaterThanOrEqual(4);
  // Keep the car on the route to stress tile changes independently from
  // steering. No resets, synchronous stream calls, or skipped render passes.
  const stream=await page.evaluate(async()=>{
   const n=nightshift,body=n.vehicle.body,start=body.translation().z;
   const before=n.district.streaming;
   n.diagnosticCapture.start();
   for(let i=0;i<600&&body.translation().z<start+162;i++){
    const {x,z}=body.translation(),dx=(n.track.center(z+10)-x)/10;
    const speed=32/Math.hypot(dx,1);
    body.setLinvel({x:dx*speed,y:body.linvel().y,z:speed},true);
    await new Promise(requestAnimationFrame);
   }
   const {frames,profile}=n.diagnosticCapture.stop(),after=n.district.streaming;
   return {distance:body.translation().z-start,tiles:after.workerTiles-before.workerTiles,
    completed:after.completed-before.completed,peakStreamingMs:Math.max(...frames.map(f=>f.stages.streaming)),
    frameMs:profile.frameMs};
  });
  console.log('Moving through Pinevale sectors',JSON.stringify(stream));
  expect(stream.distance).toBeGreaterThan(144);
  expect(stream.tiles).toBeGreaterThan(0);
  expect(stream.completed).toBeGreaterThan(0);
 }
 // Check the live race HUD in short landscape viewports, where overlapping
 // touch buttons can make the start button or radio unreachable.
 await page.evaluate(()=>{
  const select=document.getElementById('raceMode');
  select.value='race';select.dispatchEvent(new Event('change'));
 });
 await expect(page.locator('#raceMap canvas')).toBeVisible();
 await expect(page.locator('#raceStart')).toBeInViewport();
 await page.locator('#raceStart').tap({timeout:10000});
 await expect(page.locator('#raceStart')).toBeHidden();
 await expect(page.locator('#raceHUD')).toHaveAttribute('data-phase',/countdown|running/);
 expect(errors).toEqual([]);
});
