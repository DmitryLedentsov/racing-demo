import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.');
const origin='http://localhost:8087';
test.use({hasTouch:true,deviceScaleFactor:2,viewport:{width:720,height:405},launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--ignore-gpu-blocklist']}});
async function serve(page){
 await page.route(origin+'/**',async route=>{
  const pathname=decodeURIComponent(new URL(route.request().url()).pathname),file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root+path.sep))return route.fulfill({status:403});
  if(pathname==='/fixture.html')return route.fulfill({contentType:'text/html',body:`<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script><body></body>`});
  try{await route.fulfill({body:await readFile(file),contentType:{'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp'}[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });
 await page.goto(origin+'/fixture.html');
}

test('WebGPU temporal resolve preserves a static nonuniform image across its history',async({page})=>{
 await serve(page);
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{WebGPURenderer,MeshBasicNodeMaterial,QuadMesh}=await import('three/webgpu'),{uv,vec4,float}=await import('three/tsl');
  const {NodeTemporalAA,nodeColorDepthTarget}=await import('/temporal-aa-node.js');
  const renderer=new WebGPURenderer({antialias:false,alpha:false});await renderer.init();
  if(!renderer.backend.isWebGPUBackend)return null;
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  const size=16,scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,20),input=nodeColorDepthTarget(size,size,T.UnsignedByteType),aa=new NodeTemporalAA(size,size,T.UnsignedByteType,8,false);
  const material=new MeshBasicNodeMaterial({toneMapped:false,blending:T.NoBlending});
  material.fragmentNode=vec4(uv().x.mul(.5).add(.1),uv().y.mul(.5).add(.1),float(.3),1);
  const quad=new QuadMesh(material),vp=new T.Matrix4();
  renderer.setRenderTarget(input);quad.render(renderer);
  const reference=await renderer.readRenderTargetPixelsAsync(input,0,0,size,size);
  const deltas=[];
  for(let i=0;i<10;i++){
   aa.accumulate(renderer,scene,camera,vp,input);
   const pixels=await renderer.readRenderTargetPixelsAsync(aa.front,0,0,size,size);
   deltas.push(Math.max(...pixels.map((x,j)=>Math.abs(x-reference[j]))));
  }
  return deltas;
 });
 test.skip(result===null,'Native WebGPU unavailable');
 expect(Math.max(...result)).toBeLessThanOrEqual(1);
});

test('WebGPU split TAA keeps clear car pixels transparent and scenery brightness stable',async({page})=>{
 await serve(page);
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{WebGPURenderer}=await import('three/webgpu');
  const {SceneAA}=await import('/scene-aa.js');
  const renderer=new WebGPURenderer({antialias:false,alpha:false});await renderer.init();if(!renderer.backend.isWebGPUBackend)return null;
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  renderer.setClearColor(new T.Color(.2,.25,.3),1);
  const scene=new T.Scene();scene.background=new T.Color(.12,.24,.36);
  const camera=new T.PerspectiveCamera(60,1,.1,100);camera.position.z=5;camera.updateMatrixWorld();
  const car=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:new T.Color(.4,.2,.1)}));scene.add(car);
  const aa=new SceneAA(renderer,scene,camera,false,{enabled:false});aa.classify([car]);aa.setModes('taa8','taa8');aa.setSize(32,32);
  const output=new T.RenderTarget(32,32,{depthTexture:new T.DepthTexture(32,32)}),samples=[];
  for(let i=0;i<16;i++){
   aa.render(renderer,null,output,0);
   const color=await renderer.readRenderTargetPixelsAsync(output,0,0,32,32),vehicle=await renderer.readRenderTargetPixelsAsync(aa.vehicle.temporal.front,0,0,32,32);
   samples.push({world:Array.from(color.slice(0,4)),car:Array.from(color.slice((16*32+16)*4,(16*32+16)*4+4)),clear:Array.from(vehicle.slice(0,4))});
  }
  return samples;
 });
 test.skip(result===null,'Native WebGPU unavailable');
 for(const sample of result){expect(sample.clear).toEqual([0,0,0,0]);expect(sample.world).toEqual(result[0].world);expect(sample.car).toEqual(result[0].car);}
});

