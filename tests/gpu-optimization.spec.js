import {test,expect} from '@playwright/test';
import {_electron} from 'playwright';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://nightshift.test';
test.use({viewport:{width:1280,height:720},deviceScaleFactor:1});

async function open(page,lighting='standard'){
 const errors=[],revisions=new Map();
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
 page.on('console',m=>{if(/shader error|GL_INVALID|INVALID_OPERATION|Startup failed/i.test(m.text())){errors.push(m.text().slice(0,1500));console.log('GL ERROR',m.text().slice(0,1500));}});
 await page.route(origin+'/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/main.js'||url.pathname==='/vehicle-lighting.js')revisions.set(url.pathname,url.searchParams.get('v'));
  const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
  if(!file.startsWith(root+path.sep)||!existsSync(file)||!statSync(file).isFile())return route.fulfill({status:404});
  return route.fulfill({path:file});
 });
 await page.addInitScript(()=>{
  localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');
  let seed=1234567;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const raf=window.requestAnimationFrame;
  window.requestAnimationFrame=fn=>{if(fn.name==='loop')window.nightshift?.review?.pause();return raf.call(window,fn);};
 });
 await page.goto(origin+'/index.html?review=1&mode=free&renderer=webgl&map=vale&lighting='+lighting+'&volumeQuality=low',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden||document.getElementById('loadText')?.textContent.startsWith('Startup failed'),null,{timeout:180000});
 expect(errors).toEqual([]);
 // A new entry point must never start with the cached pre-shadow-rate module.
 expect(revisions.get('/main.js')).toBeTruthy();expect(revisions.get('/main.js')).not.toBe('pacing1');
 expect(revisions.get('/vehicle-lighting.js')).toBeTruthy();expect(revisions.get('/vehicle-lighting.js')).not.toBe('finish2');
 expect(await page.evaluate(()=>typeof window.nightshift?.lighting?.setShadowRate)).toBe('function');
 return errors;
}

async function compareDepth(page){
 return page.evaluate(async()=>{
  const n=nightshift,r=n.renderer,gl=r.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info'),timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  n.review.pause();n.graphics.setAA('fxaa','fxaa');n.review.reset(130);n.review.advance(12);
  r.info.autoReset=false;
  const render=()=>{n.district.beginRenderFrame();r.info.reset();n.graphics.render(0);};
  const read=()=>{const a=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;};
  n.graphics.setDepthPrepass(false);render();const original=read();
  n.graphics.setDepthPrepass(true);render();const actual=read(),active=n.graphics.info.depthPrepass.active;
  let differences=0,large=0,sum=0,max=0;
  for(let i=0;i<actual.length;i++){const delta=Math.abs(original[i]-actual[i]);differences+=delta>0;large+=delta>4;sum+=delta;max=Math.max(max,delta);}
  n.graphics.setDepthPrepass('cover');render();const cover=read(),coverActive=n.graphics.info.depthPrepass.active;
  let coverDifference=0;for(let i=0;i<cover.length;i++)coverDifference+=Math.abs(original[i]-cover[i]);
  const modes=['off','cover','full'],values=modes.map(mode=>({mode,samples:[],calls:0,triangles:0}));
  for(const row of values){n.graphics.setDepthPrepass(row.mode);for(let i=0;i<5;i++)render();row.calls=r.info.render.calls;row.triangles=r.info.render.triangles;}
  if(timer)for(let i=0;i<10;i++)for(let k=0;k<values.length;k++){
   const row=values[(i+k)%values.length];n.graphics.setDepthPrepass(row.mode);
   const query=gl.createQuery();gl.beginQuery(timer.TIME_ELAPSED_EXT,query);render();gl.endQuery(timer.TIME_ELAPSED_EXT);gl.flush();
   for(let j=0;j<60&&!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE);j++)await new Promise(requestAnimationFrame);
   if(gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(timer.GPU_DISJOINT_EXT))row.samples.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);
   gl.deleteQuery(query);
  }
  const rows=values.map(row=>({mode:row.mode,gpuMs:row.samples.length?row.samples.reduce((a,b)=>a+b,0)/row.samples.length:null,samples:row.samples.length,calls:row.calls,triangles:row.triangles}));
  n.graphics.setDepthPrepass('full');
  n.graphics.setAA('taa2','taa2');render();const taa=n.graphics.info.depthPrepass.active;
  const msaa=n.graphics.aaOptions.find(o=>o.id==='msaa4'&&!o.disabled);let msaaActive=null;
  if(msaa){n.graphics.setAA('msaa4','msaa4');render();msaaActive=n.graphics.info.depthPrepass.active;}
  n.graphics.setDepthPrepass(false);
  return {active,coverActive,coverMean:coverDifference/cover.length,taa,msaaActive,differences,large,mean:sum/actual.length,max,pixels:actual.length,rows,adapter:debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)};
 });
}

