import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const port=process.env.VFX_PORT||'8079',base='http://127.0.0.1:'+port,server=spawn('python3',['-m','http.server',port],{stdio:'ignore'});let browser;
try{
 for(let i=0;i<50;i++){try{await fetch(base);break;}catch{await new Promise(r=>setTimeout(r,150));}}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--disable-gpu-sandbox']});
 for(const mode of (process.env.VFX_BACKEND?[process.env.VFX_BACKEND]:['gl','gpu'])){
  const gpu=mode!=='gl';
  const page=await browser.newPage({viewport:{width:640,height:360}}),errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(mode,e.message);});
  page.on('console',m=>{if(m.type()==='error'||/validation|invalid shader|shader error/i.test(m.text())){errors.push(m.text());console.error(m.text());}});
  await page.goto(base+'/tests/vfx-browser.html?backend='+mode);await page.waitForFunction(()=>!!window.vfx,null,{timeout:60000});
  for(const kind of ['dust','mud','snow','water']){
   const data=await page.evaluate(kind=>{const x=window.vfx.spawn(kind);window.vfx.render();return x;},kind);
   console.log(mode,kind,data);
   assert.ok(data.count>0);
   assert.ok(data.frames.length>1&&data.frames.every(i=>kind==='mud'||kind==='water'?i>=16&&i<32:i>=0&&i<16||i>=48&&i<64));
   if(process.env.VFX_CAPTURE)await page.screenshot({path:process.env.VFX_CAPTURE+'/'+mode+'-'+kind+'.png'});
  }
  await page.evaluate(()=>window.vfx.split());
  const lit=await page.evaluate(()=>window.vfx.readColor());await page.evaluate(()=>window.vfx.setLight(false));const unlit=await page.evaluate(()=>window.vfx.readColor());
  assert.ok(lit.some((v,i)=>v>unlit[i]+.001),'headlights brighten visible particles');
  for(const [on,refract] of [[true,false],[true,true],[false,false]]){
   await page.evaluate(([on,refract])=>window.vfx.showWeather(on,refract),[on,refract]);
   if(process.env.VFX_CAPTURE)await page.screenshot({path:process.env.VFX_CAPTURE+'/'+mode+'-lens-'+on+'-'+refract+'.png'});
  }
  await page.evaluate(()=>{window.vfx.reset();window.vfx.showWeather(false,false);window.vfx.graphics.setAA('off','off');window.vfx.render();});
  if(!gpu){
   const plain=await page.evaluate(()=>window.vfx.readLens());
   await page.evaluate(()=>window.vfx.showWeather(true,true));
   const wet=await page.evaluate(()=>window.vfx.readLens());
   let changed=0;for(let i=0;i<plain.pixels.length;i+=4)if(Math.abs(plain.pixels[i]-wet.pixels[i])+Math.abs(plain.pixels[i+1]-wet.pixels[i+1])+Math.abs(plain.pixels[i+2]-wet.pixels[i+2])>12)changed++;
   console.log(mode,'optically changed pixels',changed);
   assert.ok(changed>25&&changed<plain.w*plain.h*.15,'refraction changes only a small portion of the scene');
  }
  await page.evaluate(()=>window.vfx.showWeather(false,false));
  for(const [kind,density,expected] of [['rain',1,3600],['rain',2,7200],['snow',1,2700]]){
   const data=await page.evaluate(([kind,density])=>window.vfx.showPrecipitation(kind,density,true),[kind,density]);
   console.log(mode,kind,'3D precipitation',data);
   assert.equal(data.count,expected);assert.ok(data.visible>20&&data.visible<data.count);
   assert.equal(data.draw,data.visible*6);assert.ok(data.velocity.z< -3);
   const wet=await page.screenshot();
   if(process.env.VFX_CAPTURE)await page.screenshot({path:process.env.VFX_CAPTURE+'/'+mode+'-world-'+kind+'-'+density+'.png'});
   await page.evaluate(()=>window.vfx.hidePrecipitation());
   const dry=await page.screenshot();assert.notDeepEqual(wet,dry,'world precipitation must change actual rendered pixels');
  }
  await page.evaluate(()=>window.vfx.split());
  const splitRain=await page.evaluate(()=>window.vfx.showPrecipitation('rain',1,true));
  assert.ok(splitRain.meshVisible);await page.evaluate(()=>window.vfx.hidePrecipitation());
  const retirement=await page.evaluate(()=>window.vfx.retireTest());
  console.log(mode,'retirement',retirement);
  if(gpu){assert.equal(retirement.detached,retirement.withOld,'baseline: scene removal alone retains cache');assert.ok(retirement.released<retirement.detached);assert.ok(retirement.counts.every(n=>n===retirement.released),'retired meshes must not accumulate render objects');}
  await page.evaluate(()=>{window.vfx.reset();window.vfx.render();});
  assert.equal(await page.evaluate(()=>window.vfx.mesh.visible),false);
  await page.waitForTimeout(300);
  if(!gpu)assert.equal(await page.evaluate(()=>window.vfx.renderer.getContext().getError()),0);
  assert.deepEqual(errors.filter(e=>!/favicon|Failed to load resource.*404/.test(e)),[]);
  await page.close();
 }
 console.log('VFX browser tests passed');
}finally{await browser?.close();server.kill();}
