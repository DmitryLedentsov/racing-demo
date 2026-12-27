// Real browser lifecycle test; deliberately does not use ?review=1 or mock Worker.
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:870,height:520}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'||m.text().includes('[physics-debug]'))console.error(m.text());});
 page.on('requestfailed',r=>console.error('[physics-debug] Request failed',r.url(),r.failure()?.errorText));
 await page.goto(process.env.RACING_URL||'http://127.0.0.1:8000/');
 await page.waitForFunction(()=>window.nightshift?.profile&&document.querySelector('#loading').hidden,null,{timeout:120000});
 const status=()=>page.evaluate(()=>window.nightshift.profile.status());
 const select=async mode=>{await page.locator('#physicsMode').evaluate((e,m)=>{e.value=m;e.dispatchEvent(new Event('change'));},mode);await page.waitForFunction(()=>!window.nightshift.profile.status().transition,null,{timeout:45000});assert.equal((await status()).mode,mode,JSON.stringify(await status()));};
 const advance=async()=>{const {tick}=await status();await page.waitForFunction(t=>window.nightshift.profile.status().tick>t+12,tick,{timeout:30000});};
 assert.equal((await status()).mode,'single');
 await advance();
 for(const mode of ['single','worker','single']){
  await select(mode);await advance();
  const stream=await page.evaluate(()=>window.nightshift.district.streaming);
  assert.equal(stream.remote,mode==='worker');
  if(stream.remote){
   assert.equal(stream.activeProps,0);
   assert.ok((await status()).terrain.props>0);
  }else assert.ok(stream.activeProps>0);
  await page.locator('#physicsPause').evaluate(e=>e.click());await page.waitForTimeout(500);const paused=await status();await page.waitForTimeout(500);assert.equal((await status()).tick,paused.tick);
  await page.locator('#physicsPause').evaluate(e=>e.click());await advance();
  await page.evaluate(()=>window.nightshift.profile.start());
  // Require multiple animation frames even on slow software renderers.
  await Promise.all([page.waitForTimeout(5000),advance()]);
  const result=await page.evaluate(()=>window.nightshift.profile.stop());console.log(JSON.stringify(result));assert.equal(result.invalid,null);assert.ok(result.ticks>0&&result.frameMs.count>0);
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
