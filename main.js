import {createValeCarReflections} from './vale-car-reflections.js?v=cross1';
import {createVolumetricPreview} from './volumetric-preview.js?v=gpu2';
import {beginComparison,playComparison} from './vale-compare.js?v=api4';
import {prepareValeAsset} from './vale-assets.js';
import {loadValeLight,loadValeProbes,valeProbes} from './vale-light.js?v=gpu2';
import {addValeMarkers} from './vale-markers.js?v=gpu2';
import {forestQuality,SETTINGS,SHADOW_LEVELS} from './forest-quality.js';
import {setForestHeightFog} from './forest-environment.js';
import {MAPS,initialMap} from './map-catalog.js';
import {loadValeDebris} from './vale-debris.js?v=gpu2';
import {loadForestAssets} from './forest-assets.js?v=cross1';
import {valeRoadMaskTexture} from './vale-road-material.js';
import {graphicsPreset,isMobileDevice,supportedAA} from './graphics-presets.js';
import {resetBodyWeather,stepBodyWeather} from './body-weather.js';
import {createWorldPrecipitation} from './world-precipitation.js?v=gpu2';
import {createRaceResetGate} from './race-reset-gate.js';
import {createWeatherEffects} from './weather-effects.js?v=air1';
import {createWeatherSky,precipitationMode} from './weather-sky.js';
import {createRenderOptions} from './render-options.js?v=wg1';
import {createRenderProbe} from './render-probe.js?v=profiler1';
import {createRivalWheelBatches} from './rival-wheel-batches.js?v=wgperf1';
import {captureSceneHDR} from './scene-hdr.js?v=hdr2';
import {bakeBodyAO} from './baked-ao.js';
import {createDiagnosticCapture} from './diagnostic-capture.js?v=pacing1';
import {WorkerDiagnostics} from './worker-diagnostics.js?v=mt22';
import {createProfiler} from './profiling.js?v=mt12';
import {resolvePhysicsMode,initialPhysicsMode,physicsPaused} from './physics-mode.js?v=render23';
import {createPhysicsWorker} from './physics-worker-client.js?v=profiler1';
import {createPresentationState} from './presentation-state.js?v=mt20';
import {createWorkerPlayback} from './worker-playback.js?v=mt20';
import {Simulation,STEP} from './simulation.js?v=air1';
import {createInputReceiver} from './worker-transport.js?v=drive2';
import {createTouchControls} from './touch-controls.js?v=drive2';
import {setupGarage} from './car-catalog.js?v=cars2';
import {createFramePacer,createBurstPacer} from './frame-pacing.js?v=pacing1';
import {resourceLoads,textureBytes} from './profile-resources.js';
import {createPerformanceHUD,PhysicsTimes,bindCaptureControls} from './performance-hud.js?v=pacing1';
import {createVehicleLighting} from './vehicle-lighting.js?v=gpu2';
import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict,loadRuralAssets} from './road.js?v=cross2';
import {Vehicle,defaults,steeringLimit} from './vehicle.js?v=profiler1';
import {createCar} from './car.js?v=finish2';
import {createTireEffects} from './tire-effects.js?v=gpu2';
import {ChaseRig} from './chase-rig.js?v=20261225w';
import {createRace} from './race.js?v=wgperf1';
import {createGameAudio} from './audio.js?v=mt08';
import {createGameRenderer,preferredRenderer,saveRenderer,rendererAPI} from './renderer-backend.js?v=wgperf1';
import {createGraphics} from './graphics.js?v=gpu2';
import {createGPUUI} from './gpu-ui.js';
import {impalaFbx} from './assets/impala-fbx-v1.js';
import {impalaAtlas} from './assets/impala-atlas-v1.js';
const el=id=>document.getElementById(id),V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const mobileDevice=isMobileDevice({userAgent:navigator.userAgent,maxTouchPoints:navigator.maxTouchPoints,coarse:matchMedia('(pointer:coarse)').matches,mobile:navigator.userAgentData?.mobile});
let savedMap=null;try{savedMap=localStorage.getItem('nightshift-map-v1');}catch{}
const mapId=initialMap(location.search,savedMap),isVale=mapId==='vale',isForest=isVale;
const params=new URLSearchParams(location.search);
const skyWeatherKey='nightshift-sky-weather-v1-'+mapId;
let savedSkyWeather={};try{savedSkyWeather=JSON.parse(localStorage.getItem(skyWeatherKey)||'{}')||{};}catch{}
const skyTime=el('skyTime'),defaultSkyTime=isForest?'day':'night';
if([...skyTime.options].some(o=>o.value===savedSkyWeather.time))skyTime.value=savedSkyWeather.time;else skyTime.value=defaultSkyTime;
function saveSkyWeather(){try{localStorage.setItem(skyWeatherKey,JSON.stringify({time:skyTime.value,weather:el('weather').value,intensity:+el('weatherIntensity').value}));}catch{}}

if(params.get('map')==='forest'){const url=new URL(location.href);url.searchParams.set('map','vale');history.replaceState(null,'',url.href);params.set('map','vale');}
let preferred='standard';
try{preferred=localStorage.getItem('pinevale-light')||preferred;}catch{}
const chosen=params.get('lighting')??preferred;
function storedChoice(key,allowed,fallback){let value=params.get(key);try{value??=localStorage.getItem('pinevale-'+key);}catch{}return allowed.includes(value)?value:fallback;}
const volumeQuality=storedChoice('volumeQuality',['off','low','high','ultra','extreme'],mobileDevice?'off':'high');
el('volumeQuality').value=volumeQuality;el('volumeQuality').onchange=e=>reloadChoice('volumeQuality',e.target.value);
const volumeRendering=storedChoice('volumeRendering',['baked','hybrid','full'],'baked');
const volumeParticles=storedChoice('volumeParticles',['off','on'],'off');
el('volumeRendering').value=volumeRendering;el('volumeRendering').onchange=e=>reloadChoice('volumeRendering',e.target.value);
el('volumeParticles').value=volumeParticles;el('volumeParticles').onchange=e=>{try{localStorage.setItem('pinevale-volumeParticles',e.target.value);}catch{}const url=new URL(location.href);url.searchParams.set('volumeParticles',e.target.value);history.replaceState(null,'',url.href);if(scene.userData.volumePreview)scene.userData.volumePreview.particles=e.target.value==='on';};
const treeStyle=storedChoice('trees',['original','ponderosa'],'ponderosa');
const grassStyleValue=storedChoice('grass',isVale?['original','photo','natural']:['original','photo'],isVale?'natural':'photo');
const crossFields={trees:'crossTrees',rocks:'crossRocks',grass:'crossGrass',alpha:'crossAlpha'};
const crossBillboards={};
for(const [category,id] of Object.entries(crossFields)){
 crossBillboards[category]=storedChoice(id,['on','off'],category==='alpha'?'on':'off')==='on';
 el(id).checked=crossBillboards[category];
}
crossBillboards.photoResolution=Number(storedChoice('crossPhotoResolution',['2048','4096','8192'],'4096'));
el('crossPhotoResolution').value=String(crossBillboards.photoResolution);
el('treeLOD').disabled=crossBillboards.trees;
el('applyCrossBillboards').onclick=()=>{
 const url=new URL(location.href);
 for(const id of Object.values(crossFields)){
  const value=el(id).checked?'on':'off';
  try{localStorage.setItem('pinevale-'+id,value);}catch{}
  url.searchParams.set(id,value);
 }
 const resolution=el('crossPhotoResolution').value;
 try{localStorage.setItem('pinevale-crossPhotoResolution',resolution);}catch{}
 url.searchParams.set('crossPhotoResolution',resolution);
 url.searchParams.set('mode',el('raceMode').value);location.assign(url.href);
};
if(!isVale)el('grassStyle').querySelector('[value=natural]').remove();
function reloadChoice(key,value){try{localStorage.setItem('pinevale-'+key,value);}catch{}const url=new URL(location.href);url.searchParams.set(key,value);url.searchParams.set('mode',el('raceMode').value);location.assign(url.href);}
if(isVale){el('treeStyleLabel').hidden=false;el('treeStyle').value=treeStyle;el('treeStyle').onchange=e=>reloadChoice('trees',e.target.value);}
el('grassStyle').value=grassStyleValue;
let stageMode=!isVale?'dynamic':['standard','high','ultra','dynamic'].includes(chosen)?chosen:'standard';
const baked=stageMode!=='dynamic';
if(baked)skyTime.value='day';
el('skyTimeHint').hidden=!baked;
function stageDescription(){return stageMode==='ultra'?'4096 × 2048 per sector · 150 m radius · filtered shadows':stageMode==='high'?'2048 samples / 96 m · 256² offline probes':stageMode==='standard'?'1024 samples / 96 m · 128² offline probes':'Live world shadows and AO follow the forest preset.';}
function showStageMode(message=''){if(!isVale)return;el('stageLight').value=stageMode;el('perfStage').textContent='PINEVALE  /  '+(baked?'BAKED '+stageMode.toUpperCase():'DYNAMIC');el('stageInfo').textContent='Switching restarts the stage. '+stageDescription()+(message?' · '+message:'');}
if(isVale){
 el('valeControls').hidden=false;
 el('tab-northwood').textContent='Pinevale';el('qualityTitle').textContent='Forest quality';
 el('stageLight').value=stageMode;
 el('stageLight').onchange=e=>{
  const mode=e.target.value,url=new URL(location.href);
  if(mode!=='dynamic'){skyTime.value='day';saveSkyWeather();}
  try{localStorage.setItem('pinevale-light',mode);}catch{}
  url.searchParams.set('lighting',mode);url.searchParams.set('mode',el('raceMode').value);
  location.assign(url.href);
 };
 el('raceMode').options[0].text='Stage race · 5 rivals';
 el('perfStage').hidden=false;showStageMode();
 el('compareStart').onclick=beginComparison;
}
el('mapSelect').value=mapId;el('mapLabel').textContent=MAPS[mapId].label;el('brandTrack').textContent=isVale?'PINEVALE / 8.22 KM':'BACKROADS / 09';
el('mapSelect').onchange=()=>{
 const next=el('mapSelect').value;if(next===mapId)return;
 try{localStorage.setItem('nightshift-map-v1',next);}catch{}
 const url=new URL(location.href);url.searchParams.set('map',next);url.searchParams.set('mode',el('raceMode').value);
 // A page restart atomically replaces worker, colliders, textures, and LOD caches.
 location.assign(url.href);
};
function mapPreset(name,mobile){
 const v=graphicsPreset(name,mobile);
 if(!isForest||mobile)return v;
 if(name==='auto')return {...v,aaCars:'fxaa',aaWorld:'fxaa',grassDistance:'145',treeDistance:'210',treeLOD:'35'};
 return v;
}
const deviceDefaults=mapPreset('auto',mobileDevice);
if(isForest){el('weather').value='off';el('weatherIntensity').value='.60';el('rain').value='0';el('lensDrops').checked=false;}
if([...el('weather').options].some(o=>o.value===savedSkyWeather.weather))el('weather').value=savedSkyWeather.weather;
if(Number.isFinite(savedSkyWeather.intensity))el('weatherIntensity').value=String(T.MathUtils.clamp(savedSkyWeather.intensity,0,3));
const northKey='nightshift-northwood-quality-v3-'+(mobileDevice?'mobile':'pc'),textureKey=northKey+'-textures';
let materialResolution='auto';try{materialResolution=localStorage.getItem(northKey+'-ground-resolution')==='1k'?'1k':'auto';}catch{}
let textureCompression='auto';try{const saved=localStorage.getItem(textureKey);if(['off','etc2'].includes(saved))textureCompression=saved;}catch{}
let shadowLodOverride=null;try{const saved=localStorage.getItem(northKey+'-shadow-lod');if(saved!==null&&Number.isFinite(+saved))shadowLodOverride=T.MathUtils.clamp(+saved,5,100);}catch{}
let northPreset='auto',northQuality=forestQuality('auto',mobileDevice);
if(isForest)try{const saved=JSON.parse(localStorage.getItem(northKey)||'null');if(saved&&['auto','off','low','medium','high','custom'].includes(saved.name)){northPreset=saved.name;northQuality=forestQuality(saved.name,mobileDevice,saved.name==='custom'?saved.values:{});}}catch{}
el('tab-northwood').hidden=!isForest;
if(isForest){el('nw-materialResolution').value=materialResolution;el('nw-materialResolution').onchange=()=>{try{localStorage.setItem(northKey+'-ground-resolution',el('nw-materialResolution').value);}catch{}location.reload();};el('nw-textures').value=textureCompression;el('nw-textures').onchange=()=>{try{localStorage.setItem(textureKey,el('nw-textures').value);}catch{}location.reload();};}

