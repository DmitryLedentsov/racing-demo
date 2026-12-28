import {chromium,devices} from '@playwright/test';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const web=process.env.NIGHTSHIFT_WEB_ROOT||'android/.build/assets/web';
const server=spawn('python3',['-m','http.server','8079','--bind','127.0.0.1','--directory',web],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<40;i++){try{if((await fetch('http://127.0.0.1:8079/index.html')).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 const page=await browser.newPage({viewport:{width:640,height:360}});
 await page.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{value:()=>[]}));
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log('CONSOLE ERROR',m.text().slice(0,4000));}});
 await page.goto('http://127.0.0.1:8079/?review=1&physics=single');
 await page.waitForFunction(()=>window.nightshift&&document.querySelector('#loading').hidden,null,{timeout:120000});
 await page.evaluate(()=>nightshift.review.pause());
 const pc=await page.evaluate(()=>({mobile:nightshift.mobileDevice,graphics:nightshift.graphics.info,filter:document.querySelector('#anisotropy').value,indices:nightshift.renderOptions.stats(),parts:nightshift.car.parts.body.children.map(m=>({name:m.name,materials:[m.material].flat().map(x=>x.name)}))}));
 console.log('PC',JSON.stringify(pc));assert.equal(pc.mobile,false);assert.equal(pc.graphics.resolutionMode,'fixed');assert.equal(pc.graphics.renderWidth,640);assert.ok(pc.indices.indexed>0);
 await page.locator('#settings').click();await page.locator('#tab-physics').click();assert.ok(await page.locator('#physicsMode').isVisible());await page.locator('#tab-game').click();assert.ok(await page.locator('#carList').isVisible());await page.locator('#tab-graphics').click();
 await page.locator('#graphicsPreset').selectOption('ultralow');
 assert.equal(await page.evaluate(()=>nightshift.tireFX.quality),'low');
 await page.locator('#graphicsPreset').selectOption('auto');
 await page.locator('#close').click();
 await page.evaluate(()=>{const n=nightshift;n.review.cameraMode(3);n.car.parts.surfaceWeather.amount.set(.7,.95,.9,1);n.review.advance(10);n.review.render();});
 await page.screenshot({path:'../surface-desktop.png'});
 const stats=await page.evaluate(()=>{const n=nightshift,fx=n.tireFX;fx.setQuality('low');const state={speed:80,velocity:new n.car.root.position.constructor(0,0,20),wheels:Array.from({length:4},()=>({point:new n.car.root.position.constructor(0,1,0),mount:{x:1},groundSurface:{particle:'mud',loose:true},contact:true,slip:.9,bump:.8}))};for(let i=0;i<60;i++)fx.update(1/30,[],state);const low=fx.activeCount;fx.setQuality('off');return {low,off:fx.activeCount,capacity:fx.capacity};});
 assert.ok(stats.low>0&&stats.low<=96);assert.equal(stats.off,0);console.log('Particle stats',stats);
 // Verify switching to an imported FBX creates a new weather state and indexed rest geometry.
 await page.locator('#settings').click();await page.locator('#tab-game').click();
 await page.locator('#carList option[value="quattro/quattro.fbx"]').waitFor({state:'attached',timeout:30000});
 await page.locator('#carList').selectOption('quattro/quattro.fbx');
 await page.waitForFunction(()=>nightshift.car.assetInfo?.model==='quattro.fbx'&&!document.querySelector('#carList').disabled,null,{timeout:120000});
 const imported=await page.evaluate(()=>({model:nightshift.car.assetInfo.model,weather:!!nightshift.car.parts.surfaceWeather,indexed:nightshift.renderOptions.stats()}));
 console.log('Imported',JSON.stringify(imported));assert.ok(imported.weather&&imported.indexed.indexed>0);
 assert.deepEqual(errors.filter(e=>!e.includes('404')&&!e.includes('favicon')),[]);
 await page.close();
 const mobile=await browser.newPage({...devices['Pixel 7'],viewport:{width:800,height:360},deviceScaleFactor:2.5});
 await mobile.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{value:()=>[]}));
 mobile.on('pageerror',e=>console.log('MOBILE ERROR',e.message));
 await mobile.goto('http://127.0.0.1:8079/?review=1&physics=single');
 await mobile.waitForFunction(()=>window.nightshift&&document.querySelector('#loading').hidden,null,{timeout:120000});
 const m=await mobile.evaluate(()=>{nightshift.review.pause();return {mobile:nightshift.mobileDevice,graphics:nightshift.graphics.info,filter:document.querySelector('#anisotropy').value};});
 console.log('Mobile',JSON.stringify(m));
 assert.ok(m.mobile);assert.equal(m.graphics.resolutionMode,'native');assert.equal(m.graphics.renderWidth,1200);assert.equal(m.graphics.cars,'fxaa');assert.equal(m.graphics.world,'fxaa');
 await mobile.locator('#settings').click();await mobile.screenshot({path:'../surface-mobile-menu.png'});
 console.log('Surface browser verification passed');
}finally{await browser?.close();server.kill();}