test('WebGPU TAA with HDR and bloom does not lift a stationary frame',async({page})=>{
 await serve(page);
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{WebGPURenderer}=await import('three/webgpu');
  const {createNodeGraphics}=await import('/graphics-node.js');
  const renderer=new WebGPURenderer({antialias:false,alpha:false});await renderer.init();if(!renderer.backend.isWebGPUBackend)return null;
  const scene=new T.Scene();scene.userData.valeBake=true;scene.background=new T.Color(.12,.24,.36);
  const camera=new T.PerspectiveCamera(60,1,.1,100);camera.position.z=5;camera.updateMatrixWorld();
  const car=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:new T.Color(1.4,1.2,1.1)}));scene.add(car);
  const graphics=createNodeGraphics(renderer,scene,camera,()=>{});graphics.setVehicles([car]);graphics.setResolution(.5,'fixed');graphics.setAA('taa8','taa8');
  const {renderWidth,renderHeight}=graphics.info,w=renderer.domElement.width,h=renderer.domElement.height,target=new T.RenderTarget(w,h,{depthBuffer:false});
  if(w!==renderWidth||h!==renderHeight)throw Error('Scene canvas was enlarged for HUD');
  const render=renderer.render;renderer.render=function(scene,camera){if(this.getRenderTarget())return render.call(this,scene,camera);this.setRenderTarget(target);try{return render.call(this,scene,camera);}finally{this.setRenderTarget(null);}};
  const samples=[];
  for(let i=0;i<32;i++){
   graphics.render(0);const data=await renderer.readRenderTargetPixelsAsync(target,0,0,w,h);
   const center=(Math.floor(h/2)*w+Math.floor(w/2))*4;
   samples.push([...data.slice(0,4),...data.slice(center,center+4)]);
  }
  return samples;
 });
 test.skip(result===null,'Native WebGPU unavailable');
 for(const sample of result)expect(sample).toEqual(result[0]);
});


test('WebGPU TAA reprojects to the previous jittered sample location',async({page})=>{
 await serve(page);
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{WebGPURenderer,MeshBasicNodeMaterial,QuadMesh}=await import('three/webgpu'),{uv,vec4,uniform}=await import('three/tsl');
  const {NodeTemporalAA,nodeColorDepthTarget}=await import('/temporal-aa-node.js');
  const renderer=new WebGPURenderer({antialias:false,alpha:false});await renderer.init();if(!renderer.backend.isWebGPUBackend)return null;
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  const size=16,camera=new T.PerspectiveCamera(60,1,.1,20),aa=new NodeTemporalAA(size,size,T.UnsignedByteType,8,false),input=nodeColorDepthTarget(size,size,T.UnsignedByteType);
  const jitter=uniform(aa.jitter),material=new MeshBasicNodeMaterial({toneMapped:false,blending:T.NoBlending});
  material.fragmentNode=vec4(uv().x.sub(jitter.x),uv().y.add(jitter.y),.3,1);const quad=new QuadMesh(material),vp=new T.Matrix4(),scene=new T.Scene();
  const errors=[];
  for(let i=0;i<10;i++){
   aa.begin(camera,vp);renderer.setRenderTarget(input);quad.render(renderer);
   const reference=await renderer.readRenderTargetPixelsAsync(input,0,0,size,size);
   aa.accumulate(renderer,scene,camera,vp,input);const pixels=await renderer.readRenderTargetPixelsAsync(aa.front,0,0,size,size);
   const center=(8*size+8)*4;errors.push(Math.max(Math.abs(pixels[center]-reference[center]),Math.abs(pixels[center+1]-reference[center+1])));
  }
  return errors;
 });
 test.skip(result===null,'Native WebGPU unavailable');
 expect(Math.max(...result)).toBeLessThanOrEqual(2);
});

