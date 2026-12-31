import {test,expect} from '@playwright/test';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://localhost:8087';
test.use({viewport:{width:720,height:405},deviceScaleFactor:1,launchOptions:{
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

test('Pinevale Standard HDR, separate TAA histories and moving scenery',async({page})=>{
 const errors=await serve(page);
 await page.addInitScript(()=>{
  let seed=1234567;
  Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const raf=window.requestAnimationFrame;
  window.requestAnimationFrame=fn=>{
   if(fn.name==='loop')window.nightshift?.review?.pause();
   return raf.call(window,fn);
  };
 });
 await page.goto(origin+'/index.html?review=1&map=vale&mode=free&renderer=webgl&lighting=standard&volumeQuality=low',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.profile&&document.getElementById('loading').hidden||document.getElementById('loadText').textContent.startsWith('Startup failed'));
 expect(errors).toEqual([]);
 const result=await page.evaluate(async()=>{
  const n=nightshift,r=n.renderer,gl=r.getContext(),review=n.review;
  review.pause();
  for(const [id,value] of [['treeDistance',135],['grassDistance',80],['sharpness',.35]]){
   const el=document.getElementById(id);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  n.graphics.setBloom('off');n.graphics.setAA('taa2','taa2');
  review.reset();review.advance(24);
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
  const samples=[],pixels=new Uint8Array(w*h*4);
  const colours=new Set();
  const raf=()=>new Promise(requestAnimationFrame);
  for(let i=0;i<8;i++){await raf();review.render();}
  review.setSpeed(82);
  n.renderProbe.start();
  for(let i=0;i<36;i++){
   await raf();
   const t=performance.now();
   review.raceAdvance(4,{gas:.5});
   const cpu=performance.now()-t;
   const s=n.district.streaming;
   if(i>=6)samples.push([cpu,s.cullMs,s.sceneryMs,s.treesMs,s.rutUploadBytes,n.district.sceneryStats.grassUploadBytes]);
   if([0,5,16,35].includes(i)){
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    for(let j=0;j<pixels.length;j+=256)colours.add(pixels[j]);
   }
  }
  const probe=n.renderProbe.stop();
  const keys=['cpuMs','cullMs','sceneryMs','treesMs','rutBytes','grassBytes'];
  const mean=Object.fromEntries(keys.map((key,i)=>[key,samples.reduce((sum,row)=>sum+row[i],0)/samples.length]));
  return {colours:colours.size,depthClear:r.autoClearDepth,info:n.graphics.info,trees:n.district.treeStats.triangles,grass:n.district.sceneryStats.grassTriangles,
   scene:probe.passes['scene/AA'],fps:probe.fps,mean};
 });
 console.log(JSON.stringify(result));
 expect(result.info).toMatchObject({aa:'taa2',hdr:true,bloom:false});
 expect(result.colours).toBeGreaterThan(32);
 expect(result.depthClear).toBe(true);
 expect(result.info.history.cars).toBeGreaterThan(1);
 expect(result.info.history.world).toBeGreaterThan(1);
 expect(result.mean.rutBytes).toBeGreaterThan(0);
 expect(result.trees).toBeGreaterThan(0);
 expect(result.grass).toBeGreaterThan(0);
 expect(errors).toEqual([]);
});

async function fixture(page){
 await serve(page);
 await page.route(origin+'/fixture',route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
 <script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>`}));
 await page.goto(origin+'/fixture');
}

test('WebGL car TAA preserves world occlusion and independent histories across mode changes',async({page})=>{
 await fixture(page);
 const samples=await page.evaluate(async()=>{
  const T=await import('three'),{SceneAA}=await import('/scene-aa.js');
  const renderer=new T.WebGLRenderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,100);
  camera.position.z=5;
  scene.background=new T.Color(0x0000ff);
  const box=(width,color)=>new T.Mesh(new T.BoxGeometry(width,2,.1),new T.MeshBasicMaterial({color}));
  const car=box(3,0xff0000),post=box(.6,0x00ff00);
  post.position.z=1;
  scene.add(car,post);
  const aa=new SceneAA(renderer,scene,camera,false,{enabled:false});
  aa.classify([car]);aa.setSize(64,64);
  const output=new T.WebGLRenderTarget(64,64),pixel=new Uint8Array(4);
  function rgb(x){
   renderer.readRenderTargetPixels(output,x,32,1,1,pixel);
   return [...pixel.slice(0,3)];
  }
  const frames=[];
  for(const world of ['taa2','off','taa4']){
   aa.setModes('taa2',world);
   for(let i=0;i<4;i++){
    car.position.x=i*.1;
    aa.render(renderer,null,output,0);
    frames.push({shared:aa.environment.target===aa.vehicle.target,expected:world!=='off',
     distinct:aa.environment.temporal?.front!==aa.vehicle.temporal.front,
     post:rgb(32),car:rgb(42),sky:rgb(3),depth:renderer.autoClearDepth});
   }
  }
  aa.dispose();output.dispose();renderer.dispose();
  return frames;
 });
 for(const s of samples){
  expect(s.shared).toBe(s.expected);
  expect(s.distinct&&s.depth).toBe(true);
  expect(s.post).toEqual([0,255,0]);
  expect(s.car).toEqual([255,0,0]);
  expect(s.sky).toEqual([0,0,255]);
 }
});

test('Rut evictions, tile seams, reset and sparse GPU ranges',async({page})=>{
 await fixture(page);
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{createValeRutField,VALE_RUT_TILE}=await import('/vale-road-relief.js');
  const {markDirty,uploadRanges}=await import('/upload-ranges.js');
  const field=createValeRutField(()=>{},64);
  const visit=(tx,tz)=>{
   const ids=[];
   field.visit(tx,tz,(x,z)=>{
    if(!field.get(x,z)||Math.abs(x/VALE_RUT_TILE-tx-.5)>.5||Math.abs(z/VALE_RUT_TILE-tz-.5)>.5)throw Error('Stale rut');
    ids.push(x+','+z);
   });
   return ids;
  };
  field.stamp(0,0,0,0,.05);
  const seam=[-1,0].every(x=>[-1,0].every(z=>visit(x,z).includes('0,0')));
  field.batch(()=>{for(let i=0;i<400;i++)field.stamp(0,i,0,i+1,.05);});
  const all=new Set();
  for(let z=-1;z<=6;z++)for(const x of [-1,0])for(const id of visit(x,z))all.add(id);
  field.clear();
  const cleared=visit(0,5).length;
  field.stamp(0,0,0,0,.05);
  const dirty=new Map(),buffer=new T.InterleavedBuffer(new Float32Array(2048*11),11);
  for(const id of [31,32,1024,2047])markDirty(dirty,id);
  const bytes=uploadRanges(dirty,[buffer],16);
  const large=new T.InterleavedBuffer(new Float32Array(20000*11),11);
  for(let i=0;i<20;i++)markDirty(dirty,i*1000);
  const resetBytes=uploadRanges(dirty,[large],16,64);
  return {seam,active:all.size,cleared,restarted:field.get(0,0),bytes,resetBytes,ranges:buffer.updateRanges};
 });
 expect(result).toMatchObject({seam:true,active:64,cleared:0,bytes:176,resetBytes:880,
  ranges:[{start:31*11,count:22},{start:1024*11,count:11},{start:2047*11,count:11}]});
 expect(result.restarted).toBeGreaterThan(0);
});
