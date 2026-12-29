// Real browser, normal game loop. No screenshots or review mode.
import {chromium} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const seconds=Number(process.env.RACING_SECONDS||30),warmup=Number(process.env.RACING_WARMUP||10);
assert.ok(Number.isFinite(seconds)&&seconds>0&&seconds<=300&&Number.isFinite(warmup)&&warmup>=0);
const software=process.env.RACING_SOFTWARE==='1';
const remote=process.env.RACING_CDP;
const browser=remote?await chromium.connectOverCDP(remote):await chromium.launch({headless:process.env.RACING_HEADFUL!=='1',args:software?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
const report={version:2,seconds,warmup,softwareRequested:software,remote:!!remote,runs:[],errors:[]};
const output=process.env.RACING_REPORT||'physics-isolation.json';
try{
 const cases=[['single',{}],['single',{rawSingle:true}],['worker',{}],...['fixedCamera','noCameraRay','noStreaming','noAudio','noEffects','noRender'].map(k=>['worker',{[k]:true}]),['single',{noRender:true}],['worker',{}],['single',{}],['single',{race:true}],['worker',{race:true}]];
 for(const [mode,options] of cases){
 const page=remote?await browser.contexts()[0].newPage():await browser.newPage({viewport:{width:870,height:520}});
 try{
 page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto(process.env.RACING_URL||'http://127.0.0.1:8000/');
 await page.waitForFunction(()=>window.nightshift?.diagnosticCapture&&document.querySelector('#loading').hidden,null,{timeout:120000});
 report.environment=await page.evaluate(()=>{const gl=window.nightshift.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return {userAgent:navigator.userAgent,cores:navigator.hardwareConcurrency,dpr:devicePixelRatio,viewport:[innerWidth,innerHeight],renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,gpuTimer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2')};});
 await page.locator('#showPerf').evaluate(e=>{if(e.checked){e.checked=false;e.dispatchEvent(new Event('change'));}});
  await page.locator('#physicsMode').evaluate((e,m)=>{e.value=m;e.dispatchEvent(new Event('change'));},mode);
  await page.waitForFunction(()=>!window.nightshift.profile.status().transition,null,{timeout:45000});
  assert.equal(await page.evaluate(()=>window.nightshift.physicsMode()),mode);
  await page.locator('#raceMode').evaluate((e,r)=>{e.value=r?'race':'free';e.dispatchEvent(new Event('change'));},!!options.race);
  await page.evaluate(()=>document.activeElement?.blur());
  await page.keyboard.press('KeyR');
  if(options.race)await page.locator('#raceStart').evaluate(e=>e.click());
  await page.waitForTimeout(warmup*1000);
  await page.evaluate(options=>window.nightshift.diagnosticCapture.start(options),options);
  await page.keyboard.down('KeyW');
  try{await page.waitForTimeout(seconds*1000);}finally{await page.keyboard.up('KeyW');}
  const run=await page.evaluate(()=>window.nightshift.diagnosticCapture.stop());
  report.runs.push(run);
  console.log(JSON.stringify({options,profile:run.profile,worker:run.worker,summary:{...run.summary,longFrames:run.summary.longFrames.length},gpuMs:run.gpuMs,overflow:run.overflow}));
  await writeFile(output,JSON.stringify(report,null,2));
  assert.equal(run.profile.invalid,null);assert.ok(!run.overflow&&run.frames.length>1&&run.profile.ticks>0);
  if(mode==='worker')assert.ok(run.snapshots.length>1,'No worker snapshot measurements');
 }finally{await page.close();}
 }
 assert.deepEqual(report.errors,[]);
}finally{await browser.close();await writeFile(output,JSON.stringify(report,null,2));}
