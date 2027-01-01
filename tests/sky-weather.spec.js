import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://sky.test';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.json':'application/json','.ogg':'audio/ogg'};
test.use({viewport:{width:720,height:405},deviceScaleFactor:1,launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']}});
test.setTimeout(180000);
async function setup(page){
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'||/Sky textures unavailable|Weather sky reflection capture failed|THREE.TSL:|GPUValidationError|INVALID_OPERATION/.test(m.text()))errors.push(m.text()+' '+m.location().url);});
 await page.route(origin+'/**',async route=>{
  const pathname=decodeURIComponent(new URL(route.request().url()).pathname);
  if(pathname==='/assets/cars/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Cars</title>'});
  if(pathname==='/sky.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>'});
  const file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root+path.sep))return route.fulfill({status:403});
  try{await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });return errors;
}
for(const api of ['webgl','webgpu'])test(`${api} sky draws uploaded cloud volumes, switches HDR resolution and follows wind`,async({page})=>{
 const errors=await setup(page);await page.goto(origin+'/sky.html');
 const result=await page.evaluate(async(api)=>{
  const T=await import('three'),{createGameRenderer}=await import('/renderer-backend.js'),{createAirflow}=await import('/airflow.js'),{createWeatherSky}=await import('/weather-sky.js');
  let renderer=await createGameRenderer(api);if(api==='webgpu'&&!renderer.isWebGPURenderer){renderer.dispose();const {WebGPURenderer}=await import('three/webgpu');renderer=new WebGPURenderer({forceWebGL:true});await renderer.init();}
  renderer.setSize(720,405);renderer.toneMapping=T.ACESFilmicToneMapping;document.body.append(renderer.domElement);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(68,720/405,.1,850),air=createAirflow({enabled:true,speed:15,direction:90,gust:0});camera.position.set(0,2,0);camera.lookAt(1,2.55,0);
  const keyLight=new T.DirectionalLight(0xffffff,1);keyLight.position.set(10,10,0);scene.add(keyLight);
  const geometry=new T.PlaneGeometry(120,120).rotateX(-Math.PI/2);
  let groundMaterial=new T.MeshLambertMaterial({color:0x8f8472});
  if(renderer.isWebGPURenderer){
   const {terrainNodeMaterial}=await import('/terrain-node-material.js'),map=new T.DataTexture(new Uint8Array([145,124,83,255]),1,1);map.needsUpdate=true;
   geometry.setAttribute('surfaceBlend',new T.Float32BufferAttribute(Array.from({length:geometry.attributes.position.count},()=>[1,0,0]).flat(),3));
   groundMaterial=terrainNodeMaterial({ShortForestGrass:map,WildForestGrass:map,WildGround:map,DryGround:map,Gravel:map},{cover:.8});
  }
  const ground=new T.Mesh(geometry,groundMaterial);scene.add(ground);
  let environment,profile;
  const sky=createWeatherSky(renderer,scene,air,{keyLight,onEnvironment:(e,source)=>{environment=e;groundMaterial.userData.setSkyReflection?.(source);},onAtmosphere:p=>{profile=p;}});
  const draw=n=>{for(let i=0;i<n;i++){sky.update(camera.position,.1);renderer.setRenderTarget(null);renderer.render(scene,camera);}};
  await sky.set({quality:'medium',resolution:'2k',time:'day',weather:'partly',intensity:1});draw(8);
  const first=sky.stats;const firstEnvironment=!!environment;const firstSun=profile.sunIntensity;
  window.skyFixture={sky,renderer,camera,draw,air};
  return {first,firstEnvironment,firstSun,native:!!renderer.backend?.isWebGPUBackend};
 },api);
 if(api==='webgpu')console.log('Node shader renderer:',result.native?'native WebGPU':'WebGL backend fallback');
 expect(result.first.active).toBe(true);expect(result.first.cloudUpdates).toBeGreaterThan(0);expect(result.firstEnvironment).toBe(true);expect(result.first.wind[0]).toBeGreaterThan(10);expect(Math.abs(result.first.wind[1])).toBeLessThan(.01);
 await page.screenshot({path:`/tmp/nightshift-sky-${api}.png`});
 const changed=await page.evaluate(async()=>{const {sky,draw,air}=window.skyFixture;air.configure({enabled:false});const before=sky.stats.wind;await sky.set({quality:'low',resolution:'4k',time:'night',weather:'overcast',intensity:1});draw(15);return {before,after:sky.stats};});
 expect(changed.after).toMatchObject({quality:'low',resolution:'4k',time:'night',weather:'overcast',cloudSize:0,loading:false});expect(changed.after.wind).toEqual(changed.before);expect(errors).toEqual([]);
});

