import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.'),origin='http://localhost';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
test.use({viewport:{width:480,height:270},deviceScaleFactor:1,launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']}});
test.setTimeout(240000);

test('Static Ultra race: filtered lighting, half-resolution fog, PBR, speed and worker physics',async({page})=>{
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
 page.on('console',m=>{const s=m.text();if(m.type()==='error'&&/shader|GL_INVALID|THREE|program|Startup failed|Physics Worker failed|Volumetric preparation failed/i.test(s)){errors.push(s);console.log('CONSOLE',s.slice(0,800));}if(/Local car reflection probe unavailable|Ultra light sector|Display tile worker|Planning worker/i.test(s))console.log(s);});
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
  localStorage.setItem('nightshift-graphics-v1-pc-forest-v3',JSON.stringify({name:'ultra'}));
  localStorage.setItem('nightshift-northwood-quality-v3-pc',JSON.stringify({name:'high'}));
  localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');
  localStorage.setItem('nightshift-dynamic-shadow-resolution','512');
 });
 await page.context().route(origin+'/**',async route=>{
  const file=path.resolve(root,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
  if(!file.startsWith(root+path.sep))return route.fulfill({status:403});
  try{await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });
 await page.goto(origin+'/index.html?map=vale&mode=race&physics=worker&renderer=webgl&lighting=ultra&volumeQuality=extreme&volumeRendering=hybrid&trees=ponderosa&grass=natural',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.profile&&document.getElementById('loading').hidden||document.getElementById('loadText')?.textContent.startsWith('Startup failed'),null,{timeout:180000});
 expect(await page.locator('#loading').evaluate(el=>el.hidden),await page.locator('#loadText').textContent()).toBe(true);
 await page.waitForFunction(()=>nightshift.northwoodDiagnostics().volume?.active);
 const initial=await page.evaluate(()=>{
  const n=nightshift,d=n.northwoodDiagnostics(),v=n.car.root.parent.userData.volumePreview,paint=[];
  n.car.parts.body.traverse(o=>{if(o.isMesh)for(const m of [o.material].flat())if(m.isMeshPhysicalMaterial&&m.clearcoat>0&&!m.transparent)paint.push({coat:m.clearcoat,roughness:m.roughness,normal:!!m.clearcoatNormalMap,env:m.envMap?.name});});
  let smooth=0;const sample=new Float32Array(3);
  for(let i=0;i<80;i++)for(let j=0;j<60;j++){const z=5+i*.19,x=n.track.center(z)-4+j*.14;n.track.bake.sampleVolume(x,z,sample,0);if(sample[0]>.10&&sample[0]<.9)smooth++;}
  return {d,paint,smooth,stream:n.district.streaming,physics:n.profile.status(),volumeVersion:v.map.version,renderSize:[n.graphics.info.renderWidth,n.graphics.info.renderHeight]};
 });
 console.log('Static Ultra startup',JSON.stringify(initial));
 expect(initial.d.lighting).toBe('ultra');expect(initial.d.bake.sun).toEqual([4096,2048,82]);expect(initial.d.bake.streaming.maxUploadBytes).toBeLessThan(1024*1024);
 expect(initial.d.volume).toMatchObject({quality:'extreme',rendering:'hybrid',renderScale:.5,active:true,worker:true});
 expect(initial.d.volume.buffer).toEqual(initial.renderSize.map(x=>Math.ceil(x/2)));expect(initial.smooth).toBeGreaterThan(10);
 expect(initial.d.carReflections.captures).toBeGreaterThanOrEqual(1);expect(initial.paint.some(p=>p.normal&&p.env==='Pinevale local HDR reflection')).toBe(true);
 expect(initial.stream).toMatchObject({remote:true,collisionWorker:true});expect(initial.physics.mode).toBe('worker');
 const adaptation=await page.evaluate(async()=>{
  const {updateVolume}=await import('./volumetric-preview.js?v=volume-half1'),n=nightshift,v=n.car.root.parent.userData.volumePreview,c=n.camera.clone();
  const old=v.exposure,u={volStrength:{value:0},volExposure:{value:1},volWorld:{value:c.matrixWorld.clone()},volInv:{value:c.projectionMatrixInverse.clone()}};
  c.lookAt(c.position.clone().add({x:67,y:-10,z:-34}));c.updateMatrixWorld();for(let i=0;i<15;i++)updateVolume(v,c,u,.1);const toward=v.exposure;
  c.lookAt(c.position.clone().add({x:-67,y:-10,z:34}));c.updateMatrixWorld();for(let i=0;i<30;i++)updateVolume(v,c,u,.1);const away=v.exposure;v.exposure=old;return {toward,away};
 });
 expect(adaptation.toward).toBeLessThan(.62);expect(adaptation.away).toBeGreaterThan(.95);
 await page.evaluate(()=>{document.getElementById('raceStart').click();document.activeElement?.blur();});
 await page.waitForFunction(()=>nightshift.resources().workerPhysics?.planning?.joined>0,null,{timeout:30000});
 // Isolate the player-camera speed response from collisions with the grid.
 // The same Static Ultra/Extreme configuration remains active throughout.
 await page.evaluate(()=>{const mode=document.getElementById('raceMode');mode.value='free';mode.dispatchEvent(new Event('change'));const el=document.getElementById('camera');el.value='4';el.dispatchEvent(new Event('change'));document.activeElement?.blur();});
 await page.waitForFunction(()=>nightshift.profile.status().terrainBlocked===false);
 await page.keyboard.press('r');
 await page.waitForFunction(()=>!nightshift.profile.status().terrainBlocked,null,{timeout:20000});
 // Sample inside the page on the same frame as the speed check. On a
 // software renderer the worker can advance well beyond the bend before
 // the next Playwright command reaches the page.
 await page.evaluate(()=>{
  window.driveSamples=[];
  function sample(){
   const n=nightshift,blur=n.graphics.info.speedBlur,speed=Number(document.getElementById('speed').textContent);
   driveSamples.push([speed,blur,n.car.root.position.z]);
   if(speed>32&&blur>.018){
    window.movingFrame={speed,blur,fov:n.camera.fov,distance:n.camera.position.distanceTo(n.car.root.position),physics:n.resources().workerPhysics,volumeVersion:n.car.root.parent.userData.volumePreview.map.version,grass:n.district.sceneryStats.grassInstances};
   }else requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
 });
 await page.keyboard.down('w');
 try{await page.waitForFunction(()=>!!window.movingFrame,null,{timeout:45000});}
 catch(error){console.log('Drive status',await page.evaluate(()=>({samples:driveSamples.slice(0,30),input:nightshift.readInput(),physics:nightshift.profile.status()})));throw error;}
 const moving=await page.evaluate(()=>window.movingFrame);
 await page.screenshot({path:'/tmp/nightshift-static-ultra.png'});
 await page.keyboard.up('w');
 console.log('Static Ultra driving',JSON.stringify(moving));
 expect(moving.fov).toBeLessThan(62);expect(moving.distance).toBeLessThan(8.5);expect(moving.blur).toBeGreaterThan(.018);
 expect(moving.physics.planning.workers).toBeGreaterThan(0);expect(moving.physics.planning.joined).toBeGreaterThan(0);
 expect(moving.volumeVersion).toBe(initial.volumeVersion);expect(moving.grass).toBeGreaterThan(1000);expect(errors).toEqual([]);
});