test('WebGL depth prepass retains forest cutouts and terrain depth',async({page})=>{
 test.setTimeout(240000);const errors=await open(page,'dynamic');const result=await compareDepth(page);
 console.log(JSON.stringify(result));expect(result.active).toBe(true);expect(result.taa).toBe(true);if(result.msaaActive!==null)expect(result.msaaActive).toBe(false);
 expect(result.mean).toBeLessThan(.05);expect(result.coverActive).toBe(true);expect(result.coverMean).toBeLessThan(.05);expect(result.large/result.pixels).toBeLessThan(.001);expect(errors).toEqual([]);
 const shadow=await page.evaluate(()=>{
  const n=nightshift;n.graphics.setAA('fxaa','fxaa');
  n.graphics.setForestQuality({...n.northQuality,ao:'high',aoAlgorithm:'gtao'});n.district.beginRenderFrame();n.graphics.render(0);
  const gtao=n.graphics.info.worldAOAlgorithm;
  n.graphics.setForestQuality({...n.northQuality,ao:'high',aoAlgorithm:'ssao'});n.district.beginRenderFrame();n.graphics.render(0);
  const ssao=n.graphics.info.worldAOAlgorithm;
  function count(rate){
   n.lighting.setShadowRate(rate);const initial=n.lighting.shadowUpdates;
   for(let i=0;i<8;i++){n.lighting.update(1/120);n.district.beginRenderFrame();n.graphics.render(0);}
   return n.lighting.shadowUpdates-initial;
  }
  const cached=count(30),full=count(0);return {cached,full,gtao,ssao};
 });
 expect(shadow.gtao).toBe('gtao');expect(shadow.ssao).toBe('ssao');expect(shadow.cached).toBeGreaterThan(0);expect(shadow.cached).toBeLessThan(shadow.full);expect(shadow.full).toBe(8);expect(errors).toEqual([]);
 console.log('Shadow cadence',JSON.stringify(shadow));
});

test('Electron native multi-draw and depth prepass',async()=>{
 test.skip(!process.env.NS_ELECTRON,'Run with NS_ELECTRON=1 to launch the desktop app');test.setTimeout(240000);
 const env={...process.env,NIGHTSHIFT_URL:'about:blank',NIGHTSHIFT_WEBGL_DRAFT:'1'};delete env.ELECTRON_RUN_AS_NODE;
 const app=await _electron.launch({args:[path.join(root,'desktop.cjs'),'--ozone-platform=headless','--disable-dev-shm-usage'],env,timeout:60000});
 try{
  const page=await app.firstWindow();await page.setViewportSize({width:1280,height:720});const errors=await open(page);
  const depth=await compareDepth(page);console.log('Electron depth',JSON.stringify(depth));expect(depth.active).toBe(true);expect(depth.mean).toBeLessThan(.05);expect(depth.coverActive).toBe(true);expect(depth.coverMean).toBeLessThan(.05);
  const result=await page.evaluate(()=>{
   const n=nightshift,r=n.renderer,gl=r.getContext(),extension=gl.getExtension('WEBGL_multi_draw');
   n.graphics.setAA('fxaa','fxaa');n.review.reset(4);n.review.advance(10);
   const render=()=>{n.district.beginRenderFrame();n.graphics.render(0);};
   const read=()=>{const a=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;};
   n.district.multiDraw.setEnabled(false);render();const before=read();
   let calls=0;
   if(extension){const draw=extension.multiDrawElementsWEBGL;extension.multiDrawElementsWEBGL=function(...args){calls++;return draw.apply(this,args);};}
   n.district.multiDraw.setEnabled(true);render();const after=read(),info=n.district.multiDraw.info;
   let sum=0;for(let i=0;i<after.length;i++)sum+=Math.abs(after[i]-before[i]);
   n.district.multiDraw.setEnabled(false);
   return {supported:!!extension,calls,info,mean:sum/after.length};
  });
  console.log('Electron multi-draw',JSON.stringify(result));
  if(result.supported){expect(result.info.active).toBe(true);expect(result.calls).toBeGreaterThan(0);expect(result.mean).toBeLessThan(.05);}else expect(result.info.active).toBe(false);
  const compression=await page.evaluate(()=>{
   const supported=nightshift.renderer.extensions.has('WEBGL_compressed_texture_etc');
   const before=document.getElementById('northTextureStatus').textContent;
   localStorage.setItem('nightshift-northwood-quality-v3-pc-textures','etc2');return {supported,before};
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden||document.getElementById('loadText')?.textContent.startsWith('Startup failed'),null,{timeout:180000});
  const compressed=await page.locator('#northTextureStatus').textContent();
  console.log('Electron texture compression',JSON.stringify({...compression,compressed}));
  if(compression.supported)expect(parseInt(compressed,10)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
 }finally{await app.close();}
});