test('Workshop switches sky, time, precipitation and wind in the driving scene',async({page})=>{
 const errors=await setup(page);
 await page.addInitScript(()=>{
  localStorage.setItem('nightshift-graphics-v1-pc',JSON.stringify({name:'custom',values:{skyQuality:'medium',skyResolution:'2k',aaWorld:'fxaa',aaCars:'fxaa'}}));
  localStorage.setItem('nightshift-sky-weather-v1-rural',JSON.stringify({time:'day',weather:'partly',intensity:.8}));
 });
 await page.goto(origin+'/index.html?map=rural&review=1&mode=free&physics=single&renderer=webgl',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:150000});
 await page.evaluate(()=>nightshift.review.pause());
 await page.locator('#settings').click();
 for(const field of ['skyTime','weather','skyQuality','skyResolution'])await expect(page.locator('#'+field)).toBeVisible();
 await page.locator('#weather').selectOption('storm');await page.locator('#skyTime').selectOption('sunset');
 await page.locator('#skyResolution').selectOption('4k');await page.locator('#skyQuality').selectOption('low');
 await page.waitForFunction(()=>{const s=nightshift.weatherSky.stats;return s.time==='sunset'&&s.weather==='storm'&&s.quality==='low'&&s.resolution==='4k'&&!s.loading;});
 await page.evaluate(()=>{for(let i=0;i<16;i++)nightshift.weatherSky.update(nightshift.camera.position,.1);});
 const snapshot=await page.evaluate(()=>({sky:nightshift.weatherSky.stats,cover:nightshift.track.weather.cover,light:nightshift.district.keyLight.intensity,settings:JSON.parse(localStorage.getItem('nightshift-sky-weather-v1-rural'))}));
 expect(snapshot.cover).toBeGreaterThan(0);expect(snapshot.light).toBeLessThan(.5);expect(snapshot.settings.time).toBe('sunset');
 await page.locator('#tab-physics').click();await page.locator('#windDirection').fill('270');await page.locator('#windSpeed').fill('20');await page.locator('#windGust').fill('0');
 const movement=await page.evaluate(()=>{const {weatherSky,camera}=nightshift,before=weatherSky.stats.wind;weatherSky.update(camera.position,1);return [before,weatherSky.stats.wind];});
 expect(movement[1][0]).toBeLessThan(movement[0][0]-19);
 await page.keyboard.press('Escape');await page.evaluate(()=>nightshift.review.render());
 await page.screenshot({path:'/tmp/nightshift-weather-storm.png'});expect(errors).toEqual([]);
});

test('Pinevale keeps day weather on baked lighting and reloads live lighting for a new sun angle',async({page})=>{
 const errors=await setup(page),requests=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));
 await page.addInitScript(()=>{
  localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');
  localStorage.setItem('nightshift-graphics-v1-pc-forest-v3',JSON.stringify({name:'custom',values:{skyQuality:'low',skyResolution:'2k',aaWorld:'fxaa',aaCars:'fxaa'}}));
 });
 await page.goto(origin+'/index.html?map=vale&review=1&lighting=standard&volumeQuality=off&physics=single&renderer=webgl',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:150000});
 await page.evaluate(()=>nightshift.review.pause());await page.locator('#settings').click();
 await page.locator('#weather').selectOption('overcast');await page.waitForFunction(()=>nightshift.weatherSky.stats.weather==='overcast');
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().lighting)).toBe('standard');
 expect(requests.some(url=>url.includes('/assets/sky/')&&url.endsWith('-2k.rgbe.gz'))).toBe(true);
 expect(requests.some(url=>url.includes('/assets/sky/')&&(url.endsWith('-4k.rgbe.gz')||url.endsWith('shape.bin')))).toBe(false);
 await page.locator('#skyTime').selectOption('night');await page.waitForURL(/lighting=dynamic/);
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:150000});
 await page.evaluate(()=>nightshift.review.pause());
 expect(await page.evaluate(()=>({lighting:nightshift.northwoodDiagnostics().lighting,time:nightshift.weatherSky.stats.time,weather:nightshift.weatherSky.stats.weather}))).toEqual({lighting:'dynamic',time:'night',weather:'overcast'});
 expect(errors).toEqual([]);
});
