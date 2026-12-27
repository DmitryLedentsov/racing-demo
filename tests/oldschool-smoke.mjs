import {chromium} from '@playwright/test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
const server=spawn(process.execPath,['tests/static-server.mjs','8071'],{stdio:'ignore'});let browser;
try{
 for(let i=0;i<30;i++){try{await fetch('http://127.0.0.1:8071');break;}catch{await new Promise(r=>setTimeout(r,200));}}
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:640,height:360}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('http://127.0.0.1:8071/?review=1');
 await page.waitForFunction(()=>window.nightshift?.review&&document.querySelector('#loading').hidden,null,{timeout:120000});
 const data=await page.evaluate(()=>{const n=window.nightshift;n.review.pause();n.review.reset(4);n.review.advance(120,{gas:1});n.review.render();return {pipeline:n.graphics.info.pipeline,mode:n.vehicle.tune.physicsPreset,damage:n.race.damage.mode,scaling:n.renderer.domElement.style.imageRendering,speed:n.vehicle.speed,materials:n.district.assetInfo};});
 console.log('Original default',data);assert.equal(data.pipeline,'oldschool');assert.equal(data.mode,'arcade');assert.equal(data.damage,'visual');assert.equal(data.scaling,'pixelated');
 for(let i=0;i<4;i++){const info=await page.evaluate(i=>{const n=window.nightshift;n.graphics.setLook(i);n.review.render();return n.graphics.info;},i);assert.equal(info.fallback,false);assert.equal(info.depth,i!==0);await page.screenshot({path:'nightshift-oldschool-'+i+'.png',timeout:120000});}
 await page.locator('#graphicsPipeline').evaluate(e=>{e.value='enhanced';e.dispatchEvent(new Event('change'));});
 await page.waitForURL(/graphics=enhanced/);
 await page.waitForFunction(()=>window.nightshift?.review&&document.querySelector('#loading').hidden,null,{timeout:120000});
 assert.equal(await page.locator('#graphicsPipeline').inputValue(),'enhanced');
 assert.equal(await page.locator('#aaCars').isDisabled(),false);
 await page.locator('#drivingPreset').evaluate(e=>{e.value='simulation';e.dispatchEvent(new Event('change'));});
 assert.ok(await page.evaluate(()=>window.nightshift.race.entries.every(e=>e.vehicle.tune.physicsPreset==='simulation'&&e.vehicle.tune.tireModel==='brush')));
 assert.deepEqual(errors.filter(e=>!/favicon/i.test(e)),[]);
}finally{await browser?.close();server.kill();}