el('deviceProfile').textContent=isVale?(mobileDevice?'Mobile · Pinevale':'PC · Pinevale'):mobileDevice?'Mobile · 0.85× / FXAA':'PC · 1.0× / MSAA 4× / AF 16×';
const tabs=isForest?['graphics','northwood','physics','game']:['graphics','physics','game'];
function chooseTab(name){
 for(const tab of tabs){el('tab-'+tab).setAttribute('aria-selected',String(name===tab));el('tab-'+tab).tabIndex=name===tab?0:-1;el('settings-'+tab).hidden=name!==tab;}
 el('panel').scrollTop=0;
}
for(const name of tabs){
 const tab=el('tab-'+name);tab.onclick=()=>chooseTab(name);tab.onkeydown=e=>{
  const i=tabs.indexOf(name),next=e.key==='ArrowRight'?(i+1)%tabs.length:e.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:-1;
  if(next>=0){e.preventDefault();chooseTab(tabs[next]);el('tab-'+tabs[next]).focus();}
 };
}
chooseTab('graphics');
await R.init();
const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,innerWidth/innerHeight,.1,850),renderer=await createGameRenderer(preferredRenderer());
const nodeMaterials=renderer.isWebGPURenderer===true;
crossBillboards.maxTextureSize=nodeMaterials?renderer.backend.device.limits.maxTextureDimension2D:renderer.capabilities.maxTextureSize;
el('skyResolution').querySelector('[value="4k"]').disabled=crossBillboards.maxTextureSize<4096;
const apiName=rendererAPI(renderer);
el('rendererAPI').value=preferredRenderer();
el('rendererStatus').textContent=(renderer.webgpuFallback||params.has('rendererFallback'))?'WebGPU unavailable · using WebGL 2.':'Active: '+apiName+'. Switching restarts the stage.';
el('perfAPI').textContent=apiName;
el('rendererAPI').onchange=e=>{
 const mode=e.target.value,url=new URL(location.href);
 saveRenderer(mode);url.searchParams.delete('rendererFallback');url.searchParams.set('renderer',mode);url.searchParams.set('mode',el('raceMode').value);
 location.assign(url.href);
};
el('stage').appendChild(renderer.domElement);
renderer.setSize(innerWidth,innerHeight,false);
scene.userData.mobileDevice=mobileDevice;
const gpuUI=createGPUUI(el('hud'),el('comparePanel'));
const world=new R.World({x:0,y:-9.81,z:0});world.timestep=STEP;
el('loadText').textContent=isForest?'Loading Pinevale forest…':'Loading rural landscape…';
if(isVale)el('loadText').textContent='Loading Pinevale · 8.22 km…';
const assetStart=performance.now();
const [archive,ruralAssets,forestAssets]=await Promise.all([isVale?prepareValeAsset({kind:'stage'}):null,isForest?Promise.resolve({}):loadRuralAssets(),isForest?loadForestAssets(mobileDevice,renderer,textureCompression,materialResolution,treeStyle,crossBillboards):null]);
if(forestAssets){if(archive?.roadMasks){forestAssets.textures.valeRoadMasks=valeRoadMaskTexture(new Uint8Array(archive.roadMasks));forestAssets.compression.estimatedBytes+=archive.roadMasks.byteLength;}Object.assign(ruralAssets,forestAssets.textures);const c=forestAssets.compression;el('northTextureStatus').textContent=c.count+' GPU-compressed maps · '+(c.estimatedBytes/1048576).toFixed(1)+' MiB estimated textures incl. mipmaps';}
const grassLoader=new T.TextureLoader();
await Promise.all([isVale?loadValeDebris(nodeMaterials).then(parts=>{forestAssets.debris=parts;}):null,grassStyleValue!=='original'?Promise.all(Array.from({length:3},async(_,i)=>{const path=grassStyleValue==='natural'?'./assets/vale/pines/grass-v2-'+i: './assets/grass/clump'+i;const t=await grassLoader.loadAsync(new URL(path+'.webp?v=repair4',import.meta.url).href);t.name=isVale?'forest/naturalGrass'+i:'photoGrass'+i;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;ruralAssets['photoGrass'+i]=t;})):null]);
const startup={assetsMs:performance.now()-assetStart,textureLoads:forestAssets?.textureLoads};
const track=makeTrack(mapId,archive);track.grassStyle=grassStyleValue;track.treeStyle=treeStyle;track.crossBillboards=crossBillboards;track.initialGraphics=deviceDefaults;track.ultraMobile=forestAssets?.mobile??false;
if(baked){
 el('loadText').textContent=stageMode==='ultra'?'Baking Ultra locally · nearby sectors and grass shadows…':'Preparing '+stageMode+' lightmaps · 82 sectors…';
 await new Promise(resolve=>requestAnimationFrame(resolve));
 const start=performance.now();
 try{track.bake=await loadValeLight(track,stageMode,treeStyle,renderer);}
 catch(error){
  if(stageMode!=='ultra')throw error;
  console.warn('Ultra light unavailable; using High:',error.message);
  stageMode='high';showStageMode('Ultra bake unavailable · using High');
  track.bake=await loadValeLight(track,stageMode,treeStyle,renderer);
 }
 startup.lightingMs=performance.now()-start;
}
if(isForest)Object.assign(track.weather,{cover:0,wetness:0,target:0});
if(isVale&&volumeQuality!=='off'){
 el('loadText').textContent='Preparing cached volumetric light field…';
 await new Promise(r=>requestAnimationFrame(r));
 // The static sun-space field is prepared once for the entire stage.
 try{
 scene.userData.volumePreview=await createVolumetricPreview(track,volumeQuality,volumeRendering,volumeParticles==='on');
 const v=scene.userData.volumePreview;v.enabled=params.get('volume')!=='0';
 const control=document.createElement('button');control.type='button';control.style.cssText='position:fixed;right:12px;bottom:12px;z-index:10000;padding:8px;background:#18242b;color:white;border:1px solid #87999f';
 const label=()=>control.textContent='Volumetric: '+(v.enabled?'ON':'OFF');label();control.onclick=()=>{v.enabled=!v.enabled;label();control.blur();};document.body.append(control);
 }catch(error){
  delete scene.userData.volumePreview;
  console.error('Volumetric preparation failed; surface lighting retained:',error);
  const warning=document.createElement('button');warning.type='button';warning.textContent='Volumetric failed · retry';warning.style.cssText='position:fixed;right:12px;bottom:12px;z-index:10000;padding:8px;background:#18242b;color:white';warning.onclick=()=>location.reload();document.body.append(warning);
 }
}
el('loadText').textContent=crossBillboards.trees||crossBillboards.rocks||crossBillboards.grass?'Photographing detailed models for Cross Billboards…':'Preparing nearby terrain…';
if(crossBillboards.trees||crossBillboards.rocks||crossBillboards.grass)await new Promise(resolve=>requestAnimationFrame(resolve));
const terrainStart=performance.now();
const district=buildDistrict(scene,world,track,ruralAssets,nodeMaterials,forestAssets,{asyncStartup:true});
const crossPhotos=Object.values(ruralAssets).filter(t=>t.userData?.crossPhoto);
if(crossPhotos.length){
 const size=crossPhotos.reduce((n,t)=>n+textureBytes(t),0)/1048576;
 const groups=['tree','rock','grass'].flatMap(kind=>{
  const resolutions=crossPhotos.filter(t=>t.userData.crossPhoto.kind===kind).map(t=>t.userData.crossPhoto.resolution);
  if(!resolutions.length)return [];
  const min=Math.min(...resolutions),max=Math.max(...resolutions);return [kind+' '+(min===max?max:min+'–'+max)+' px'];
 });
 el('crossPhotoStatus').textContent=groups.join(' · ')+' · '+size.toFixed(0)+' MiB incl. mipmaps';
}
await district.readyAtSpawn;
startup.terrainMs=performance.now()-terrainStart;
const grassStyle=el('grassStyle');
grassStyle.onchange=()=>reloadChoice('grass',grassStyle.value);
if(isVale)district.setMarkers(addValeMarkers(scene,track));
let sceneHDR=null,localProbe=null,lastProbe=null,carProbe=null,weatherSky=null;
const initialNorthProbe=isForest?district.setForestQuality(northQuality,el('weather').value):null;
el('loadText').textContent='Capturing scene HDR reflections (6 faces)…';
await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
try{
 const {x,z}=track.spawn,probe=V(x,district.groundHeight(x,z)+1.35,z);
 district.setWorldStyle(Number(el('style').value));
 district.updateLights(probe,false);district.prepareSky(renderer);
 district.probeSky.value=true;
 try{
  if(baked){
   if(!params.has('captureProbes'))try{localProbe=await loadValeProbes(renderer,track.bake);}catch(error){console.warn('Baked probes unavailable, capturing locally',error.message);}
   if(!localProbe)localProbe=await valeProbes(renderer,scene,district,track,track.bake);
  }
  sceneHDR=localProbe?{texture:localProbe(4)}:initialNorthProbe?{texture:initialNorthProbe}:captureSceneHDR(renderer,scene,probe);}
 finally{district.probeSky.value=false;}
}catch(error){console.warn('Scene HDR capture failed; using procedural reflection fallback',error);}
// Baked stages already have three prefiltered environments. Reserve live
// captures and PMREM filtering for explicit high reflections.
function useCarProbe(){return isVale&&district.reflectionTrees&&northQuality.reflections!=='off'&&(!localProbe||northQuality.reflections==='high')&&(!weatherSky?.active||weatherSky.stats.quality!=='low');}
if(useCarProbe()){
 carProbe=createValeCarReflections(renderer,track,district.reflectionTrees,ruralAssets);
 carProbe?.update(V(track.spawn.x,track.height(track.spawn.x,track.spawn.z),track.spawn.z),scene.background,true);
}
function showReflectionStatus(){
 if(weatherSky?.active){el('reflectionStatus').textContent=useCarProbe()&&carProbe?'Sky HDR + local forest probe · amortized updates':'Sky HDR · cached cloud and atmosphere reflection';return;}
 el('reflectionStatus').textContent=useCarProbe()&&carProbe?'Local HDR forest probe · amortized updates':localProbe?'Pinevale · 3 prefiltered forest probes ('+track.bake.stats.reflections+')':initialNorthProbe?'Pinevale · shared procedural HDR probe':sceneHDR?'Scene HDR · 512² × 6 · startup probe':'Procedural reflection fallback';
}
showReflectionStatus();
const vehicle=new Vehicle(world,track),car=createCar(scene,vehicle,district.groundHeight,nodeMaterials),graphics=createGraphics(renderer,scene,camera,district.setWorldStyle);const inspectLight=new T.DirectionalLight(0xffeddb,0);inspectLight.visible=false;scene.add(inspectLight,inspectLight.target);
const perf=createPerformanceHUD(renderer,el('perfHUD'),el('showPerf'),scene,()=>({
 ...ruralAssets,...track.bake?.textures,volume:scene.userData.volumePreview?.map,
 probe0:localProbe?.read?.(0)?.texture,probe1:localProbe?.read?.(1)?.texture,probe2:localProbe?.read?.(2)?.texture
}));
perf.setGraphSink(history=>gpuUI.updatePerfGraph(history));
const lighting=createVehicleLighting(renderer,scene,district.keyLight,carProbe?.texture??sceneHDR?.texture);
const originalSunDirection=district.keyLight.position.clone().normalize();let skyReady=false,skyWasActive=false;
weatherSky=createWeatherSky(renderer,scene,track.air,{
 keyLight:district.keyLight,
 onStatus:text=>{el('skyStatus').textContent=text;},
 onActive:active=>{
  district.setSkyActive(active);
  if(!active&&skyWasActive){
   lighting.setSunDirection(originalSunDirection);if(isForest){const env=district.setForestQuality(effectiveForestQuality(),precipitationMode(el('weather').value));if(env)lighting.setEnvironment(env);lastProbe=null;updateValeProbe(car.root.position.z);}else if(sceneHDR)lighting.setEnvironment(sceneHDR.texture);
   if(scene.userData.volumePreview)scene.userData.volumePreview.strength=1;
  }
  skyWasActive=active;showReflectionStatus();graphics.resetAA();
 },
 onAtmosphere:(profile,flash=0)=>{
  district.setSkyAtmosphere(profile,flash);lighting.setSunDirection(profile.direction);
  if(scene.userData.volumePreview)scene.userData.volumePreview.strength=skyTime.value==='day'?Math.min(1,profile.sunIntensity/2.15):0;
 },
 onEnvironment:(environment,source)=>{district.setSkyEnvironment(environment,source);if(!useCarProbe()||!carProbe?.texture||carProbe.stats.skyVersion<0)lighting.setEnvironment(environment);showReflectionStatus();}
});
function syncSky(){
 const original=el('skyQuality').value==='original';skyTime.disabled=original;el('skyResolution').disabled=original;
 if(!skyReady)return Promise.resolve();
 return weatherSky.set({quality:el('skyQuality').value,resolution:el('skyResolution').value,time:skyTime.value,weather:el('weather').value,intensity:Math.min(1,+el('weatherIntensity').value)});
}

