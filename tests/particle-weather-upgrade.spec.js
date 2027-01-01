import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve('.'),origin='http://particles.test';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wav':'audio/wav'};
test.use({viewport:{width:960,height:540},deviceScaleFactor:1,launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']}});
test.setTimeout(240000);
async function setup(page){
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});page.on('console',m=>{if(/Wheel debris|Particle photo atlas/.test(m.text()))console.log('ASSET',m.text());if(m.type()==='error'&&/shader|THREE|INVALID|program|GLTF|GPUValidation/i.test(m.text())||/THREE\.TSL:|INVALID_OPERATION|GPUValidationError/i.test(m.text()))errors.push(m.text());});
 await page.route(origin+'/**',async route=>{const pathname=decodeURIComponent(new URL(route.request().url()).pathname);
  if(pathname==='/fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>'});
  if(pathname==='/assets/cars/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Cars</title>'});
  const file=path.resolve(root,'.'+pathname);if(!file.startsWith(root+path.sep))return route.fulfill({status:403});try{await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });return errors;
}
for(const api of ['webgl','webgpu'])test(`${api} rain refraction uses a resolved scene copy and snow uses photo atlas`,async({page})=>{
 const errors=await setup(page);await page.goto(origin+'/fixture.html');
 const result=await page.evaluate(async api=>{
  const T=await import('three'),N=await import('three/webgpu'),{SceneAA}=await import('/scene-aa.js'),{createWorldPrecipitation}=await import('/world-precipitation.js'),{createAirflow}=await import('/airflow.js'),{particlePhotoAtlas}=await import('/particle-photo-atlas.js');
  const node=api==='webgpu',renderer=node?new N.WebGPURenderer({forceWebGL:true}):new T.WebGLRenderer({antialias:false});if(node)await renderer.init();renderer.setSize(384,216);renderer.toneMapping=T.NoToneMapping;
  const scene=new T.Scene();scene.background=new T.Color(0x414f64);scene.fog=new T.FogExp2(0xb0c4d6,.002);
  const camera=new T.PerspectiveCamera(63,384/216,.1,90);camera.position.set(0,2,6);camera.lookAt(0,1,-12);
  const floor=new T.Mesh(new T.PlaneGeometry(90,90).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0x7c7557}));scene.add(floor);
  for(let i=-6;i<=6;i++){const box=new T.Mesh(new T.BoxGeometry(1.1,6,1),new T.MeshBasicMaterial({color:i%2?0xcec2ad:0x252934}));box.position.set(i*1.8,3,-10);scene.add(box);}
  let seed=17;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296),wind=createAirflow({enabled:true,speed:25,direction:90,gust:4});
  const track={height:()=>0,surface:()=>({particle:'water',name:'PUDDLE'})},fx=createWorldPrecipitation(scene,wind,{nodeMaterials:node,renderer,track,random});
  const target=new (node?T.RenderTarget:T.WebGLRenderTarget)(384,216,{depthTexture:new T.DepthTexture(384,216,T.UnsignedIntType)}),aa=new SceneAA(renderer,scene,camera,false,{enabled:false});aa.setSize(384,216);
  const atlas=particlePhotoAtlas();await new Promise((resolve,reject)=>{let n=0;const id=setInterval(()=>{if(atlas.userData.ready){clearInterval(id);resolve();}else if(++n>150){clearInterval(id);reject(Error('Atlas not loaded'));}},20);});
  async function pixels(){const beauty=aa.render(renderer,null,target,.016,true);if(node)return await renderer.readRenderTargetPixelsAsync(beauty,0,0,384,216);const bytes=new Uint8Array(384*216*4);renderer.readRenderTargetPixels(beauty,0,0,384,216,bytes);return bytes;}
  fx.set('rain',1,2,true);for(let i=0;i<40;i++)fx.update(1/60,camera);const rainCount=fx.visibleCount,splashCount=fx.splashCount,optical=await pixels(),copy=[aa.rainCopy.width,aa.rainCopy.height];
  const binding=scene.userData.precipitationOptics;scene.userData.precipitationOptics={...binding,active:false};const fallback=await pixels();scene.userData.precipitationOptics=binding;
  let different=0;for(let i=0;i<optical.length;i+=4)if(Math.abs(optical[i]-fallback[i])+Math.abs(optical[i+1]-fallback[i+1])+Math.abs(optical[i+2]-fallback[i+2])>3)different++;
  fx.setQuality('low');fx.update(.016,camera);const low={active:fx.opticsActive,particles:fx.field.count};await pixels();
  fx.setQuality('high');fx.set('snow',1,1,true);for(let i=0;i<10;i++)fx.update(.016,camera);const snowCount=fx.visibleCount,snowPixels=await pixels();fx.mesh.visible=false;const clearPixels=await pixels();fx.mesh.visible=true;let snowDifferent=0;for(let i=0;i<snowPixels.length;i+=4)if(Math.abs(snowPixels[i]-clearPixels[i])+Math.abs(snowPixels[i+1]-clearPixels[i+1])+Math.abs(snowPixels[i+2]-clearPixels[i+2])>3)snowDifferent++;
  const snowUV=Array.from(fx.mesh.geometry.attributes.uv.array.slice(0,8));fx.set('rain',1,1,true);fx.update(.016,camera);aa.setModes('fxaa','off');await pixels();if(aa.options.some(o=>o.id==='msaa4'&&!o.disabled)){aa.setModes('msaa4','msaa4');await pixels();}fx.set('off',1,1,false);fx.update(.016,camera);await pixels();
  return {rainCount,splashCount,copy,different,low,snowCount,snowDifferent,snowUV,off:fx.visibleCount};
 },api);console.log(api,result,errors);expect(result.rainCount).toBeGreaterThan(100);expect(result.copy).toEqual([192,108]);expect(result.different).toBeGreaterThan(10);expect(result.low.active).toBe(false);expect(result.low.particles).toBeLessThan(7200);expect(result.snowCount).toBeGreaterThan(50);expect(result.snowDifferent).toBeGreaterThan(20);expect(result.snowUV[1]).toBeGreaterThan(.5);expect(result.off).toBe(0);expect(errors).toEqual([]);
});