for(const api of ['webgl','webgpu'])test(`Native HUD and independent Canvas2D widgets with ${api}`,async({page})=>{
 await serve(page);
 const ready=await page.evaluate(async api=>{
  const T=await import('three'),{WebGPURenderer}=await import('three/webgpu'),{createGPUUI}=await import('/gpu-ui.js');
  const renderer=api==='webgpu'?new WebGPURenderer({antialias:false,alpha:false}):new T.WebGLRenderer({antialias:false});
  if(api==='webgpu'){await renderer.init();if(!renderer.backend.isWebGPUBackend)return false;}
  renderer.setSize(innerWidth/2,innerHeight/2);document.body.append(renderer.domElement);
  const link=document.createElement('link');link.rel='stylesheet';link.href='/style.css';await new Promise(resolve=>{link.onload=resolve;document.head.append(link);});
  document.body.insertAdjacentHTML('beforeend',`<style>#panel{left:20px;right:auto;top:100px;width:240px;max-height:180px}#perfGraph{position:absolute;top:10px;left:300px;width:240px;height:36px}#raceMap{position:absolute;top:60px;left:300px;width:180px;height:180px}</style><div id="hud"><div id="label" style="position:absolute;left:20px;top:40px;font:24px monospace">АБВ × Ω ◀</div><div id="panel"><button id="button">Apply</button><select id="select"><option>One</option><option>Два</option></select><input id="range" type="range" min="0" max="10" value="0"><button id="bottom" style="display:block;margin-top:400px">Bottom</button></div><div id="perfGraph" data-width="240" data-height="36"></div><div id="raceMap" data-width="180" data-height="180"></div><aside id="telemetry"><div id="speed">000</div><div id="gear">1</div><div id="surface">ASPHALT</div><div class="rpm"><div id="rpm"></div></div><div id="wheels"><i></i><i></i><i></i><i></i></div><small id="status"></small></aside></div><aside id="comparePanel" hidden></aside>`);
  const ui=createGPUUI(document.querySelector('#hud'),document.querySelector('#comparePanel'));
  window.fixture={ui,renderer,clicks:0,sceneRenders:0};document.querySelector('#button').onclick=()=>fixture.clicks++;
  const render=renderer.render;renderer.render=function(...args){fixture.sceneRenders++;return render.apply(this,args);};
  ui.updatePerfGraph({count:120,next:0,samples:new Float64Array(120).fill(14)});
  fixture.mapData={zone:{x:0,z:100,rear:0,length:200,leaderId:0},track:{fixed:true,center:()=>0,finishZ:180},entries:[{id:0,x:0,z:110,color:0xfff1c8}]};ui.updateMinimap(fixture.mapData);
  fixture.telemetry={speed:'123',gear:3,surface:'GRAVEL',rpm:.7,status:'4 CONTACTS',wheels:Array.from({length:4},()=>({load:.8,color:[1,.5,.25,1]}))};ui.updateTelemetry(fixture.telemetry);
  return true;
 },api);
 test.skip(!ready,'Native WebGPU unavailable');
 await expect(page.locator('#label')).toHaveText('АБВ × Ω ◀');
 await expect(page.locator('#hud')).toHaveCSS('opacity','1');
 await expect(page.locator('#panel')).toHaveCSS('border-radius','10px');
 await expect(page.locator('#speed')).toHaveText('123');
 await expect.poll(()=>page.evaluate(()=>fixture.ui.stats.perfGraphAPI)).toBe('canvas');
 await expect.poll(()=>page.evaluate(()=>fixture.ui.stats.minimapAPI)).toBe('canvas');
 const first=await page.evaluate(()=>({stats:fixture.ui.stats,renders:fixture.sceneRenders,width:fixture.renderer.domElement.width}));
 expect(first.renders).toBe(0);expect(first.width).toBe(360);expect(first.stats.widgetPixels).toBeLessThan(720*405);
 expect(await page.locator('#perfGraph canvas').evaluate(c=>c.width===Math.round(c.getBoundingClientRect().width*devicePixelRatio))).toBe(true);
 // Check the actual composited graph, not just its draw counter.
 const screenshot=await page.locator('#perfGraph').screenshot();
 const visible=await page.evaluate(async bytes=>{
  const image=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let green=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i+1]>150&&pixels[i+1]>pixels[i]+20)green++;return green;
 },Array.from(screenshot));
 expect(visible).toBeGreaterThan(100);
 await page.evaluate(()=>{fixture.ui.updateMinimap({...fixture.mapData,entries:[{...fixture.mapData.entries[0],z:110.01}]});fixture.ui.updateTelemetry(fixture.telemetry);});
 await page.locator('#button').click();expect(await page.evaluate(()=>fixture.clicks)).toBe(1);
 await page.locator('#select').selectOption({label:'Два'});await expect(page.locator('#select')).toHaveValue('Два');
 const range=await page.locator('#range').boundingBox();await page.mouse.click(range.x+range.width*.8,range.y+range.height/2);expect(Number(await page.locator('#range').inputValue())).toBeGreaterThan(5);
 const panel=page.locator('#panel'),box=await panel.boundingBox();
 await page.mouse.move(box.x+40,box.y+100);await page.mouse.wheel(0,180);await expect.poll(()=>panel.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 await panel.evaluate(el=>el.scrollTop=0);
 const cdp=await page.context().newCDPSession(page),x=box.x+5,y=box.y+145;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(let offset=20;offset<=100;offset+=20)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-offset}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
 await expect.poll(()=>panel.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 await page.locator('#bottom').scrollIntoViewIfNeeded();await expect(page.locator('#bottom')).toBeInViewport();
 const after=await page.evaluate(()=>({stats:fixture.ui.stats,renders:fixture.sceneRenders}));
 expect(after.renders).toBe(0);expect(after.stats.perfGraphUpdates).toBe(first.stats.perfGraphUpdates);expect(after.stats.minimapUpdates).toBe(first.stats.minimapUpdates);expect(after.stats.telemetryUpdates).toBe(first.stats.telemetryUpdates);
 expect(await page.locator('#perfGraph').screenshot()).toEqual(screenshot);
 // A real marker must move, including after a hidden HUD is restored.
 const map=page.locator('#raceMap');
 const before=await map.screenshot();
 await map.evaluate(el=>el.hidden=true);
 await expect(map).toBeHidden();
 await page.evaluate(()=>fixture.ui.updateMinimap({...fixture.mapData,entries:[{...fixture.mapData.entries[0],z:45}]}));
 await map.evaluate(el=>el.hidden=false);
 await expect.poll(()=>page.evaluate(()=>fixture.ui.stats.minimapUpdates)).toBeGreaterThan(first.stats.minimapUpdates);
 expect(await map.screenshot()).not.toEqual(before);
});

test('Native settings and frame graph respond while the game is paused',async({page})=>{
 test.setTimeout(180000);await serve(page);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer=webgl&map=rural',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:120000});
 await page.evaluate(()=>{nightshift.review.pause();nightshift.graphics.setResolution(.5,'fixed');nightshift.review.advance(6);});
 await page.locator('#settings').click();await expect(page.locator('#hud')).toHaveCSS('opacity','1');
 await page.locator('#tab-physics').click();await expect(page.locator('#settings-physics')).toBeVisible();
 await page.locator('#tab-graphics').click();
 expect(await page.evaluate(()=>nightshift.renderer.domElement.width)).toBe(360);
 await page.locator('#style').selectOption('2');await expect(page.locator('#style')).toHaveValue('2');
 await page.locator('#showPerf').check();await expect.poll(()=>page.evaluate(()=>nightshift.gpuUI.stats.perfGraphAPI)).toBe('canvas');
 await page.locator('#close').click();await expect(page.locator('#panel')).toBeHidden();
 expect(await page.locator('#hud canvas').count()).toBe(1);
 expect(await page.evaluate(()=>nightshift.gpuUI.stats.widgetPixels)).toBeLessThan(720*405);
 expect(errors).toEqual([]);
});