const shadowResolution=el('dynamicShadowResolution'),maxShadowSize=nodeMaterials?renderer.backend.device.limits.maxTextureDimension2D:renderer.capabilities.maxTextureSize;
if(mobileDevice)shadowResolution.value='512';
for(const option of shadowResolution.options)if(Number(option.value)>maxShadowSize)option.disabled=true;
try{const saved=localStorage.getItem('nightshift-dynamic-shadow-resolution');if([...shadowResolution.options].some(o=>o.value===saved&&!o.disabled))shadowResolution.value=saved;}catch{}
lighting.setShadowResolution(shadowResolution.value);
function effectiveForestQuality(){return shadowResolution.value==='off'?{...northQuality,shadows:'off'}:northQuality;}
function showDynamicShadow(){district.setShadowResolution(district.keyLight.castShadow?district.keyLight.shadow.mapSize.x:0);el('dynamicShadowStatus').textContent=district.keyLight.castShadow?district.keyLight.shadow.mapSize.x+'² active runtime shadow map':'Runtime shadow map off';}
shadowResolution.onchange=()=>{
 lighting.setShadowResolution(shadowResolution.value);
 try{localStorage.setItem('nightshift-dynamic-shadow-resolution',shadowResolution.value);}catch{}
 if(isForest)applyNorthQuality();showDynamicShadow();graphics.resetAA();
};
function updateValeProbe(z){
 if(weatherSky.active){
  const env=useCarProbe()&&carProbe?.texture&&carProbe.stats.skyVersion>=0?carProbe.texture:weatherSky.environment;
  if(env)lighting.setEnvironment(env);return;
 }
 if(!localProbe&&!carProbe)return;
 const env=localProbe&&el('weather').value==='off'?localProbe(z):district.forestEnvironment.probe;
 if(localProbe&&env&&env!==lastProbe){lastProbe=env;district.setValeProbe(env,northQuality.reflections!=='off');}
 const carEnv=useCarProbe()?(carProbe?.texture??env):env;
 if(carEnv)lighting.setEnvironment(carEnv);
}
function applyNorthQuality(save=false){
 if(!isForest)return;
 const q=northQuality,mode=precipitationMode(el('weather').value);
 if(useCarProbe()&&!carProbe)carProbe=createValeCarReflections(renderer,track,district.reflectionTrees,ruralAssets);
 showReflectionStatus();
 const effective=effectiveForestQuality(),probe=district.setForestQuality(effective,mode);lighting.setWorldShadow(baked?'off':effective.shadows);showDynamicShadow();
 if(probe&&!weatherSky.active)lighting.setEnvironment(probe);
 if(weatherSky.active&&weatherSky.environment)district.setSkyEnvironment(weatherSky.environment);
 graphics.setForestQuality(baked?{...q,ao:'off',ssr:'off'}:q);graphics.resetAA();
 if(localProbe){lastProbe=null;updateValeProbe(car.root.position.z);}
 scene.traverse(o=>{if(o.isMesh&&o.layers.isEnabled(1))for(const m of [o.material].flat())setForestHeightFog(m,q.atmosphere==='high');});
 for(const [key] of Object.entries(SETTINGS))el('nw-'+key).value=q[key];
 el('northPreset').value=northPreset;
 el('vehicleAOAlgorithm').disabled=el('vehicleAOScope').disabled=q.ao!=='off';
 el('nw-aoAlgorithm').disabled=q.ao==='off';
 showRenderResolution();
 el('nw-ssr').disabled=false;
 el('nw-debug').querySelector('[value=ao]').disabled=q.ao==='off';
 if(!baked&&q.ao==='off'&&el('nw-debug').value==='ao'){el('nw-debug').value='normal';graphics.setForestDebug('normal');}
 el('vehicleAOStatus').textContent=q.ao==='off'?'Vehicle-only AO based on Graphics scope':'Superseded by Pinevale World AO';
 const cfg=SHADOW_LEVELS[effective.shadows];
 const lodDistance=shadowLodOverride??cfg.near;district.setShadowLodDistance(shadowLodOverride);
 el('nw-shadowLod').value=String(Math.max(5,lodDistance));el('nw-shadowLod').disabled=effective.shadows==='off';
 el('nw-shadowLodValue').textContent=effective.shadows==='off'?'Off':lodDistance+' m'+(shadowLodOverride===null?' · preset':'');
 el('nw-shadowLodReset').disabled=shadowLodOverride===null;
 el('northStatus').textContent=(cfg.size?district.keyLight.shadow.mapSize.x+'² proxy shadow map · '+cfg.range+' m':'World shadows off')+' · '+(q.ao==='off'?'World AO off':'World '+q.aoAlgorithm.toUpperCase()+' (overrides car AO) '+(q.ao==='high'?'½ res':'¼ res'))+(q.ssr==='on'?' · SSR wet + unified MSAA/FXAA/off':'')+' · No retro filters in Clean 3D';
 if(baked){
  for(const id of ['nw-shadows','nw-ao','nw-aoAlgorithm','nw-shadowLod','nw-shadowLodReset','nw-ssr','vehicleAOAlgorithm','vehicleAOScope'])el(id).disabled=true;
  el('nw-debug').querySelector('[value=ao]').disabled=false;
  el('nw-debug').querySelector('[value=ao]').textContent='Baked ambient visibility';
  el('nw-debug').querySelector('[value=shadow]').textContent='Baked sun visibility';
  el('nw-shadowLodValue').textContent='Baked offline';
  el('northStatus').textContent='Offline sun, ambient light, vegetation and HDR probes · moving car shadows only · SSR off';
  el('vehicleAOStatus').textContent='Baked stage lighting and vehicle vertex AO';
 }
 if(save)try{localStorage.setItem(northKey,JSON.stringify({name:northPreset,values:q}));}catch{}
}
if(isForest){
 el('northPreset').onchange=()=>{northPreset=el('northPreset').value;if(northPreset==='custom')return;northQuality=forestQuality(northPreset,mobileDevice);applyNorthQuality(true);};
 for(const key of Object.keys(SETTINGS))el('nw-'+key).onchange=()=>{northPreset='custom';northQuality=forestQuality('auto',mobileDevice,{...northQuality,[key]:el('nw-'+key).value});applyNorthQuality(true);};
 el('nw-shadowLod').oninput=e=>{shadowLodOverride=+e.target.value;district.setShadowLodDistance(shadowLodOverride);el('nw-shadowLodValue').textContent=shadowLodOverride+' m';el('nw-shadowLodReset').disabled=false;try{localStorage.setItem(northKey+'-shadow-lod',String(shadowLodOverride));}catch{}};
 el('nw-shadowLodReset').onclick=()=>{shadowLodOverride=null;try{localStorage.removeItem(northKey+'-shadow-lod');}catch{}applyNorthQuality();};
 el('nw-debug').onchange=()=>{const mode=el('nw-debug').value;if(baked)track.bake.debug(mode);else{graphics.setForestDebug(mode);district.setForestDebug(mode);}};
 el('northPerf').onclick=()=>{el('showPerf').checked=!el('showPerf').checked;el('showPerf').onchange();};
 applyNorthQuality();
}
const glassMode=el('glassMode'),glassReflect=el('glassReflect'),glassTint=el('glassTint'),glassRough=el('glassRough');
try{const saved=JSON.parse(localStorage.getItem('nightshift-glass-v5')||'null');if(saved){if(['original','racing','physical','tinted','debug'].includes(saved.mode))glassMode.value=saved.mode;for(const [input,key] of [[glassReflect,'reflect'],[glassTint,'tint'],[glassRough,'rough']])if(Number.isFinite(saved[key]))input.value=saved[key];}}catch{}
function updateGlass(){const settings={mode:glassMode.value,reflect:+glassReflect.value,tint:+glassTint.value,rough:+glassRough.value};lighting.setGlass(settings);graphics.resetAA();try{localStorage.setItem('nightshift-glass-v5',JSON.stringify(settings));}catch{}}
for(const input of [glassMode,glassReflect,glassTint,glassRough])input.onchange=updateGlass;
updateGlass();
const aoAlgorithm=el('vehicleAOAlgorithm'),aoScope=el('vehicleAOScope');
function updateAO(){graphics.setVehicleAO(aoAlgorithm.value,baked?'off':aoScope.value);try{localStorage.setItem('nightshift-ao-settings',JSON.stringify([aoAlgorithm.value,aoScope.value]));}catch{}}
try{const [a,s]=JSON.parse(localStorage.getItem('nightshift-ao-settings')||'[]');if(['gtao','ssao'].includes(a))aoAlgorithm.value=a;if(['player','all','off'].includes(s))aoScope.value=s;}catch{}
aoAlgorithm.onchange=aoScope.onchange=updateAO;updateAO();
// Keep FBX split normals and intentional creases intact through the AO bake.
async function bakeCar(){
 // Avoid allocating a CPU raycasting tree for very dense cockpit/rally meshes.
 const count=car.parts.body.children.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
 if(count>200000){el('vehicleAOStatus').textContent='Dense model · baked AO skipped';return;}
 try{await bakeBodyAO(car.parts.body,msg=>{el('loadText').textContent=msg;el('vehicleAOStatus').textContent=msg;});}catch(e){console.warn('Baked AO failed',e);}finally{el('vehicleAOStatus').textContent=baked?'Baked stage lighting and vehicle vertex AO':isForest&&northQuality.ao!=='off'?'Superseded by Pinevale World AO':'25% · 32 samples · radius 1.0 m';}}

