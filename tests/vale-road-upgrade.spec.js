import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://road.test';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.json':'application/json','.ogg':'audio/ogg','.wav':'audio/wav'};
test.use({viewport:{width:960,height:540},deviceScaleFactor:1,launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']}});
test.setTimeout(240000);
async function setup(page){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if((m.type()==='error'&&/shader|THREE|INVALID|program|GPUValidation/i.test(m.text()))||/THREE\.TSL:|INVALID_OPERATION|GPUValidationError/i.test(m.text()))errors.push(m.text());});
 await page.route(origin+'/**',async route=>{
  const pathname=decodeURIComponent(new URL(route.request().url()).pathname);
  if(pathname==='/fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>'});
  if(pathname==='/assets/cars/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Cars</title>'});
  const file=path.resolve(root,'.'+pathname);if(!file.startsWith(root+path.sep))return route.fulfill({status:403});
  try{await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });return errors;
}

for(const api of ['webgl','webgpu'])test(`${api} vehicle environment truly blends previous and new HDR probes`,async({page})=>{
 const errors=await setup(page);await page.goto(origin+'/fixture.html');
 const result=await page.evaluate(async api=>{
  const T=await import('three'),N=await import('three/webgpu'),{createGameRenderer}=await import('/renderer-backend.js'),{createVehicleEnvironment}=await import('/vehicle-environment.js');
  let renderer=await createGameRenderer(api);if(api==='webgpu'&&!renderer.isWebGPURenderer){renderer.dispose();renderer=new N.WebGPURenderer({forceWebGL:true});await renderer.init();}
  renderer.setSize(96,96);renderer.toneMapping=T.NoToneMapping;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,1,.1,100);camera.position.z=4;
  function cube(rgb){
   const faces=Array.from({length:6},()=>({width:16,height:16,mipmaps:[16,8].map(size=>{const pixels=new Uint16Array(size*size*4);for(let i=0;i<pixels.length;i+=4)pixels.set([...rgb.map(T.DataUtils.toHalfFloat),0x3c00],i);return {width:size,height:size,data:pixels};})}));
   const t=new T.CompressedCubeTexture(faces,T.RGBAFormat,T.HalfFloatType);t.colorSpace=T.LinearSRGBColorSpace;t.isPMREMTexture=true;t.minFilter=T.LinearMipmapLinearFilter;t.needsUpdate=true;return t;
  }
  const a=cube([.7,.02,.02]),b=cube([.02,.02,.7]),material=new (renderer.isWebGPURenderer?N.MeshStandardNodeMaterial:T.MeshStandardMaterial)({color:0xffffff,metalness:1,roughness:.12,envMap:a});
  scene.add(new T.Mesh(new T.SphereGeometry(1,24,16),material));
  const bridge=createVehicleEnvironment(renderer,a);bridge.bind(material);
  const Target=renderer.isWebGPURenderer?T.RenderTarget:T.WebGLRenderTarget,target=new Target(96,96,{type:T.UnsignedByteType});
  async function pixel(){renderer.setRenderTarget(target);renderer.render(scene,camera);const out=renderer.isWebGPURenderer?await renderer.readRenderTargetPixelsAsync(target,48,48,1,1):new Uint8Array(4);if(!renderer.isWebGPURenderer)renderer.readRenderTargetPixels(target,48,48,1,1,out);renderer.setRenderTarget(null);return Array.from(out);}
  const first=await pixel();bridge.set(b);const atStart=await pixel();bridge.update(.675);const middle=await pixel();bridge.update(.675);const last=await pixel();return {first,atStart,middle,last,stats:bridge.stats,native:!!renderer.backend?.isWebGPUBackend};
 },api);
 console.log(api,result);expect(result.first[0]).toBeGreaterThan(result.first[2]+20);expect(result.atStart[0]).toBeGreaterThan(result.atStart[2]+20);expect(result.middle[0]).toBeGreaterThan(20);expect(result.middle[2]).toBeGreaterThan(20);expect(result.last[2]).toBeGreaterThan(result.last[0]+20);expect(result.stats.progress).toBe(1);expect(errors).toEqual([]);
});

