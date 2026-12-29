// Browser smoke test for the actual game, independent of a listening HTTP server.
// Run from project root: npx playwright install chromium; node tests/forest-browser.mjs
// Add --mobile to emulate a touch device, --switch to exercise both menu transitions,
// and set SCREENSHOT_DIR to retain screenshots. CHROMIUM_PATH is optional.
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const mobile=process.argv.includes('--mobile'),switchMaps=process.argv.includes('--switch'),live=process.argv.includes('--live');
const browser=await chromium.launch({
 ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,
 args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader',
 ...(process.env.CHROMIUM_PATH?['--single-process','--no-zygote','--disable-gpu-sandbox','--disable-crash-reporter']:[])]
});
const page=await browser.newPage(mobile?{...devices['Pixel 7'],viewport:{width:915,height:412},deviceScaleFactor:1}:{viewport:{width:1280,height:720},deviceScaleFactor:1});
await page.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{value:()=>[]}));
const root=path.resolve('.');
await page.route('http://game.test/**',async route=>{
 const pathname=decodeURIComponent(new URL(route.request().url()).pathname);
 const file=path.resolve(root,'.'+pathname);
 if(!file.startsWith(root+path.sep))return route.fulfill({status:403,body:'Forbidden'});
 try{
  const stat=await fs.stat(file);
  if(stat.isDirectory()){
   // Match a local HTTP server's garage directory listing.
   const entries=await fs.readdir(file,{withFileTypes:true});
   const links=entries.map(e=>{const name=encodeURIComponent(e.name)+(e.isDirectory()?'/':'');return '<a href="'+name+'">'+name+'</a>';}).join('\n');
   return route.fulfill({status:200,body:links,contentType:'text/html'});
  }
  const b=await fs.readFile(file);
  const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
  await route.fulfill({status:200,body:b,contentType:types[path.extname(file)]||'application/octet-stream'});
 }catch{await route.fulfill({status:404,body:'Not found'});}
});
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type(),m.text().slice(0,1200));});
const waitReady=async map=>{
 await page.waitForFunction(map=>window.nightshift?.mapId===map&&window.nightshift.review&&document.getElementById('loading').hidden,map,{timeout:120000});
 await page.evaluate(()=>nightshift.review.pause());
};
const report=()=>page.evaluate(()=>({map:nightshift.mapId,mobile:nightshift.mobileDevice,tree:nightshift.district.treeStats,stream:nightshift.district.streaming,car:nightshift.vehicle.current.p.toArray(),settings:nightshift.district.treeSettings}));
const screenshot=async label=>{if(process.env.SCREENSHOT_DIR){await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({timeout:90000,path:path.join(process.env.SCREENSHOT_DIR,`northwood-${mobile?'mobile':'pc'}-${label}.png`)});}};
try{
 if(live){
  await page.goto('http://game.test/index.html?map=forest&mode=free&physics=worker',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.nightshift?.profile&&document.getElementById('loading').hidden,null,{timeout:120000});
  const initial=await page.evaluate(()=>({status:nightshift.profile.status(),stream:nightshift.district.streaming}));console.log('LIVE INITIAL',JSON.stringify(initial));
  assert.equal(initial.status.mode,'worker');assert.equal(initial.stream.collisionWorker,true);assert.equal(initial.stream.worker,true);
  await page.evaluate(()=>nightshift.diagnosticCapture.start({noRender:true,noAudio:true,noEffects:true}));
  await page.waitForFunction(t=>nightshift.profile.status().tick>t+30,initial.status.tick,{timeout:30000});
  const stall=await page.evaluate(()=>{const t=nightshift.profile.status().tick,start=performance.now();while(performance.now()-start<350){}return t;});
  await page.waitForFunction(t=>nightshift.profile.status().tick>t+25,stall,{timeout:30000});
  const result=await page.evaluate(()=>{const status=nightshift.profile.status();nightshift.diagnosticCapture.stop();return status;});console.log('LIVE STALL',JSON.stringify({before:stall,after:result}));
  assert.ok(result.tick>stall+25);assert.equal(result.mode,'worker');assert.deepEqual(errors,[]);console.log('PASS production browser worker');
 }else{
 await page.goto('http://game.test/index.html?review=1&map=forest',{waitUntil:'domcontentloaded'});
 await waitReady('forest');
 await page.evaluate(()=>{nightshift.review.advance(10);nightshift.review.render()});
 const a=await report();console.log('START',JSON.stringify(a));assert.equal(a.mobile,mobile);
 assert.ok(a.car.every(Number.isFinite));assert.ok(a.tree.lod0>0&&a.tree.lod3>0);
 assert.equal(a.tree.visibleTrees,a.tree.lod0+a.tree.lod1+a.tree.lod2+a.tree.lod3);
 assert.equal(a.settings.lod,mobile?25:35);await screenshot('start');
 // Test the independent Northwood tab and verify that the Clean 3D
 // preset never reactivates retro optics.
 await page.locator('#settings').click();await page.locator('#tab-northwood').click();
 await page.locator('#northPreset').selectOption('high');
 await page.evaluate(()=>nightshift.review.render());
 assert.equal(await page.evaluate(()=>nightshift.graphics.info.worldAO),'high');
 assert.equal(await page.locator('#nw-aoAlgorithm').inputValue(),'gtao');
 await page.locator('#nw-aoAlgorithm').selectOption('ssao');
 await page.evaluate(()=>nightshift.review.render());
 assert.equal(await page.evaluate(()=>nightshift.graphics.info.worldAOAlgorithm),'ssao');
 assert.equal(await page.evaluate(()=>nightshift.graphics.info.worldAO),'high');
 assert.equal(await page.locator('#nw-relief').inputValue(),'high');
 await page.locator('#nw-shadowLod').evaluate(el=>{el.value='70';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.evaluate(()=>nightshift.review.render());
 assert.equal(await page.evaluate(()=>nightshift.district.shadowStats.lodDistance),70);
 await page.locator('#nw-shadowLodReset').click();
 await page.locator('#nw-roadFocus').selectOption('off');
 assert.equal(await page.evaluate(()=>nightshift.northQuality.roadFocus),'off');
 await page.locator('#nw-roadFocus').selectOption('on');
 await page.locator('#nw-ao').selectOption('off');
 assert.equal(await page.locator('#northPreset').inputValue(),'custom');
 await page.evaluate(()=>nightshift.review.render());
 assert.equal(await page.evaluate(()=>nightshift.graphics.info.worldAO),'off');
 await page.locator('#northPreset').selectOption('off');
 assert.ok(await page.evaluate(()=>Object.values(nightshift.northQuality).every(v=>v==='off')));
 await page.locator('#northPreset').selectOption('auto');
 await page.locator('#tab-graphics').click();await page.locator('#style').selectOption('0');
 assert.equal(await page.locator('#look').isDisabled(),true);
 assert.equal(await page.evaluate(()=>nightshift.graphics.info.depth),false);
 await page.locator('#settings').click();
 await page.evaluate(()=>{nightshift.review.reset(220);nightshift.review.advance(10);nightshift.review.render()});
 const b=await report();console.log('STREAMED',JSON.stringify(b));assert.ok(b.car.every(Number.isFinite)&&b.car[2]>210);
 assert.equal(b.tree.visibleTrees,b.tree.lod0+b.tree.lod1+b.tree.lod2+b.tree.lod3);assert.ok(b.tree.visibleTrees>0);await screenshot('streamed');
 if(switchMaps){
  for(const map of ['rural','forest']){
   await page.locator('#settings').click();await page.locator('#tab-game').click();
   await page.locator('#mapSelect').selectOption(map);
   await waitReady(map);
   assert.equal(await page.locator('#mapSelect').inputValue(),map);
   assert.equal(await page.evaluate(()=>localStorage.getItem('nightshift-map-v1')),map);
   console.log('MENU',map,'PASS');await screenshot(map);
  }
 }
 assert.deepEqual(errors,[]);console.log('PASS',mobile?'mobile':'PC');
 }
}catch(e){console.error(e);await screenshot('error').catch(()=>{});process.exitCode=1;}finally{await browser.close();}