el('vehicleLighting').onchange=e=>{
 lighting.setMode(e.target.value);showDynamicShadow();
 if(isForest)scene.traverse(o=>{if(o.isMesh&&o.layers.isEnabled(1))for(const m of [o.material].flat())setForestHeightFog(m,northQuality.atmosphere==='high');});
 car.setContact(lighting.mode!=='original');
 updateInspectionLight();
 graphics.resetAA();
 e.target.blur();
};
const renderProbe=createRenderProbe(renderer,scene);
renderer.renderProbe=renderProbe;
const depthToggle=el('gpuDepthPrepass'),multiDrawToggle=el('gpuMultiDraw');
const nativeMultiDraw=!nodeMaterials&&renderer.extensions.has('WEBGL_multi_draw');
depthToggle.disabled=nodeMaterials||!isForest||typeof graphics.setDepthPrepass!=='function';multiDrawToggle.disabled=!nativeMultiDraw||!district.multiDraw;
function gpuFeature(toggle,key,apply){
 let saved;try{saved=localStorage.getItem('nightshift-'+key);}catch{}
 toggle.checked=!toggle.disabled&&(params.get(key)??saved)==='on';
 const sync=()=>{apply(toggle.checked&&!toggle.disabled);graphics.resetAA();};
 toggle.onchange=()=>{try{localStorage.setItem('nightshift-'+key,toggle.checked?'on':'off');}catch{}sync();};sync();
}
let savedDepthMode;try{savedDepthMode=localStorage.getItem('nightshift-gpuDepthPrepass');}catch{}
const depthMode=params.get('gpuDepthPrepass')??savedDepthMode;
if(!depthToggle.disabled)depthToggle.value=depthMode==='on'||depthMode==='full'?'full':depthMode==='cover'?'cover':'off';
graphics.setDepthPrepass?.(depthToggle.value);
depthToggle.onchange=()=>{graphics.setDepthPrepass?.(depthToggle.value);try{localStorage.setItem('nightshift-gpuDepthPrepass',depthToggle.value);}catch{}};
gpuFeature(multiDrawToggle,'gpuMultiDraw',value=>district.multiDraw?.setEnabled(value));
el('gpuFeatureStatus').textContent=(nativeMultiDraw?'Native multi-draw available':'Native multi-draw unavailable')+' · Depth prepass: single-sample world targets';
const shadowRate=el('gpuShadowRate');shadowRate.disabled=nodeMaterials||typeof lighting.setShadowRate!=='function';
let savedShadowRate;try{savedShadowRate=localStorage.getItem('nightshift-gpuShadowRate');}catch{}
const requestedShadowRate=params.get('gpuShadowRate')??savedShadowRate;
if(!shadowRate.disabled&&['30','60'].includes(requestedShadowRate))shadowRate.value=requestedShadowRate;
lighting.setShadowRate?.(shadowRate.value);
shadowRate.onchange=()=>{lighting.setShadowRate?.(shadowRate.value);try{localStorage.setItem('nightshift-gpuShadowRate',shadowRate.value);}catch{}graphics.resetAA();};
const renderOptions=createRenderOptions(renderer,scene);
renderOptions.set('indexed',true);
renderOptions.set('frontFirst',true);
let rivalWheelBatches,northStatusAt=0,runtimeStatusAt=0;
function northwoodDiagnostics(){const g=graphics.info,t=district.treeStats,s=district.shadowStats;return {lighting:stageMode,crossBillboards:{...crossBillboards},bake:track.bake?.stats,volume:scene.userData.volumePreview?.stats,carReflections:carProbe?.stats,renderer:apiName,quality:district.forestQuality,aa:g.aa,worldAO:g.worldAO,worldAOAlgorithm:g.worldAOAlgorithm,worldAOActive:g.worldAOActive??g.worldAO!=='off',ssrActive:g.ssrActive??false,shadowMap:district.keyLight.shadow.mapSize.x,shadowEnabled:district.keyLight.castShadow,dynamicShadowResolution:lighting.shadowResolution,beautyTrees:t,scenery:district.sceneryStats,shadow:s,vehicleLOD:race?.entries.map(e=>({id:e.id,...(e.view?.updateLOD?.state??{body:'near',wheels:'near'})})),vehicleShadow:rivalWheelBatches?.stats};}
function renderScene(dt){
 district.beginRenderFrame();
 const debug=renderer.webgpuDebug;
 const run=(name,fn,gpuWork=false)=>{
  const pass=perf.enabled?()=>renderProbe.pass(name,fn,gpuWork):fn;
  return debug?debug.run(name,pass):pass();
 };
 let sceneRendered=false;
 try{
  car.updateGlows(camera);
  if(weatherSky.active)run('weather sky cache',()=>weatherSky.update(camera.position,dt),true);
  if(debug?.stage==='raw'){
   run('raw scene to canvas',()=>{
    renderer.setRenderTarget(null);renderer.autoClear=true;
    renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;
    camera.layers.mask=7;renderer.render(scene,camera);
   });
   sceneRendered=true;
   return;
  }
  if(!weatherSky.active)run('prepareSky',()=>district.prepareSky(renderer),true);
  run('vehicle LOD',()=>{for(const e of race.entries)if(e.view?.root.visible)e.view.updateLOD?.(camera.position);});
  const rivals=race.entries.slice(1).map(e=>e.view);
  if(isForest)run('forest / shadows',()=>district.updateForestFrame(car.root.position,dt,camera));
  if(track.bake)run('light streaming',()=>track.bake.update(camera.position.z,dt));
  if(carProbe&&useCarProbe())run('local car reflections',()=>carProbe.update(car.root.position,scene.background,false,weatherSky.reflection,dt),true);
  run('lighting',()=>{updateValeProbe(car.root.position.z);lighting.update(dt);});
  const draw=()=>graphics.render(dt);
  const passes=()=>renderOptions.passes(()=>{
   if(renderProbe.bypassBatch||!rivals.some(view=>view.root.visible))return draw();
   return (rivalWheelBatches??=createRivalWheelBatches(scene,nodeMaterials)).render(rivals,draw,camera,district.keyLight,graphics.temporalCars);
  });
  renderOptions.withGeometry(()=>{
   if(renderProbe.active)renderProbe.draw([car.root,...rivals.map(view=>view.root)],passes);
   else passes();
  });
  sceneRendered=true;
  if(isForest&&perf.visible&&performance.now()>runtimeStatusAt+500){
   runtimeStatusAt=performance.now();const stream=district.streaming,scenery=district.sceneryStats,bytes=(stream.rutUploadBytes??0)+(stream.terrainUploadBytes??0)+(scenery.grassUploadBytes??0);
   el('perfRuntime').textContent='Cull '+(stream.cullMs??0).toFixed(1)+' ms · terrain/grass '+(bytes/1024).toFixed(0)+' KiB · shadow '+(district.keyLight.castShadow?district.keyLight.shadow.mapSize.x+'²':'off');
  }
  if(isForest&&!el('settings-northwood').hidden&&!el('panel').hidden&&performance.now()>northStatusAt+500){northStatusAt=performance.now();const d=northwoodDiagnostics();el('northLive').textContent=d.renderer+' · '+d.aa+' · tree beauty '+Math.round((d.beautyTrees.triangles||0)/1000)+'k / '+Math.round((d.beautyTrees.budget||0)/1000)+'k tris · rock beauty '+Math.round((d.scenery.rockTriangles||0)/1000)+'k · grass '+Math.round((d.scenery.grassTriangles||0)/1000)+'k tris · shadow trees '+Math.round((d.shadow?.triangles||0)/1000)+'k + rocks '+Math.round((d.shadow?.rockTriangles||0)/1000)+'k tris · detail '+(d.shadow?.lodDistance??0)+' m · foreground '+(d.beautyTrees.foreground??0)+' · canopy-overlap '+(d.beautyTrees.occluded??0)+' · AO '+(baked?'baked':d.worldAOActive?d.worldAO:'off')+' · SSR '+(d.ssrActive?'active':'inactive');}
 }finally{
  if(sceneRendered)gpuUI.sceneRendered();
  if(debug&&++debug.frames===1)console.info('[GPU DEBUG] first frame', {stage:debug.stage,last:debug.last,camera:camera.position.toArray(),canvas:[renderer.domElement.width,renderer.domElement.height],render:{...renderer.info.render},graphics:graphics.info});
 }
}
function updateInspectionLight(){
 inspectLight.visible=camMode===3;
 inspectLight.intensity=camMode===3?(lighting.mode==='original'?2.3:1.35):0;
}
world.step();vehicle.reset();graphics.resize();window.addEventListener('resize',()=>graphics.resize());
const keys=new Set(),controlKeys=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','Space']);
const workerDiag=new WorkerDiagnostics();perf.onVisibility=()=>{
 workerDiag.reset();
 physicsClient?.diagnostics(capture.active?true:perf.visible?'hud':false);
};let cameraSent=0;
let camMode=0,camReady=false,focus=V(),last=performance.now(),acc=0,frames=0,fps=60,fpsAt=last,fallen=0,lightTick=0,camWeight=0,camHeight=0,camShake=0,camPhase=0;const chaseRig=new ChaseRig(),camAnchor=V(),lastCamCar=V();let camClearance=Infinity,cameraQuery=null;let race=null;let physicsTransition=false,userPaused=false,workerReady=false;let physicsClient=null,workerSnapshot=null,workerReceived=0,workerFrame=null,workerSettingsLast=null,terrainBlocked=false,cameraReply=null,cameraPending=false,cameraId=0;
const raceResetGate=createRaceResetGate({
 show(){el('loadText').textContent='Restarting the race…';el('loading').hidden=false;},
 hide(){el('loading').hidden=true;}
});
function resetView(){
 tireFX.reset();for(const e of race?.entries??[])resetBodyWeather((e.view||car).parts?.surfaceWeather);resetBodyWeather(car.parts?.surfaceWeather);weatherFX.reset();worldPrecipitation.reset();graphics.resetAA();
 camReady=false;chaseRig.reset();camWeight=camShake=fallen=acc=lightTick=0;
 cameraReply=null;cameraQuery=null;cameraPending=false;cameraId++;camClearance=Infinity;
 last=performance.now();
}
function reset(){
 if(physicsTransition||raceResetGate.pending)return;
 workerDiag.reset();clearControls();
 if(physicsClient){
  resetView();workerPlayback.clear();workerFrame=null;
  raceResetGate.begin(workerSnapshot?.epoch);
  physicsClient.reset();if(race.mode==='race')physicsClient.start();
 }else if(race.mode==='race'){
  race.reset();race.start();
 }else{
  race.repair();
  const pos=vehicle.body.translation();
  track.spawn=track.spawnAt(Number.isFinite(pos.z)?pos.z:4,pos.x);
  district.stream(track.spawn.z,track.spawn.x,true);
  world.step();vehicle.reset();resetView();
 }
}
el('resetCar').onclick=e=>{e.target.blur();reset();};
function setCamera(n){graphics.resetAA();cameraReply=null;cameraQuery=null;cameraPending=false;cameraId++;camClearance=Infinity;camMode=n;camWeight=0;camShake=0;updateInspectionLight();el('camera').value=String(n);camReady=false;chaseRig.reset();}
let scanCars;
function togglePanel(){el('panel').hidden=!el('panel').hidden;clearControls();if(!el('panel').hidden)scanCars?.();else document.activeElement?.blur();}
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('panel').hidden){e.preventDefault();togglePanel();}});
window.addEventListener('keydown',e=>{if(['INPUT','SELECT','BUTTON'].includes(e.target.tagName)&&e.target!==document.body)return;if(controlKeys.has(e.code)){keys.add(e.code);e.preventDefault();}if(e.repeat)return;if(e.code==='KeyR')reset();if(e.code==='KeyC')setCamera((camMode+1)%5);if(e.code==='KeyT')togglePanel();if(e.code==='KeyH')car.toggleLights();if(e.code==='KeyN')audio.next();if(e.code==='KeyB')audio.prev();if(e.code==='KeyP'){if(!audio.info.enabled)audio.unlock();else audio.toggleRadio();}if(e.code==='KeyM')audio.toggleMute();if(e.code==='KeyV'){graphics.cycleLook();el('look').value=String(graphics.lookIndex);}});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',clearControls);document.addEventListener('visibilitychange',()=>{clearControls();acc=0;last=performance.now();syncPhysicsPause();});
const touch=createTouchControls(el('touch')),localInput=createInputReceiver();
function clearControls(){keys.clear();touch.clear();localInput.clear();if(workerReady)physicsClient?.clearInput();}
function readInput(includeTaps=false){
 const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean),axis=pad?.axes[0]||0;
 const down=key=>keys.has(key)||touch.has(key,includeTaps);
 const steer=Number(keys.has('KeyA')||down('ArrowLeft'))-Number(keys.has('KeyD')||down('ArrowRight'));
 return {
  steer:steer||(Math.abs(axis)>.10?-axis:0),
  gas:Math.max(Number(keys.has('KeyW')||down('ArrowUp')),pad?.buttons[7]?.value||0),
  reverse:Math.max(Number(keys.has('KeyS')||down('ArrowDown')),pad?.buttons[6]?.value||0),
  hand:down('Space')||!!pad?.buttons[0]?.pressed
 };
}
const sliders=[['spring','Spring rate',15000,46000,500],['damper','Damping',1800,7000,100],['grip','Tire grip',.65,1.65,.025],['power','Engine output (%)',50,150,5],['steer','Steering lock',.32,.95,.01],['weightShift','Squat / weight transfer',0,1.5,.05],['launch','Launch punch',0,1.5,.05]];
for(const [k,name,min,max,step] of sliders){const label=document.createElement('label'),o=document.createElement('output'),input=document.createElement('input');label.textContent=name;label.append(o,input);input.type='range';input.min=min;input.max=max;input.step=step;input.value=k==='power'?100:vehicle.tune[k];o.value=input.value;input.dataset.param=k;input.addEventListener('input',()=>{vehicle.tune[k]=Number(input.value)*(k==='power'?defaults.power/100:1);o.value=input.value;});el('sliders').append(label);}
const weightTransfer=el('artificialWeightTransfer'),weightStrength=el('sliders').querySelector('[data-param="weightShift"]');
const tireModel=el('tireModel');
el('surfaceOverride').onchange=e=>{track.weather.override=e.target.value;e.target.blur();};
el('rain').oninput=e=>{track.weather.target=Number(e.target.value);};
function syncTireModel(){
 tireModel.value=vehicle.tune.tireModel;
 for(const entry of race?.entries||[])entry.vehicle.tune.tireModel=tireModel.value;
}
tireModel.onchange=()=>{vehicle.tune.tireModel=tireModel.value;syncTireModel();tireModel.blur();};
syncTireModel();
function syncWeightTransfer(){
 weightTransfer.checked=vehicle.tune.artificialWeightTransfer;
 weightStrength.disabled=!weightTransfer.checked;
 for(const entry of race?.entries||[])entry.vehicle.tune.artificialWeightTransfer=weightTransfer.checked;
}
weightTransfer.onchange=()=>{vehicle.tune.artificialWeightTransfer=weightTransfer.checked;syncWeightTransfer();weightTransfer.blur();};
syncWeightTransfer();
el('defaults').onclick=()=>{scale.value=scale.defaultValue;scale.oninput();Object.assign(vehicle.tune,defaults);for(const input of el('sliders').querySelectorAll('input')){input.value=input.dataset.param==='power'?100:defaults[input.dataset.param];input.previousElementSibling.value=input.value;}syncWeightTransfer();syncTireModel();};
const scale=el('damageScale');
scale.oninput=()=>{
 race.damage.setMultiplier(scale.valueAsNumber);
 el('damageAmount').value=scale.valueAsNumber.toFixed(2)+'×';
};
scale.onchange=()=>scale.blur();
el('vehicleDamage').onchange=e=>{
 race.damage.setMode(e.target.value);
 scale.disabled=race.damage.mode==='off';
 graphics.resetAA();
 e.target.blur();
};
el('raceMode').onchange=e=>{raceResetGate.cancel();workerDiag.reset();race.setMode(e.target.value);cameraReply=null;physicsClient?.mode(e.target.value);el('modeLabel').textContent=race.mode==='race'?(isVale?'STAGE RACE':'ELIMINATION'):'FREE DRIVE';camReady=false;chaseRig.reset();};el('style').onchange=e=>{graphics.setStyle(e.target.value);el('look').disabled=e.target.value==='0';if(e.target.value==='0')el('look').value='0';};el('look').onchange=e=>graphics.setLook(Number(e.target.value));el('camera').onchange=e=>setCamera(Number(e.target.value));el('settings').onclick=togglePanel;el('close').onclick=togglePanel;
const originalFilters=new WeakMap();
function updateFiltering(){
 const value=Number(el('anisotropy').value);
 function apply(tex){
  if(!tex?.isTexture)return;
  if(!originalFilters.has(tex))originalFilters.set(tex,tex.anisotropy);
  const target=value?Math.min(value,maxFilter):originalFilters.get(tex);
  if(tex.anisotropy!==target){tex.anisotropy=target;tex.needsUpdate=true;}
 }
 Object.values(ruralAssets).forEach(apply);
 for(const entry of race.entries){
  const parts=(entry.view||car).parts;
  for(const root of [parts.body,...parts.wheels])root.traverse(o=>{
   if(!o.isMesh)return;
   for(const m of Array.isArray(o.material)?o.material:[o.material]){
    apply(m.map);apply(m.normalMap);apply(m.bumpMap);apply(m.emissiveMap);
    apply(m.roughnessMap);apply(m.metalnessMap);apply(m.alphaMap);apply(m.aoMap);
   }
  });
 }
}
function classifyCars(){
 const roots=[car.root,...race.entries.slice(1).map(e=>e.view.root)];
 graphics.setVehicles(roots);
 lighting.setVehicles(roots);
 if(isForest)for(const root of roots)root.traverse(o=>{if(o.isMesh)for(const m of [o.material].flat())setForestHeightFog(m,northQuality.atmosphere==='high');});
 if(nodeMaterials)for(const root of roots)root.traverse(o=>{
  const ao=o.geometry?.getAttribute('bakedAO');
  if(ao?.normalized&&ao.array instanceof Uint8Array)o.geometry.setAttribute('bakedAO',new T.BufferAttribute(Float32Array.from(ao.array,x=>x/255),1));
 });
 renderOptions.bind(car.parts,race.entries.slice(1).map(e=>e.view.parts));
 updateFiltering();
}
const aaCars=el('aaCars'),aaWorld=el('aaWorld');
for(const select of [aaCars,aaWorld]){
 for(const {id,label,disabled} of graphics.aaOptions){
  const option=new Option(label+(disabled?' (unavailable)':''),id);
  option.disabled=!!disabled;select.add(option);
 }
 select.value=supportedAA(deviceDefaults.aaCars,graphics.aaOptions);
 select.onchange=()=>{
  graphics.setAA(aaCars.value,aaWorld.value);
  el('aaStatus').textContent='';
  select.blur();
 };
}
graphics.onAAFallback=()=>{
 aaCars.value=aaWorld.value='fxaa';
 el('aaStatus').textContent='Unsupported framebuffer. Switched to FXAA.';
};
const hdrMode=el('hdrMode'),graphicsStatus=el('graphicsStatus');
if(!graphics.supportsHDR)hdrMode.options[0].text='Auto · Unavailable';
hdrMode.onchange=()=>{
 if(!graphics.setHDR(hdrMode.value)){
  hdrMode.value=graphics.info.hdr?'auto':'off';
  graphicsStatus.textContent='Selected AA is unavailable in that HDR mode.';
 }else{
  graphicsStatus.textContent='';
  for(const select of [aaCars,aaWorld])for(const option of select.options)
   option.disabled=graphics.aaOptions.find(o=>o.id===option.value).disabled;
 }
 hdrMode.blur();
};
el('bloomMode').onchange=e=>{graphics.setBloom(e.target.value);e.target.blur();};
const resolutionMode=el('resolutionMode'),resolutionScale=el('resolutionScale');
resolutionMode.value=deviceDefaults.resolutionMode;resolutionScale.value=deviceDefaults.resolutionScale;
const sharpness=el('sharpness'),sharpnessKey='nightshift-sharpness'+(isForest?'-forest-v3':'');
if(mobileDevice)sharpness.value='0';else if(isForest)sharpness.value='.15';
try{sharpness.value=localStorage.getItem(sharpnessKey)??sharpness.value;}catch{}
sharpness.oninput=()=>graphics.setSharpness(Number(sharpness.value));
sharpness.onchange=()=>{try{localStorage.setItem(sharpnessKey,sharpness.value);}catch{}};
sharpness.oninput();
function showRenderResolution(){const {renderWidth:w,renderHeight:h,worldAO}=graphics.info;el('renderResolutionStatus').textContent=`Frame: ${w} × ${h} · ${(w/innerWidth).toFixed(2)}×`+(worldAO&&worldAO!=='off'?` · World AO: ${Math.max(1,Math.round(w/(worldAO==='high'?2:4)))} × ${Math.max(1,Math.round(h/(worldAO==='high'?2:4)))}`:graphics.supportsVehicleAO?' · Vehicle AO available':'');}
function applyRenderResolution(){graphics.setResolution(Number(resolutionScale.value),resolutionMode.value);showRenderResolution();try{localStorage.setItem('nightshift-resolution-v4',JSON.stringify({mode:resolutionMode.value,scale:resolutionScale.value}));}catch{}}
for(const select of [resolutionMode,resolutionScale])select.onchange=()=>{applyRenderResolution();select.blur();};
window.addEventListener('resize',showRenderResolution);
el('style').addEventListener('change',()=>queueMicrotask(showRenderResolution));
applyRenderResolution();
const maxFilter=Math.max(1,(nodeMaterials?renderer.getMaxAnisotropy():renderer.capabilities.getMaxAnisotropy()));
for(const option of el('anisotropy').options)option.disabled=Number(option.value)>maxFilter;
el('anisotropy').value=String(deviceDefaults.anisotropy==='0'?0:Math.min(16,[1,2,4,8,16].filter(n=>n<=maxFilter).at(-1)||1));
el('anisotropy').onchange=e=>{updateFiltering();e.target.blur();};
el('grassDistance').oninput=e=>{
 const m=e.target.valueAsNumber;
 el('grassValue').value=m?m+' m':'Off';
 district.setGrassDistance(m);
};
function updateTrees(){
 const distance=el('treeDistance').valueAsNumber,lod=el('treeLOD').valueAsNumber;
 el('treeValue').value=distance?distance+' m':'Off';el('treeLODValue').value=lod+' m';
 district.setTrees({distance,lod,mode:el('treeMode').value});
}
for(const id of ['treeDistance','treeLOD','treeMode'])el(id).addEventListener('input',updateTrees);
updateTrees();
el('style').onchange({target:el('style')});showRenderResolution();
graphics.setAA(aaCars.value,aaWorld.value);
if(!isForest&&!mobileDevice&&aaCars.value!=='msaa4')el('aaStatus').textContent='MSAA 4× unavailable. Using FXAA.';
document.addEventListener('visibilitychange',()=>graphics.resetAA());
for(let i=0;i<4;i++)el('wheels').appendChild(document.createElement('i'));
let lensMap=null;
const weatherFX=createWeatherEffects(el('stage'),track.weather,(canvas,enabled)=>{
 if(enabled){
  if(!lensMap){lensMap=new T.CanvasTexture(canvas);lensMap.colorSpace=T.NoColorSpace;lensMap.flipY=false;lensMap.minFilter=lensMap.magFilter=T.LinearFilter;lensMap.generateMipmaps=false;}
  lensMap.needsUpdate=true;
 }
 graphics.setLensMap(lensMap,enabled);
});
const worldPrecipitation=createWorldPrecipitation(scene,track.air,{nodeMaterials,renderer,track,keyLight:district.keyLight,getSkyProfile:()=>weatherSky?.reflection?.profile,getVehicle:()=>car});
const lensFlow=V(),lensRight=V();
function syncWeather(){
 const mode=precipitationMode(el('weather').value),amount=+el('weatherIntensity').value,show=el('precipitation').checked;
 const density=+el('precipitationDensity').value,beads=+el('lensDensity').value;
 el('weatherIntensityValue').textContent=Math.round(amount*100)+'%';
 el('precipitationDensityValue').textContent=density.toFixed(1)+'×';
 el('lensDensityValue').textContent=beads.toFixed(2).replace(/0$/,'')+'×';
 weatherFX.set(mode,amount,show,el('weatherGround').checked,el('lensDrops').checked,el('lensRefraction').checked,beads);
 worldPrecipitation.set(mode,amount,isForest?density*.80:density,show,el('weatherGround').checked);
 car.setRivalLights(mode!=='off'||skyTime.value!=='day');
 if(isForest&&district.forestEnvironment){const probe=district.setForestQuality(effectiveForestQuality(),mode);if(probe&&!weatherSky.active)lighting.setEnvironment(probe);lastProbe=null;updateValeProbe(car.root.position.z);}
 void syncSky();graphics.resetAA();
}
function syncWind(){
 const direction=+el('windDirection').value,speed=+el('windSpeed').value,gust=+el('windGust').value;
 track.air.configure({enabled:el('airEnabled').checked,speed,direction,gust,slipstream:el('slipstream').checked});
 const axis={0:' (+Z)',90:' (+X)',180:' (−Z)',270:' (−X)',360:' (+Z)'};
 el('windDirectionValue').textContent=direction+'°'+(axis[direction]??'');
 el('windSpeedValue').textContent=speed+' m/s';el('windGustValue').textContent=gust+' m/s';
 for(const id of ['windSpeed','windDirection','windGust','slipstream'])el(id).disabled=!el('airEnabled').checked;
}
for(const id of ['weather','weatherIntensity','precipitation','precipitationDensity','weatherGround','lensDrops','lensRefraction','lensDensity'])el(id).oninput=syncWeather;
for(const id of ['airEnabled','windSpeed','windDirection','windGust','slipstream'])el(id).oninput=syncWind;
syncWeather();syncWind();
for(const id of ['weather','weatherIntensity'])el(id).addEventListener('change',saveSkyWeather);
skyTime.onchange=()=>{
 saveSkyWeather();
 if(baked&&skyTime.value!=='day'){
  const url=new URL(location.href);url.searchParams.set('lighting','dynamic');url.searchParams.set('mode',el('raceMode').value);
  try{localStorage.setItem('pinevale-light','dynamic');}catch{}location.assign(url.href);return;
 }
 syncWeather();
};
for(const id of ['skyQuality','skyResolution'])el(id).onchange=()=>{void syncSky();graphics.resetAA();};
function prepareAir(frame){
 track.air.prepare(physicsClient?(workerSnapshot?.simTime??0):simulation.time,frame.entries);
}
function updatePrecipitation(dt,state){
 worldPrecipitation.update(dt,camera);
 track.air.sample(camera.position.x,camera.position.y,camera.position.z,lensFlow);
 lensFlow.sub(state.velocity??vehicle.body.linvel());
 lensRight.set(1,0,0).applyQuaternion(camera.quaternion);
 weatherFX.update(dt,state.speed,lensFlow.dot(lensRight));
}
const tireFX=createTireEffects(scene,track,vehicle,renderer,nodeMaterials,{textures:ruralAssets,keyLight:district.keyLight});
function syncParticles(){const quality=el('particleQuality').value;tireFX.setQuality(quality);worldPrecipitation.setQuality(quality);el('particleStatus').textContent=tireFX.capacity+' wheel VFX max · '+tireFX.solidCapacity+' solid pieces · '+(['high','ultra'].includes(quality)?'rain refraction':'lightweight weather');}
el('particleQuality').onchange=syncParticles;syncParticles();
function syncBodyWeather(){
 const enabled=el('bodyWeather').checked;
 for(const e of race?.entries??[])if((e.view||car).parts?.surfaceWeather)(e.view||car).parts.surfaceWeather.amount.w=enabled?1:0;
}
el('bodyWeather').onchange=syncBodyWeather;
function updateBodyWeather(dt,entries){
 const rain=precipitationMode(el('weather').value)==='rain'?+el('weatherIntensity').value:0,enabled=el('bodyWeather').checked;
 for(const e of entries){if(e.id&&(!e.active||race.mode!=='race'))continue;
  const view=e.id?race.entries[e.id].view:car;
  stepBodyWeather(view.parts?.surfaceWeather,dt,e.vehicle,track,rain,enabled);
 }
}
tireFX.setLightSources(()=>[car,...(race?.entries??[]).filter(e=>e.id&&e.active).map(e=>e.view)]);
const audio=createGameAudio({title:el('radioTitle'),artist:el('radioArtist'),index:el('radioIndex'),play:el('radioPlay'),prev:el('radioPrev'),next:el('radioNext'),mute:el('audioMute'),status:el('radioStatus'),sfx:el('sfxVolume'),music:el('radioVolume')});
// Browser autoplay policies require a real user gesture. Never block startup.
const unlockSound=e=>{if(e.type==='keydown'&&!['KeyW','ArrowUp','KeyA','KeyD','KeyS','Space'].includes(e.code))return;if(e.target?.closest?.('#radioHUD'))return;if(!audio.info.enabled)audio.unlock();};window.addEventListener('pointerdown',unlockSound,{passive:true});window.addEventListener('keydown',unlockSound);
function cameraStep(dt,pose,state=vehicle){
 const p=pose.p,f=V(0,0,1).applyQuaternion(pose.q);f.y=0;f.normalize();if(f.lengthSq()<.1)f.set(0,0,1);
 const velocity=state.velocity??vehicle.body.linvel(),v=V(velocity.x,0,velocity.z),speed=v.length(),bodyYaw=Math.atan2(f.x,f.z),courseYaw=speed>1?Math.atan2(v.x,v.z):bodyYaw;
 let desired,look;
 if(camMode===3){inspectLight.position.copy(p).add(V(5,8,7).applyQuaternion(pose.q));inspectLight.target.position.copy(p);desired=p.clone().add(V(5.5,2.4,6.3).applyQuaternion(pose.q));look=p.clone().add(V(0,.35,0));}
 else if(camMode===2){desired=p.clone().add(V(0,.61,2.05).applyQuaternion(pose.q));look=desired.clone().addScaledVector(f,17);look.y+=.15;}
 else{
  const high=camMode===1,close=camMode===4;if(!camReady){chaseRig.reset();camAnchor.copy(p);camHeight=p.y;camShake=0;lastCamCar.copy(p);}
  else{
   // Translate the orbit with the car before damping its relative offset.
   // Two world-space follow springs used to add metres of lag at high speed.
   const dx=p.x-lastCamCar.x,dz=p.z-lastCamCar.z;
   camera.position.x+=dx;camera.position.z+=dz;focus.x+=dx;focus.z+=dz;
  }
  lastCamCar.copy(p);
  const yaw=chaseRig.step(dt,bodyYaw,courseYaw,speed,v.dot(f)>0),dir=V(Math.sin(yaw),0,Math.cos(yaw)),right=V(dir.z,0,-dir.x);
  // Follow translation separately from the orbit. A fixed world-up keeps the
  // horizon stable. Aim predominantly at the vehicle, not its rapidly turning nose.
  camAnchor.copy(p);camHeight=T.MathUtils.lerp(camHeight,p.y,1-Math.exp(-dt*4.4));
  camWeight=T.MathUtils.lerp(camWeight,T.MathUtils.clamp((state.longitudinalAccel||0)*.035,-.12,.18),1-Math.exp(-dt*4.5));
  desired=V(camAnchor.x,camHeight,camAnchor.z).addScaledVector(dir,-(high?9.8:7.25)-Math.min(speed*.006,.25)-camWeight);
  desired.y+=high?6.5:2.65;
  const ahead=dir.clone();if(speed>2&&v.dot(f)>0)ahead.lerp(v.clone().normalize(),.20).normalize();
  look=p.clone().addScaledVector(ahead,high?3.5:3.0);look.y+=high?.55:.85;
  if(close){
   // Lower chase framing with the same acceleration and speed response.
   // Keep the whole bumper visible on narrow screens.
   const half=vehicle.originalBodyExtent;
   const gap=Math.max(3.65,half.x/(.40*camera.aspect));
   const distance=half.z+gap+Math.min(speed*.006,.25)+camWeight;
   desired.set(camAnchor.x,camHeight,camAnchor.z).addScaledVector(dir,-distance);
   desired.y+=2.05+.16*(gap-3.65);
   look.copy(p).addScaledVector(ahead,4.3);
   look.y=desired.y-.17*(distance+4.3);
  }
  // Only substantial impacts shake the view; ordinary suspension travel is visible
  // on the car itself, not as constant screen shake.
  camShake=Math.max(camShake*Math.exp(-dt*10),Math.max(0,(state.impact||0)-.30)*.55);camPhase+=dt*24;
  desired.y+=Math.sin(camPhase)*camShake*.09;desired.addScaledVector(right,Math.sin(camPhase*.73)*camShake*.04);
  const pivot=p.clone().add(V(0,.7,0)),rayDir=desired.clone().sub(pivot),len=rayDir.length();rayDir.normalize();
  let toi;
  if(diagnosticOptions.noCameraRay){toi=null;}
  else if(physicsClient){
   const now=performance.now();
   if(!cameraPending&&now-cameraSent>=22){
    cameraPending=true;cameraSent=now;cameraRequestTick=workerSnapshot?.tick??null;
    cameraQuery={origin:pivot.clone(),direction:rayDir.clone(),length:len};
    physicsClient.camera(++cameraId,{origin:{x:pivot.x,y:pivot.y,z:pivot.z},direction:{x:rayDir.x,y:rayDir.y,z:rayDir.z},length:len});
   }
   const reply=cameraReply;
   if(reply&&now-reply.received<100&&reply.origin.distanceToSquared(pivot)<2.25&&reply.direction.dot(rayDir)>.98&&Math.abs(reply.length-len)<.75)toi=reply.distance;
  }else{const hit=world.castRay(new R.Ray(pivot,rayDir),len,true,undefined,undefined,undefined,vehicle.body);toi=hit?(hit.timeOfImpact??hit.toi):null;}
  const limit=toi!=null&&toi<len?Math.max(.7,toi-.36):len;
  if(!Number.isFinite(camClearance)||!camReady||limit<camClearance)camClearance=limit;
  else camClearance=T.MathUtils.lerp(camClearance,limit,1-Math.exp(-dt*9));
  if(camClearance<len)desired.copy(pivot).addScaledVector(rayDir,camClearance);
 }
 const blend=1-Math.exp(-dt*(camMode===2?18:8));if(!camReady){camera.position.copy(desired);focus.copy(look);camReady=true;}else{camera.position.lerp(desired,blend);focus.lerp(look,1-Math.exp(-dt*8));}
 camera.lookAt(focus);const fov=(camMode===4?59:camMode===1?61:62)+Math.min(2.4,speed*.065);camera.fov=T.MathUtils.lerp(camera.fov,fov,1-Math.exp(-dt*3));camera.updateProjectionMatrix();car.root.visible=true;
 graphics.setSpeedEffect(speed,camMode===0||camMode===1||camMode===4);
 graphics.setFocus(camMode===2?p.clone().addScaledVector(f,17):p.clone().add(V(0,.35,0)),dt);
}
let lastHUD=-Infinity;
const wheelColors={lost:[251/255,69/255,53/255],worn:[1,205/255,88/255],contact:[235/255,139/255,80/255],air:[92/255,76/255,72/255]};
const hudWheels=Array.from({length:4},()=>({load:0,color:wheelColors.air}));
const valeDistanceNode=el('valeDistance');
const hudText=(node,value)=>{value=String(value);if(node.textContent!==value)node.textContent=value;};
function hud(now,pose,vehicleState=vehicle){
 // Keep FPS accounting at frame rate and limit telemetry DOM updates.
 frames++;if(now-fpsAt>500){fps=Math.round(frames*1000/(now-fpsAt));frames=0;fpsAt=now;}
 if(now-lastHUD<1000/30)return;
 lastHUD=now;
 if(isVale){
  const node=valeDistanceNode,left=track.length-track.distanceAt(pose.p.z);
  if(node.hidden)node.hidden=false;
  hudText(node,left<.01?'FINISH  /  8.22 KM':(left<1000?Math.ceil(left)+' M':(left/1000).toFixed(2)+' KM')+' TO FINISH');
 }
 const vehicle=vehicleState;
 const speed=String(Math.round(vehicle.speed||0)).padStart(3,'0'),gear=vehicle.gear<0?'R':vehicle.gear,surface=track.surface(pose.p.x,pose.p.z).name;
 const rpm=T.MathUtils.clamp(vehicle.rpm/7400,0,1);
 let contacts=0,lost=0;
 for(let i=0;i<vehicle.wheels.length;i++){
  const w=vehicle.wheels[i],out=hudWheels[i];
  if(w.detached)lost++;
  if(w.contact)contacts++;
  out.load=Math.round(T.MathUtils.clamp(w.load/5000,.13,1)*100)/100;
  out.color=w.detached?wheelColors.lost:w.wear>.45?wheelColors.worn:w.contact?wheelColors.contact:wheelColors.air;
 }
 const status=(perf.visible||lost?'':fps+' FPS  /  ')+contacts+' CONTACTS'+(lost?' / '+lost+' LOST':'');
 gpuUI.updateTelemetry({speed,gear,surface,rpm:Math.round(rpm*1000)/1000,status,wheels:hudWheels});
}