test('Pinevale surface materials, photographic puddles and snow agree with physics',async({page})=>{
 const errors=await setup(page);await page.addInitScript(()=>{
  localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');
  localStorage.setItem('nightshift-graphics-v1-pc-forest-v3',JSON.stringify({name:'custom',values:{skyQuality:'low',skyResolution:'2k',aaWorld:'fxaa',aaCars:'fxaa'}}));
  localStorage.setItem('nightshift-sky-weather-v1-vale',JSON.stringify({time:'day',weather:'off',intensity:1}));
 });
 await page.goto(origin+'/index.html?map=vale&review=1&lighting=standard&volumeQuality=off&mode=free&physics=single&renderer=webgl',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});await page.evaluate(()=>nightshift.review.pause());
 const physical=await page.evaluate(async()=>{
  const n=nightshift,{sampleValeRoadMask,valePuddle,valeSurfaceAt}=await import('/vale-surface-layout.js'),track=n.track;
  const dry=[80,1000,1060,2350,3300,4500,6000,6650,7450].map(z=>({z,...track.surface(track.center(z),z)}));
  let deepest={puddle:0},min=Infinity,max=-Infinity;
  for(let z=447;z<488;z+=.25)for(let offset=-3;offset<=3;offset+=.15){const mask=sampleValeRoadMask(track.roadMasks,offset,z);if(mask.puddle>deepest.puddle)deepest={...mask,offset,z};if(mask.tracks>.6){min=Math.min(min,offset);max=Math.max(max,offset);}}
  track.weather.cover=1;const p=track.profile(deepest.z),x=p.center+deepest.offset/p.invMain;
  const puddle=track.surface(x,deepest.z,30),expected=valePuddle(deepest.puddle,1);
  track.weather.cover=-1;const snow=track.surface(x,deepest.z,8);track.weather.cover=0;
  return {dry,deepest,expected,puddle,snow,trackSpan:max-min,transition:valeSurfaceAt(2130,0),maskBytes:track.roadMasks.length};
 });
 expect(physical.dry.map(r=>r.name)).toEqual(['GRAVEL','COUNTRY ROAD','MUD','ASPHALT','COUNTRY ROAD','ASPHALT','COUNTRY ROAD','ASPHALT','GRAVEL']);expect(physical.dry[3].grip).toBeGreaterThan(physical.dry[0].grip);expect(physical.deepest.puddle).toBeGreaterThan(.8);expect(physical.puddle.particle).toBe('water');expect(physical.puddle.name).toBe('PUDDLE');expect(physical.snow.particle).toBe('snow');expect(physical.trackSpan).toBeGreaterThan(3);expect(physical.transition.mix).toBeGreaterThan(.1);expect(physical.transition.mix).toBeLessThan(.9);
 async function capture(z,cover,label,inspect=false){
  await page.evaluate(async({z,cover,inspect})=>{
   const n=nightshift;
   const mode=cover>0?'rain':cover<0?'snow':'off',weather=document.getElementById('weather'),intensity=document.getElementById('weatherIntensity');
   weather.value=mode;intensity.value=String(Math.abs(cover));weather.dispatchEvent(new Event('input'));n.track.weather.cover=n.track.weather.target=cover;n.review.reset(z);n.review.advance(4);
   await n.weatherSky.set({quality:'low',resolution:'2k',time:'day',weather:mode,intensity:Math.abs(cover)});
   const p=n.track.profile(z),at=n.track.profile(z+(inspect?9:22));
   n.camera.position.set(p.center+1.4,n.track.height(p.center,z)+(inspect?3:6),z-(inspect?3:6));n.camera.lookAt(at.center,n.track.height(at.center,z+(inspect?9:22)),z+(inspect?9:22));n.camera.updateMatrixWorld(true);
   for(let i=0;i<16;i++){n.weatherSky.update(n.camera.position,.1);n.lighting.update(.1);}n.review.render();
  },{z,cover,inspect});await page.screenshot({path:`/tmp/pinevale-road-${label}.png`});
 }
 await capture(447,0,'gravel');await capture(1177,0,'dirt');await capture(1060,0,'mud');await capture(2524,0,'asphalt');await capture(447,1,'gravel-rain');await capture(4866,1,'asphalt-rain');await capture(447,-.65,'snow');await capture(455,0,'tracks-close',true);
 console.log('Road mapping:',physical.dry.map(s=>[s.z,s.name,s.grip]),'puddle:',physical.deepest,'snow:',physical.snow.name);expect(errors).toEqual([]);
});

