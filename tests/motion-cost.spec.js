import {test,expect} from '@playwright/test';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://localhost:8087';
test.use({viewport:{width:416,height:234},deviceScaleFactor:1,launchOptions:{
 executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),
 args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']
}});
test.setTimeout(240000);
for(const api of ['webgl','webgpu'])test('Motion cost / Ultra Extreme '+api,async({page})=>{
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(/shader error|GL_INVALID|GPUValidationError|Startup failed|worker failed/i.test(m.text()))errors.push(m.text().slice(0,400));});
 await page.context().route(origin+'/**',async route=>{
  const file=path.resolve(root,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
  if(!file.startsWith(root+path.sep)||!existsSync(file))return route.fulfill({status:404});
  await route.fulfill({path:file});
 });
 await page.addInitScript(()=>localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k'));
 await page.goto(origin+'/index.html?review=1&map=vale&mode=free&renderer='+api+'&lighting=ultra&volumeQuality=extreme',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden||document.getElementById('loadText').textContent.startsWith('Startup failed'));
 expect(errors).toEqual([]);
 test.skip(api==='webgpu'&&!await page.evaluate(()=>nightshift.renderer.isWebGPURenderer),'No WebGPU');
 const rows=await page.evaluate(async()=>{
  const n=nightshift,r=n.renderer,scene=n.car.root.parent,review=n.review;
  review.pause();review.advance(10);
  const gpu=r.backend?.device,gl=gpu?null:r.getContext();
  let writes,bytes,large,drawMs,culled;
  function record(size){writes++;bytes+=size;if(size>8192)large++;}
  if(gl){
   const write=gl.bufferSubData;
   gl.bufferSubData=function(target,offset,data,start=0,length=data.length-start){
    record(length*data.BYTES_PER_ELEMENT);return write.apply(this,arguments);
   };
  }else{
   const write=gpu.queue.writeBuffer;
   gpu.queue.writeBuffer=function(buffer,offset,data,start=0,length=(data.length??data.byteLength)-start){
    record(length*(data.BYTES_PER_ELEMENT??1));return write.apply(this,arguments);
   };
  }
  const draw=n.graphics.render;
  n.graphics.render=function(...args){const t=performance.now();draw.apply(this,args);drawMs=performance.now()-t;culled=n.district.streaming.cullMs;};
  const rows=[];
  r.info.autoReset=false;
  async function measure(label,advance){
   const frames=[];
   for(let i=0;i<20;i++){
    await new Promise(requestAnimationFrame);
    writes=bytes=large=0;r.info.reset();
    const start=performance.now();
    review.raceAdvance(4,{gas:advance?.6:0});
    const cpu=performance.now()-start;
    if(i>=4){
     const s=n.district.streaming,a=n.district.sceneryStats;
     frames.push({cpu,drawMs,culled,writes,bytes,large,ruts:s.rutUploadBytes,terrain:s.terrainUploadBytes,grass:a.grassUploadBytes,particles:n.tireFX.activeCount,draws:r.info.render.drawCalls??r.info.render.calls,triangles:r.info.render.triangles});
    }
   }
   const mean=key=>Math.round(frames.reduce((a,f)=>a+f[key],0)/frames.length*100)/100;
   rows.push({label,...Object.fromEntries(Object.keys(frames[0]).map(key=>[key,mean(key)])),z:n.car.root.position.z,blur:n.graphics.info.speedBlur,lighting:n.northwoodDiagnostics().lighting,volume:scene.userData.volumePreview.stats.quality});
  }
  await measure('idle',false);review.setSpeed(82);await measure('moving',true);
  return rows;
 });
 console.log(api,JSON.stringify(rows));
 expect(rows[1].z-rows[0].z).toBeGreaterThan(5);
 expect(rows[1].blur).toBeGreaterThan(.01);
 expect(rows[1]).toMatchObject({lighting:'ultra',volume:'extreme'});
 expect(errors).toEqual([]);
});