const profiler=createProfiler();
const capture=createDiagnosticCapture(),captureDiag=new WorkerDiagnostics();let startedAt;
const diagnosticOptions={};let stageTimes=null,stageAt=0,cameraRequestTick=null,cameraResultTick=null,longTaskObserver=null;
function markStage(name){if(stageTimes){const now=performance.now();stageTimes[name]=now-stageAt;stageAt=now;}}

const pacer=createFramePacer(renderer);
const burstPacer=createBurstPacer(gameFrame),pacingControl=el('framePacing'),pacingKey='nightshift-webgl-pacing-v1';
if(nodeMaterials)pacingControl.parentElement.style.display='none';
try{pacingControl.checked=localStorage.getItem(pacingKey)!=='off';}catch{}
pacingControl.onchange=()=>{
 burstPacer.reset();
 try{localStorage.setItem(pacingKey,pacingControl.checked?'auto':'off');}catch{}
};
const pacingEnabled=()=>!nodeMaterials&&pacingControl.checked&&!diagnosticOptions.noRender;
document.addEventListener('visibilitychange',burstPacer.reset);
let renderFrameId=0,reviewPaused=false;
function loop(now){
 requestAnimationFrame(loop);
 if(pacingEnabled()&&!reviewPaused&&!userPaused&&!physicsTransition&&!document.hidden)burstPacer.frame(now);
 else{burstPacer.reset();gameFrame(now,now);}
}
function gameFrame(now,rafTime){
 if(reviewPaused||physicsPaused({hidden:document.hidden,paused:userPaused,transition:physicsTransition})){
  profiler.invalidate('Simulation paused or transitioning');
  last=now;acc=0;
  if(!document.hidden&&gpuUI.needsSceneRender())renderScene(0);
  return;
 }
 if(pacer&&!diagnosticOptions.noRender&&!pacer.ready())return;
 const profileStart=profiler.active||perf.enabled?performance.now():0;
 stageTimes=perf.enabled?{}:null;stageAt=profileStart;
 const elapsed=Math.max(0,(now-last)/1000),dt=Math.min(.10,elapsed);
 last=now;acc+=dt;
 const input=readInput();markStage("input");
 let applied=input,steps=0,tap=null;
 if(touch.hasTaps){
  const sampled=readInput(true);
  tap={};
  for(const key of Object.keys(input))if(sampled[key]!==input[key])tap[key]=sampled[key];
 }
 if(physicsClient){
  if(settingsChanged()){workerSettingsLast=workerSettings();physicsClient.settings(workerSettingsLast);}
  physicsClient.input(input,tap);
  touch.sampled();
  acc=0;
 }else while(acc>=STEP&&steps++<12){
  if(steps===1){localInput.receive({input,tap});touch.sampled();}
  const command=localInput.step().input;
  applied=simulation.step(command,perf.enabled?perf.physics:null);
  acc-=STEP;
 }
 if(physicsClient&&raceResetGate.awaitingEpoch)return;
 markStage("physicsDispatchOrStep");if(steps>=12)acc=0;const playback=physicsClient?workerPlayback.sample(terrainBlocked?0:dt):null,frame=readPresentation(playback),state=frame.player,alpha=physicsClient?(playback?.alpha??1):diagnosticOptions.rawSingle?1:acc/STEP,pose=state.pose(alpha);if(physicsClient&&perf.visible)workerDiag.frame(workerSnapshot.tick,alpha,performance.timeOrigin+performance.now()-workerSnapshot.diagnostic?.sent);if(physicsClient&&capture.active)captureDiag.frame(workerSnapshot.tick,alpha,performance.timeOrigin+performance.now()-workerSnapshot.diagnostic?.sent);if(physicsClient)applied=frame.entries[0].input;const up=V(0,1,0).applyQuaternion(pose.q);if(up.y<.22||pose.p.y<track.height(pose.p.x,pose.p.z)-4)fallen+=dt;else fallen=0;if(fallen>2&&race.mode==='free'){reset();return;}
 markStage('presentation');
 car.update(pose,applied,state);markStage('car');
 if(!diagnosticOptions.fixedCamera)cameraStep(dt,pose,state);
 markStage('camera');
 race.update(dt,alpha,frame);markStage('race');
 if(!diagnosticOptions.noAudio)audio.update(camera,state,frame.race.mode==='race'?frame.entries:[]);
 markStage('audio');
 if(!diagnosticOptions.noEffects){
  prepareAir(frame);updateBodyWeather(dt,frame.entries);markStage('weather');
  tireFX.update(dt,frame.race.mode==='race'?frame.entries.filter(e=>e.id&&e.active).map(e=>e.vehicle):[],state);
  markStage('tires');
  updatePrecipitation(dt,state);
 }
 markStage('precipitation');
 if(!diagnosticOptions.noStreaming)district.updateStreaming(frame.race.mode==='race'?frame.race.streamFocus:pose.p,state.velocity,pose.p);
 markStage('streaming');
 lightTick+=dt;if(lightTick>.1){district.updateLights(pose.p,race.mode!=='race');lightTick=0;}
 hud(now,pose,state);markStage('lightsHud');
 const frameId=++renderFrameId;
 const rendered=diagnosticOptions.noRender?null:perf.render(renderScene,dt);
 if(pacer&&!diagnosticOptions.noRender)pacer.submitted();
 markStage('render');
 const cpuMs=stageTimes?stageAt-profileStart:profiler.active?performance.now()-profileStart:0;
 if(profiler.active)profiler.frame(now,cpuMs,workerReady?'worker':'single');
 if(!stageTimes)return;
 const detail=perf.finish(now,stageTimes,rendered,physicsClient?workerDiag:null);
 if(capture.active){
  if(rendered?.gpuMs!=null)capture.record('gpu',rendered.gpuMs);
  const {cullMs,sceneryMs,treesMs,terrainMs,terrainUploadBytes,rutUploadBytes,pending,loaded,workerTiles}=district.streaming;
  const stream={cullMs,sceneryMs,treesMs,terrainMs,terrainUploadBytes,rutUploadBytes,pending,loaded,workerTiles,grassUploadBytes:district.sceneryStats?.grassUploadBytes};
  capture.record('frames',{frameId,time:now,rafTime,adaptivePacing:pacingEnabled(),callbackStart:profileStart,stages:stageTimes,...detail,stream,queue:pacer?.snapshot(),
   cameraRequestTick,cameraResultTick,frameRequest:workerSnapshot?.diagnostic?.frameRequest??null,accumulatorMs:acc*1000,
   cpuMs,tick:profileTick(),alpha,position:pose.p.toArray(),rotation:pose.q.toArray(),camera:camera.position.toArray(),
   cameraRotation:camera.quaternion.toArray(),physicalSpeed:state.speed/3.6,input:{...applied},phase:frame.race.phase});
 }
}
const bundled=[impalaFbx(),impalaAtlas()];el('loadText').textContent='Loading 1979 Chevrolet Impala…';await car.loadModel(bundled,null,true);await bakeCar();vehicle.reset();el('modelStatus').textContent='1979 Chevrolet Impala / Civil 1024²';
const reviewMode=new URLSearchParams(location.search).has('review');
race=createRace({world,track,scene,player:vehicle,car,district,nodeMaterials,onMap:data=>gpuUI.updateMinimap(data),initialFree:reviewMode||new URLSearchParams(location.search).get('mode')==='free',onImpact:event=>{tireFX.impact(event);audio.impact(event);},onReset:resetView,onMode:mode=>{graphics.resetAA();el('modeLabel').textContent=mode==='race'?(isVale?'STAGE RACE':'ELIMINATION'):'FREE DRIVE';},ui:{root:el('raceHUD'),count:el('raceCount'),speed:el('zoneSpeed'),margin:el('zoneMargin'),phase:el('racePhase'),message:el('raceMessage'),start:el('raceStart'),feed:el('raceFeed'),map:el('raceMap')}});syncWeightTransfer();syncTireModel();el('raceMode').value=race.mode;el('modeLabel').textContent=race.mode==='race'?(isVale?'STAGE RACE':'ELIMINATION'):'FREE DRIVE';
const simulation=new Simulation({world,track,race});
const presentation=createPresentationState(),workerPlayback=createWorkerPlayback(STEP,{delay:5,adaptive:true});let snapshotBuffer;
function readPresentation(playback){if(physicsClient&&workerSnapshot){const snapshot=playback?.b??workerSnapshot;workerFrame=presentation.read(snapshot,playback?.a??snapshot,playback?.prediction??0);track.weather.wetness=snapshot.wetness;district.setRacers(workerFrame.entries);return workerFrame;}let snapshot;try{snapshot=simulation.snapshot(snapshotBuffer);}catch(e){if(!(e instanceof RangeError)||e.message!=='Snapshot buffer size mismatch')throw e;snapshot=simulation.snapshot();}snapshotBuffer=snapshot.buffer;return presentation.read(snapshot);}
district.setRacers(race.entries);
classifyCars();
lighting.setMode(el('vehicleLighting').value);showDynamicShadow();car.setContact(lighting.mode!=='original');
// Presets affect rendering only. Persist independently for mobile and PC.
const presetSelect=el('graphicsPreset'),profileKey='nightshift-graphics-v1-'+(mobileDevice?'mobile':'pc')+(isForest?'-forest-v3':'');
let settingPreset=false;
function setPreset(name,custom=null){
 if(name==='custom'&&!custom)return;
 settingPreset=true;
 try{
  const values=custom?{skyQuality:deviceDefaults.skyQuality,skyResolution:deviceDefaults.skyResolution,...custom}:mapPreset(name,mobileDevice);
  const order=['hdrMode',...Object.keys(values).filter(id=>id!=='hdrMode'&&id!=='aaCars'&&id!=='aaWorld'),'aaCars','aaWorld'];
  for(const id of order){
   const input=el(id);if(!input||!Object.hasOwn(values,id))continue;
   let value=values[id];
   if(id==='aaCars'||id==='aaWorld')value=supportedAA(value,graphics.aaOptions);
   if(id==='anisotropy'&&Number(value)>maxFilter)value=String([1,2,4,8,16].filter(x=>x<=maxFilter).at(-1)||1);
   if(input.type==='checkbox')input.checked=!!value;
   else if(input.tagName==='SELECT'&&![...input.options].some(o=>o.value===String(value)&&!o.disabled))continue;
   else input.value=value;
  }
  // All controls now reflect the same preset; apply at most one expensive AA/size update.
  hdrMode.onchange();for(const id of ['aaCars','aaWorld'])el(id).value=supportedAA(values[id]??el(id).value,graphics.aaOptions);
  aaCars.onchange();if(values.aaCars==='msaa4'&&aaCars.value!=='msaa4')el('aaStatus').textContent='MSAA 4× unavailable. Using '+aaCars.value.toUpperCase()+'.';
  applyRenderResolution();updateFiltering();updateTrees();el('grassDistance').oninput({target:el('grassDistance')});updateAO();
  el('vehicleLighting').onchange({target:el('vehicleLighting')});el('bloomMode').onchange({target:el('bloomMode')});
  syncParticles();syncWeather();syncBodyWeather();presetSelect.value=name;graphics.resetAA();
 }finally{settingPreset=false;}
}
const managed=Object.keys(deviceDefaults);
function saveProfile(){
 if(settingPreset)return;
 const values=Object.fromEntries(managed.map(id=>[id,el(id).type==='checkbox'?el(id).checked:el(id).value]));
 try{localStorage.setItem(profileKey,JSON.stringify({name:presetSelect.value,values}));}catch{}
}
presetSelect.onchange=()=>{setPreset(presetSelect.value);saveProfile();presetSelect.blur();};
for(const id of managed)el(id).addEventListener('change',()=>{if(!settingPreset){presetSelect.value='custom';saveProfile();}});
try{const saved=JSON.parse(localStorage.getItem(profileKey)||'null');if(saved&&['auto','ultralow','medium','high','ultra','custom'].includes(saved.name))setPreset(saved.name,saved.name==='custom'?saved.values:null);else setPreset('auto');}catch{setPreset('auto');}
skyReady=true;el('loadText').textContent='Loading sky HDR textures…';await syncSky();
race.damage.setMode(el('vehicleDamage').value);
scale.disabled=race.damage.mode==='off';
scale.oninput();
scanCars=setupGarage(bundled,async (files,modelId)=>{
 if(physicsTransition)throw new Error('Physics transition in progress');
 const restartWorker=!!physicsClient;setTransition(true);clearControls();if(restartWorker)stopWorker();
 try{
  const result=await car.loadModel(files,old=>{race.damage.repair(vehicle);lighting.releaseModel(old);},files===bundled,modelId);
  await bakeCar();classifyCars();syncBodyWeather();
  // A garage swap changes wheel radius, suspension and centre of mass.
  // Align the replacement with the road before showing it (worker restart
  // already resets the grid with the new geometry).
  if(!restartWorker){
   if(race.mode==='race')race.reset();
   else{const p=vehicle.body.translation();track.spawn=track.spawnAt(p.z,p.x);district.stream(track.spawn.z,track.spawn.x,true);world.step();vehicle.reset();resetView();}
  }
  car.update(vehicle.pose(1),race.entries[0].input);graphics.resetAA();
  return result;
 }finally{
  try{if(restartWorker)await startWorker();}
  finally{setTransition(false);}
 }
});
district.updateLights(vehicle.current.p);window.nightshift={mapId,vehicle,track,world,renderer,car,district,tireFX,weatherFX,worldPrecipitation,air:track.air,audio,camera,graphics,gpuUI,chaseRig,race,readInput,steeringLimit,lighting,sceneHDR,weatherSky,renderOptions,mobileDevice,build:'pinevale-geometry1',northwoodDiagnostics,get northQuality(){return {...northQuality};}};// Deterministic browser-only review harness, enabled by ?review=1.
if(new URLSearchParams(location.search).has('review'))window.nightshift.review={
 readValeProbe(index){return localProbe?.read?.(index);},
 snapshot(){return simulation.snapshot();},
 pause(){burstPacer.reset();reviewPaused=true;clearControls();},
 resume(){reviewPaused=false;last=performance.now();acc=0;},
 reset(z=4){resetBodyWeather(car.parts.surfaceWeather);race.setMode('free');el('raceMode').value='free';track.spawn=track.spawnAt(z);district.stream(z,track.spawn.x);world.step();vehicle.reset();camReady=false;chaseRig.reset();camWeight=0;camShake=0;},
 setSpeed(kmh){const q=vehicle.body.rotation(),f=V(0,0,1).applyQuaternion(q);f.y=0;f.normalize();vehicle.body.setLinvel(f.multiplyScalar(kmh/3.6),true);},
 advance(n,input={}){const command={gas:0,reverse:0,steer:0,hand:false,...input};let maxViewRate=0,maxOrbitRate=0;for(let i=0;i<n;i++){simulation.step(command);if(i%2===1){updateBodyWeather(STEP*2,race.entries);const before=camera.quaternion.clone();const ready=camReady;cameraStep(STEP*2,vehicle.pose(1));if(ready)maxViewRate=Math.max(maxViewRate,before.angleTo(camera.quaternion)/(STEP*2));maxOrbitRate=Math.max(maxOrbitRate,Math.abs(chaseRig.rate));}}
  const pose=vehicle.pose(1);car.update(pose,command);race.update(STEP,1);district.updateLights(pose.p);hud(performance.now(),pose);renderScene(STEP*2);return {maxViewRate,maxOrbitRate,speed:vehicle.speed,position:pose.p.toArray(),quaternion:pose.q.toArray(),camera:camera.position.toArray()};},
 raceAdvance(n,input={}){let command={gas:0,reverse:0,steer:0,hand:false,...input};for(let i=0;i<n;i++){if(input.auto)command=race.reviewPilot(STEP);simulation.step(command);if(i%4===0){updateBodyWeather(STEP*4,race.entries);tireFX.update(STEP*4,race.entries.filter(e=>e.id&&e.active).map(e=>e.vehicle));}if(i%12===0){const p=vehicle.body.translation();district.updateStreaming(race.mode==='race'?race.streamFocus:p,vehicle.body.linvel());}if(i%4===3)cameraStep(STEP*4,vehicle.pose(1));}const pose=vehicle.pose(1);car.update(pose,command);race.update(.12,1);cameraStep(STEP,pose);district.updateLights(pose.p,false);hud(performance.now(),pose);renderScene(STEP*2);return race.state;},
 // Run from a fresh page for each comparison. No rendering or camera work in timed sections.
 benchmark(n=1200,input={gas:1},sampleEvery=120){
  if(!reviewPaused)throw new Error('Pause review before benchmarking');
  if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(sampleEvery)||sampleEvery<1)throw new RangeError('Invalid sample count');
  const profile=new PhysicsTimes(),samples=[],command={gas:0,reverse:0,steer:0,hand:false,...input};
  for(let i=0;i<n;i++){
   simulation.step(input.auto?race.reviewPilot(STEP):command,profile);
   if(i%12===0){const p=vehicle.body.translation();district.updateStreaming(race.mode==='race'?race.streamFocus:p,vehicle.body.linvel());}
   if((i+1)%sampleEvery===0||i===n-1)samples.push({step:i+1,state:race.state,vehicles:race.entries.map(({id,vehicle:v})=>({id,q:v.body.rotation(),velocity:v.body.linvel(),angular:v.body.angvel(),wheels:v.wheels.map(w=>({omega:w.omega,length:w.length,slip:w.slip,load:w.load,detached:!!w.detached}))}))});
  }
  return {timing:profile.snapshot(),samples};
 },
 cameraMode(n){setCamera(n);},render(){renderScene(STEP*2);}
};
function workerSettings(){return {air:track.air.config,tunes:race.entries.map(e=>({...e.vehicle.tune})),weather:{cover:track.weather.cover,target:track.weather.target,override:track.weather.override},damageMode:race.damage.mode,damageMultiplier:race.damage.multiplier};}
function settingsChanged(){
 const old=workerSettingsLast,air=track.air.config;
 if(!old||!old.air||Object.keys(air).some(k=>air[k]!==old.air[k])||old.damageMode!==race.damage.mode||old.damageMultiplier!==race.damage.multiplier||
    old.weather.cover!==track.weather.cover||old.weather.target!==track.weather.target||old.weather.override!==track.weather.override)return true;
 for(let i=0;i<race.entries.length;i++){
  const tune=race.entries[i].vehicle.tune;
  for(const key in tune)if(tune[key]!==old.tunes[i][key])return true;
 }
 return false;
}
function stopWorker(){raceResetGate.cancel();terrainBlocked=false;district.disconnectPhysics();workerDiag.reset();workerReady=false;physicsClient?.dispose();physicsClient=null;workerSnapshot=null;workerPlayback.clear();workerFrame=null;cameraPending=false;cameraReply=null;race.damage.clearPresentation();district.setRacers(race.entries);race.setMode(race.mode);if(race.mode==='free'){track.spawn=track.spawnAt(4);district.stream(track.spawn.z,track.spawn.x);world.step();vehicle.reset();}else{world.step();race.reset();}camReady=false;chaseRig.reset();graphics.resetAA();acc=0;last=performance.now();}
async function startWorker(){
 const settings=workerSettings();workerSettingsLast=settings;
 const cars=race.entries.map(e=>({tune:{...e.vehicle.tune},geometry:e.vehicle.geometryConfig(),damage:race.damage.geometry(e.id)}));
 let client;
 try{
  const tilePort=district.connectPhysics(error=>{
   if(physicsClient===client)client?.fail(error);
  });
  client=createPhysicsWorker({tilePort,cars,survey:archive?.survey,roadMasks:archive?.roadMasks,clockMode:'autonomous',mode:race.mode,damageMode:settings.damageMode,damageMultiplier:settings.damageMultiplier,air:settings.air,weather:{...settings.weather,wetness:track.weather.wetness},mapId,treeCount:district.assetInfo.trees,plantCount:district.assetInfo.plants},{
   onBlocked:blocked=>{terrainBlocked=blocked;raceResetGate.blocked(blocked);},
   onTrace:sample=>{
    if(physicsClient!==client)return;
    if(perf.enabled)for(const step of sample.samples)perf.physics.add(step.pre,step.solve,step.post);
    if(capture.active)capture.record('workerTrace',sample);
   },
   onSnapshot:s=>{if(physicsClient===client){if(workerSnapshot&&s.epoch!==workerSnapshot.epoch)resetView();workerPlayback.push(s);workerSnapshot=s;raceResetGate.snapshot(s.epoch,!!s.diagnostic?.terrain?.blocked&&!userPaused);workerReceived=performance.now();if(perf.visible)workerDiag.snapshot(s.tick,workerReceived,s.diagnostic?.sent-performance.timeOrigin,s.diagnostic);if(capture.active){const sent=s.diagnostic?.sent-performance.timeOrigin;captureDiag.snapshot(s.tick,workerReceived,sent,s.diagnostic);capture.record('snapshots',{tick:s.tick,received:workerReceived,sent:Number.isFinite(sent)?sent:null,...s.diagnostic, sentLocal:Number.isFinite(sent)?sent:null});}}},
   onEvent:event=>{if(physicsClient!==client)return;if(capture.active)capture.record("events",{time:performance.now(),type:event.type,tick:event.tick??workerSnapshot?.tick??null,...(event.type==='impact'?{source:event.source,colliderHandle:event.colliderHandle,point:event.point,normal:event.normal,impulse:event.impulse}:{})});if(event.type==='impact'){const e={...event,point:V().fromArray(event.point),normal:V().fromArray(event.normal)};tireFX.impact(e);audio.impact(e);}else race.damage.emit(event);},
   onCamera:m=>{if(physicsClient===client&&m.id===cameraId){if(perf.visible)workerDiag.cameraReply(performance.now()-cameraSent);if(capture.active){const ms=performance.now()-cameraSent;captureDiag.cameraReply(ms);capture.record('cameraReplies',{time:performance.now(),ms,id:m.id,distance:m.distance});}cameraResultTick=m.tick??null;cameraReply=cameraQuery?{...cameraQuery,distance:m.distance,received:performance.now()}:null;cameraPending=false;}},
   onError:error=>{console.error('Physics Worker failed',error);if(client&&physicsClient===client){stopWorker();showWorkerFallback('Worker failed — single-thread fallback; run reset');}}
  });physicsClient=client;await client.ready;if(physicsClient!==client)return false;
  workerReady=true;
  if(perf.enabled)client.diagnostics(capture.active?true:'hud');
  return true;
 }catch(error){console.error('Physics Worker initialization failed',error);if(physicsClient===client&&client)stopWorker();else if(!client&&district.streaming.remote)stopWorker();showWorkerFallback('Worker unavailable — single-thread fallback');return false;}
}
const localStart=el('raceStart').onclick;el('raceStart').onclick=()=>{if(physicsTransition||raceResetGate.pending)return;el('raceStart').blur();if(['won','lost'].includes(physicsClient?workerSnapshot?.race.phase:race.phase))reset();else if(physicsClient)physicsClient.start();else localStart();};
function showPhysicsStatus(message){el('physicsStatus').textContent=message;}
function showWorkerFallback(message){
 // Leave Auto selectable, but let users retry a failed explicit worker choice.
 if(el('physicsMode').value==='worker')el('physicsMode').value='single';
 showPhysicsStatus(message);
}
function syncPhysicsPause(){
 burstPacer.reset();workerDiag.reset();
 workerPlayback.rebuffer();
 acc=0;last=performance.now();
 if(workerReady&&physicsClient){if(physicsPaused({hidden:document.hidden,paused:userPaused,transition:physicsTransition}))physicsClient.pause();else physicsClient.resume();}
}
function setTransition(value){if(value)profiler.invalidate('Physics transition');physicsTransition=value;for(const id of ['physicsMode','raceMode','raceStart','physicsPause'])el(id).disabled=value|| (reviewMode&&id==='physicsMode');syncPhysicsPause();}
async function selectPhysics(mode){
 if(physicsTransition)return;
 raceResetGate.cancel();setTransition(true);clearControls();
 try{
  const target=resolvePhysicsMode(mode,{workerAvailable:typeof Worker==='function',cores:navigator.hardwareConcurrency||0});
  if(mode==='worker'&&target==='single')el('physicsMode').value='single';
  if(target==='worker'&&!physicsClient){race.setMode(race.mode);showPhysicsStatus('Starting physics worker…');if(!await startWorker())return;}
  else if(target==='single'&&physicsClient)stopWorker();
  showPhysicsStatus((physicsClient?'Multi-thread':'Single-thread')+' · step 1/120 s'+(mode==='worker'&&!physicsClient?' · Worker unavailable':''));
 }finally{setTransition(false);}
}
// Warm the currently selected WebGL material programs before starting the
// simulation. The renderer uses KHR_parallel_shader_compile when available.
if(graphics.precompile){
 const start=performance.now();el('loadText').textContent='Preparing graphics shaders…';
 try{await graphics.precompile();}catch(error){console.warn('Shader warmup:',error);}
 startup.shaderWarmupMs=performance.now()-start;
}
el('physicsMode').value=reviewMode?'single':initialPhysicsMode(location.search);
el('physicsMode').onchange=e=>{e.target.blur();void selectPhysics(e.target.value);};
el('physicsPause').onclick=()=>{raceResetGate.cancel();userPaused=!userPaused;clearControls();syncPhysicsPause();el('physicsPause').textContent=userPaused?'Resume physics':'Pause physics';};
if(!reviewMode)await selectPhysics(el('physicsMode').value);else{setTransition(false);showPhysicsStatus('Single-thread · review');}
window.nightshift.renderProbe={modes:renderProbe.modes,start(mode){if(perf.visible||capture.active)throw Error('Disable F3 and diagnostic capture first');renderProbe.start(mode);},stop:()=>renderProbe.stop()};
window.nightshift.physicsMode=()=>workerReady?'worker':'single';
// Sample only after streaming.pending reaches zero. The internal r188 render
// object count is optional and intentionally read-only, for leak diagnostics.
window.nightshift.resources=()=>({
 epoch:workerSnapshot?.epoch??null,mode:window.nightshift.physicsMode(),
 localPhysics:{bodies:world.bodies.len(),colliders:world.colliders.len()},
 workerPhysics:workerSnapshot?.diagnostic?.terrain??null,
 air:{settings:track.air.config,wakes:track.air.wakeCount,worker:workerSnapshot?.air??null},
 bodyWeather:car.parts.surfaceWeather.amount.toArray(),particleQuality:{level:tireFX.quality,active:tireFX.activeCount,capacity:tireFX.capacity},weatherVFX:{lensDrops:weatherFX.count,simulated:worldPrecipitation.field.count,rendered:worldPrecipitation.visibleCount,splashes:worldPrecipitation.splashCount,refraction:worldPrecipitation.opticsActive,solidDebris:tireFX.solidCount},
 streaming:district.streaming,scene:district.sceneInfo,
 renderObjects:renderer._objects?._renderObjects?.size??null,
 gpuMemory:{...renderer.info.memory},webgpu:renderer.webgpuDiagnostics??null
});
window.nightshift.workerDiagnostics=()=>workerDiag.latest??workerDiag.report();
const profileTick=()=>workerReady?workerSnapshot?.tick??0:simulation.tick;
startup.resources=resourceLoads();
startup.volume=scene.userData.volumePreview?.stats;
const diagnostics=window.nightshift.diagnosticCapture={
 get active(){return capture.active;},
 get frameCount(){return capture.frameCount;},
 start(options={}){
  if(renderProbe.active)throw Error('Stop renderProbe first');
  window.nightshift.profile.start();
  startedAt=new Date().toISOString();
  Object.assign(diagnosticOptions,options);
  captureDiag.reset();capture.start(performance.now());perf.start();captureStatus(null);
  if(globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')){
   longTaskObserver=new PerformanceObserver(list=>{
    for(const e of list.getEntries())capture.record('longTasks',{time:e.startTime,duration:e.duration});
   });
   longTaskObserver.observe({entryTypes:['longtask']});
  }
 },
 stop(){
  if(!capture.active)throw Error('No diagnostic capture');
  longTaskObserver?.disconnect();longTaskObserver=null;
  const options={...diagnosticOptions};
  for(const k of Object.keys(diagnosticOptions))delete diagnosticOptions[k];
  const profile=profiler.stop(performance.now(),profileTick());
  const data=capture.stop(performance.now());
  const result={version:2,startedAt,options,profile,worker:profile.mode==='worker'?captureDiag.report():null,
   ...data,...perf.stop(),mapId,renderer:apiName,lighting:stageMode,graphics:graphics.info,
   streaming:district.streaming,webgpu:renderer.webgpuDiagnostics,treeDistance:district.treeSettings.distance,
   startup,resources:resourceLoads(data.start)};
  captureStatus(result);return result;
 }
};
const captureStatus=bindCaptureControls(diagnostics,startup);
window.nightshift.profile={
 start(){if(physicsTransition||userPaused||document.hidden||reviewPaused)throw Error('Simulation not running');profiler.start(performance.now(),window.nightshift.physicsMode(),profileTick());},
 stop(){return capture.active?diagnostics.stop().profile:profiler.stop(performance.now(),profileTick());},
 status(){return {mode:window.nightshift.physicsMode(),requested:el('physicsMode').value,transition:physicsTransition,paused:userPaused,tick:profileTick(),terrainBlocked,physicsTiming:workerSnapshot?.diagnostic?.timing,terrain:workerSnapshot?.diagnostic?.terrain,snapshotAgeMs:workerReady?performance.now()-workerReceived:null,message:el('physicsStatus').textContent};}
};
el('loading').hidden=true;
if(isVale&&reviewMode&&params.get('compare')==='1')void playComparison(window.nightshift,stageMode);
else requestAnimationFrame(loop);