test('Pinevale wheel scans, surface tints, and weather at speed',async({page})=>{
 const errors=await setup(page);await page.addInitScript(()=>{localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');localStorage.setItem('nightshift-graphics-v1-pc-forest-v3',JSON.stringify({name:'custom',values:{skyQuality:'low',skyResolution:'2k',aaWorld:'fxaa',aaCars:'fxaa'}}));localStorage.setItem('nightshift-sky-weather-v1-vale',JSON.stringify({time:'day',weather:'off',intensity:1}));});
 await page.goto(origin+'/index.html?map=vale&review=1&lighting=standard&volumeQuality=off&mode=free&physics=single&renderer=webgl',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:90000});await page.evaluate(()=>nightshift.review.pause());await page.waitForFunction(()=>nightshift.tireFX.solidReady&&nightshift.tireFX.atlasReady,null,{timeout:20000});
 const samples=[];
 for(const z of [447,1177,1060,2524]){
  const result=await page.evaluate(async z=>{
   const n=nightshift,T=await import('three');n.tireFX.setQuality('high');n.track.weather.cover=0;n.review.reset(z);n.tireFX.reset();n.review.advance(4);
   const x=n.track.center(z),y=n.track.height(x,z),s=n.track.surface(x,z),state={speed:20,velocity:new T.Vector3(0,0,20),position:new T.Vector3(x,y,z),wheels:Array.from({length:4},(_,i)=>({point:new T.Vector3(),mount:{x:i%2?1:-1},contact:true,slip:.75,bump:.3,launchSmoke:0,rutDepth:0}))};
   for(let i=0;i<30;i++){const pos=z-(29-i)*20/30,c=n.track.center(pos),h=n.track.height(c,pos);state.position.set(c,h,pos);state.velocity.set(n.track.slope(pos)*20,0,20);for(let j=0;j<4;j++){const w=state.wheels[j],wx=c+(j%2?1:-1),wz=pos+(j<2?1:-1);w.point.set(wx,n.track.height(wx,wz),wz);w.groundSurface=n.track.surface(wx,wz);}n.tireFX.update(1/30,[],state);}
   const mesh=n.car.root.parent.children.find(o=>o.name==='Textured tire VFX'),colors=Array.from(mesh.geometry.attributes.tint.array.slice(0,3));n.camera.position.set(x+2.4,y+1.45,z-6);n.camera.lookAt(x,y+.45,z);n.review.render();
   return {name:s.name,solid:n.tireFX.solidCount,active:n.tireFX.activeCount,colors};
  },z);samples.push(result);await page.screenshot({path:`/tmp/pinevale-particle-${['gravel','dirt','mud','asphalt'][samples.length-1]}.png`});
 }
 console.log('surface emissions',samples);expect(samples[0].solid).toBeGreaterThan(3);expect(samples[1].solid).toBeGreaterThan(0);expect(samples[2].solid).toBeGreaterThan(0);expect(samples[0].colors).not.toEqual(samples[1].colors);expect(samples[0].colors[0]).toBeGreaterThan(samples[0].colors[2]);expect(samples[1].colors[0]).toBeGreaterThan(samples[1].colors[2]);expect(samples.every(s=>s.active<=560)).toBe(true);
 async function capture(label,cover){await page.evaluate(async cover=>{const n=nightshift,z=447;const mode=cover<0?'snow':cover>0?'rain':'off';document.getElementById('weather').value=mode;document.getElementById('weatherIntensity').value='1';document.getElementById('weather').dispatchEvent(new Event('input'));n.track.weather.cover=n.track.weather.target=cover;n.review.reset(z);n.tireFX.reset();n.review.advance(4);n.track.air.configure({enabled:true,speed:26,direction:90,gust:5});await n.weatherSky.set({quality:'low',resolution:'2k',time:'day',weather:mode,intensity:1});n.worldPrecipitation.setQuality('high');n.worldPrecipitation.set(mode,1,1.65,true);const p=n.track.profile(z),at=n.track.profile(z+18),y=n.track.height(p.center,z);n.camera.position.set(p.center+1.4,y+2.6,z-5);n.camera.lookAt(at.center,n.track.height(at.center,z+18)+.4,z+18);for(let i=0;i<70;i++){n.worldPrecipitation.update(.016,n.camera);n.weatherSky.update(n.camera.position,.025);}n.review.render();},cover);await page.screenshot({path:`/tmp/pinevale-particle-${label}.png`});}
 await capture('rain',1);await capture('snow',-1);
 await page.evaluate(()=>{const n=nightshift;n.worldPrecipitation.set('off',0,0,false);n.tireFX.setQuality('off');});expect(await page.evaluate(()=>nightshift.tireFX.activeCount)).toBe(0);
 expect(errors).toEqual([]);
});

test('high wind recycling preserves volume density during fast forward motion',async({page})=>{
 await setup(page);await page.goto(origin+'/fixture.html');
 const result=await page.evaluate(async()=>{
  const {createPrecipitationField,PRECIP_HALF}=await import('/precipitation-field.js'),{createAirflow}=await import('/airflow.js');let seed=17;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const air=createAirflow({enabled:true,speed:28,direction:90,gust:3}),f=createPrecipitationField(air,{random});f.set('rain',1,2,true);
  let recycled=0;for(let i=0;i<600;i++){air.prepare(i/60);f.update(1/60,{x:i*.12,y:3,z:i*.75});recycled+=f.recycled.reduce((n,v)=>n+v,0);}
  const bins=[Array(8).fill(0),Array(8).fill(0),Array(8).fill(0)];let outside=0;
  for(let i=0;i<f.count;i++)for(let a=0;a<3;a++){const key=['x','y','z'][a],v=(f.position[i*3+a]-f.center[key])/PRECIP_HALF[key];if(Math.abs(v)>1.001)outside++;bins[a][Math.max(0,Math.min(7,Math.floor((v+1)*4)))]++;}
  return {bins,outside,recycled,count:f.count};
 });console.log('Wind distribution',result);expect(result.count).toBe(7200);expect(result.outside).toBe(0);expect(result.recycled).toBeGreaterThan(1000);expect(result.bins.flat().every(n=>n>680&&n<1120)).toBe(true);
});

test('TSL renders photographic dust and instanced debris with surface colors',async({page})=>{
 const errors=await setup(page);await page.goto(origin+'/fixture.html');
 const result=await page.evaluate(async()=>{
  const T=await import('three'),N=await import('three/webgpu'),{createTireEffects}=await import('/tire-effects.js'),{createAirflow}=await import('/airflow.js');
  const renderer=new N.WebGPURenderer({forceWebGL:true});await renderer.init();renderer.setSize(384,216);const scene=new T.Scene(),camera=new T.PerspectiveCamera(55,384/216,.1,80);camera.position.set(0,1.8,6);camera.lookAt(0,.3,0);camera.layers.enable(2);scene.add(new T.HemisphereLight(0xffffff,0x807060,2),new T.DirectionalLight(0xffffff,2));
  const surface={name:'GRAVEL',particle:'dust',loose:true},track={weather:{cover:0},fixed:false,height:()=>0,surface:()=>surface,air:createAirflow()};
  const state={speed:20,position:new T.Vector3(),velocity:new T.Vector3(0,0,20),wheels:Array.from({length:4},(_,i)=>({point:new T.Vector3(i%2?1:-1,.2,i<2?1:-1),mount:{x:i%2?1:-1},contact:true,groundSurface:surface,slip:.8,bump:.7}))};
  const fx=createTireEffects(scene,track,state,renderer,true);await new Promise((resolve,reject)=>{let tries=0;const id=setInterval(()=>{if(fx.solidReady&&fx.atlasReady){clearInterval(id);resolve();}else if(++tries>150){clearInterval(id);reject(Error('Wheel assets not loaded'));}},20);});
  for(let i=0;i<25;i++)fx.update(1/30,[],state);const target=new T.RenderTarget(384,216,{type:T.UnsignedByteType});renderer.setRenderTarget(target);renderer.render(scene,camera);const pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,384,216),solid=fx.solidCount,active=fx.activeCount;let visible=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]+pixels[i+1]+pixels[i+2]>20)visible++;
  fx.setQuality('low');const low=fx.activeCount;fx.setQuality('off');return {solid,active,visible,low,off:fx.activeCount};
 });console.log('TSL wheel',result,errors);expect(result.solid).toBeGreaterThan(0);expect(result.active).toBeLessThanOrEqual(560);expect(result.visible).toBeGreaterThan(10);expect(result.low).toBeLessThanOrEqual(96);expect(result.off).toBe(0);expect(errors).toEqual([]);
});