test('TSL photographic road material renders rain and snow with real array textures',async({page})=>{
 const errors=await setup(page);await page.goto(origin+'/fixture.html');
 const result=await page.evaluate(async()=>{
  const T=await import('three'),N=await import('three/webgpu'),{createGameRenderer}=await import('/renderer-backend.js'),{loadValeRoadLayers,valeRoadMaskTexture}=await import('/vale-road-material.js'),{createForestTerrain}=await import('/forest-material.js'),{readVale}=await import('/vale-stage.js');
  let renderer=await createGameRenderer('webgpu');if(!renderer.isWebGPURenderer){renderer.dispose();renderer=new N.WebGPURenderer({forceWebGL:true});await renderer.init();}renderer.setSize(480,270);
  const tex=await loadValeRoadLayers(true);tex.valeRoadMasks=valeRoadMaskTexture(new Uint8Array(await readVale('road/road-masks.bin')));
  const basic=new T.DataTexture(new Uint8Array([130,112,85,255]),1,1),normal=new T.DataTexture(new Uint8Array([128,128,220,255]),1,1);basic.needsUpdate=normal.needsUpdate=true;
  for(const name of ['gravel','mud','ground','verge']){tex[name]=basic;tex[name+'_nr']=normal;}tex.terrain_height=normal;
  const weather={cover:0},material=createForestTerrain(tex,weather,true,true),geometry=new T.PlaneGeometry(12,52,24,52).rotateX(-Math.PI/2).translate(0,0,464),p=geometry.attributes.position,n=p.count;
  const set=(name,size,fn)=>geometry.setAttribute(name,new T.Float32BufferAttribute(Array.from({length:n},(_,i)=>fn(i)).flat(),size));
  set('surfaceBlend',3,i=>[Math.abs(p.getX(i))<3.2?1:0,0,.45]);set('forestShade',1,()=>[1]);set('valeTrackOffset',1,i=>[p.getX(i)]);set('valeRoadWidth',1,()=>[3.2]);set('valeDeformation',1,()=>[0]);set('valeRutInfo',4,()=>[0,1,1,0]);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(62,480/270,.1,100),mesh=new T.Mesh(geometry,material);scene.add(mesh,new T.HemisphereLight(0xe4efff,0x807464,1.6));camera.position.set(0,4,445);camera.lookAt(0,0,466);
  const target=new T.RenderTarget(480,270,{type:T.UnsignedByteType});
  async function draw(cover){weather.cover=cover;renderer.setRenderTarget(target);renderer.render(scene,camera);const pixels=await renderer.readRenderTargetPixelsAsync(target,240,135,1,1);renderer.setRenderTarget(null);return Array.from(pixels);}
  const dry=await draw(0),rain=await draw(1),snow=await draw(-1);return {dry,rain,snow,native:!!renderer.backend?.isWebGPUBackend};
 });console.log('Road TSL:',result); expect(result.dry[3]).toBe(255);expect(result.snow[0]+result.snow[1]+result.snow[2]).toBeGreaterThan(result.dry[0]+result.dry[1]+result.dry[2]);expect(errors).toEqual([]);
});
