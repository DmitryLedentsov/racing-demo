import * as T from 'three';
import {PMREMGenerator as NodePMREMGenerator} from 'three/webgpu';
import {createCloudPass,skyComposition} from './sky-render-materials.js';
import {createSkyShadows} from './sky-shadow.js';

const root=new URL('./assets/sky/',import.meta.url);
const qualityLevels={original:null,low:{size:0,steps:0,interval:0},medium:{size:512,steps:28,interval:1.5},high:{size:1024,steps:40,interval:1.4},ultra:{size:1536,steps:56,interval:1.8}};
const weatherProfiles={
 off:{coverage:.015,thickness:1100,extinction:.0034,light:1,ambient:1,fog:.0025,haze:.15,cirrus:.09},
 partly:{coverage:.40,thickness:1500,extinction:.0041,light:.83,ambient:.92,fog:.0031,haze:.24,cirrus:.23},
 overcast:{coverage:.94,thickness:1350,extinction:.0047,light:.30,ambient:.73,fog:.0045,haze:.48,cirrus:.08},
 rain:{coverage:.97,thickness:2150,extinction:.0058,light:.19,ambient:.59,fog:.0064,haze:.65,cirrus:.04},
 storm:{coverage:1,thickness:3300,extinction:.007,light:.10,ambient:.38,fog:.009,haze:.77,cirrus:.02},
 snow:{coverage:.96,thickness:1450,extinction:.0044,light:.30,ambient:.88,fog:.0074,haze:.67,cirrus:.03}
};
const times={
 day:{elevation:43.1,rotation:0,intensity:2.15,hemi:.88,sun:0xffeddb,ambient:0xc8dcec,ground:0x777467,fog:0xb6c7d0,cloudLight:[.86,.82,.75],cloudAmbient:[.46,.51,.60]},
 dawn:{elevation:7.7,rotation:.5,intensity:1.3,hemi:.57,sun:0xffb482,ambient:0xa1aec7,ground:0x756057,fog:0xc3b2b0,cloudLight:[1.25,.76,.44],cloudAmbient:[.35,.39,.55]},
 sunset:{elevation:7.7,rotation:0,intensity:1.3,hemi:.50,sun:0xffa66b,ambient:0xb3a5bc,ground:0x72554d,fog:0xcdb0a0,cloudLight:[1.25,.66,.34],cloudAmbient:[.37,.35,.49]},
 night:{elevation:17.1,rotation:0,intensity:.085,hemi:.12,sun:0xb3c9ff,ambient:0x6b82b4,ground:0x444e67,fog:0x303c58,cloudLight:[.045,.06,.095],cloudAmbient:[.018,.024,.042]}
};
const clamp=T.MathUtils.clamp,lerp=T.MathUtils.lerp;
const azimuth=Math.atan2(-34,67);
export function precipitationMode(weather){return weather==='storm'?'rain':weather==='rain'||weather==='snow'?weather:'off';}
export function skyAtmosphere(time,weather,intensity=1){
 const t=times[time]??times.day,w=weatherProfiles[weather]??weatherProfiles.off;
 const wet=precipitationMode(weather)!=='off',amount=wet?lerp(.65,1,clamp(intensity,0,1)):1;
 const elevation=t.elevation*Math.PI/180,az=azimuth+t.rotation*Math.PI*2;
 const direction=new T.Vector3(Math.cos(az)*Math.cos(elevation),Math.sin(elevation),Math.sin(az)*Math.cos(elevation));
 if(time==='day')direction.set(67,66,-34).normalize();
 const color=(rgb)=>new T.Color().setRGB(...rgb);
 const fogColor=new T.Color(t.fog),sunColor=new T.Color(t.sun),ambientColor=new T.Color(t.ambient),groundColor=new T.Color(t.ground);
 if(wet&&time!=='night'){fogColor.lerp(new T.Color(weather==='storm'?0x606b79:weather==='snow'?0xc2cbd3:0x87949f),.8);ambientColor.lerp(new T.Color(0xbccad4),.4);}
 return {...w,coverage:w.coverage*amount,extinction:w.extinction*amount,direction,sunColor,ambientColor,groundColor,fogColor,
  sunIntensity:t.intensity*w.light,hemiIntensity:t.hemi*w.ambient,fogDensity:w.fog*amount,
  cloudSun:color(t.cloudLight).multiplyScalar(w.light),cloudAmbient:color(t.cloudAmbient).multiplyScalar(w.ambient),
  cirrusTint:color(t.cloudAmbient).multiplyScalar(1.35),hazeColor:fogColor.clone().multiplyScalar(time==='night'?.25:.8),
  sunGlow:color(t.cloudLight).multiplyScalar(time==='night'?.035:.10*w.light),photoBrightness:weather==='storm'?.25:weather==='rain'?.52:weather==='overcast'?.80:1,rotation:t.rotation};
}
function photoName(time,weather,quality){
 const cloudy=weather!=='off'&&weather!=='partly';
 if(time==='night')return quality==='low'&&cloudy?'night-overcast':'night';
 if(time==='dawn'||time==='sunset')return quality==='low'&&cloudy?'overcast':'sunset';
 if(quality!=='low')return 'clear';
 return cloudy?'overcast':weather==='partly'?'partly':'clear';
}
async function bytes(name,signal){const response=await fetch(new URL(name,root),{signal});if(!response.ok)throw Error('Missing sky asset '+name);return response;}
async function loadPanorama(name,resolution,signal){
 const size=resolution==='4k'?4096:2048,height=size/2,response=await bytes(`${name}-${resolution}.rgbe.gz`,signal);
 const rgba=new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 if(rgba.length!==size*height*4)throw Error('Invalid HDR panorama '+name);
 const table=new Uint16Array(256*256);
 for(let e=1;e<256;e++){const scale=2**(e-136);for(let v=1;v<256;v++)table[e*256+v]=T.DataUtils.toHalfFloat(Math.min(65504,v*scale));}
 const data=new Uint16Array(rgba.length);
 for(let i=0;i<rgba.length;i+=4){const e=rgba[i+3]*256;data[i]=table[e+rgba[i]];data[i+1]=table[e+rgba[i+1]];data[i+2]=table[e+rgba[i+2]];data[i+3]=0x3c00;}
 const tex=new T.DataTexture(data,size,height,T.RGBAFormat,T.HalfFloatType);
 tex.colorSpace=T.LinearSRGBColorSpace;tex.wrapS=T.RepeatWrapping;tex.minFilter=tex.magFilter=T.LinearFilter;tex.mapping=T.EquirectangularReflectionMapping;tex.needsUpdate=true;tex.name=`Sky ${name} ${resolution}`;
 return tex;
}
async function loadSkyImage(name,srgb=false){
 const t=await new T.TextureLoader().loadAsync(new URL(name,root).href);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;t.minFilter=T.LinearMipmapLinearFilter;t.name='Sky '+name;return t;
}
async function loadVolumeAssets(){
 async function volume(name,size){const data=new Uint8Array(await (await bytes(name)).arrayBuffer());if(data.length!==size**3)throw Error('Invalid cloud volume '+name);const t=new T.Data3DTexture(data,size,size,size);t.format=T.RedFormat;t.type=T.UnsignedByteType;t.wrapS=t.wrapT=t.wrapR=T.RepeatWrapping;t.minFilter=t.magFilter=T.LinearFilter;t.unpackAlignment=1;t.needsUpdate=true;t.name='Sky '+name;return t;}
 const [shape,farShape,detail,weather,turbulence]=await Promise.all([volume('shape.bin',128),volume('shape_far.bin',32),volume('shape_detail.bin',32),loadSkyImage('local_weather.png'),loadSkyImage('turbulence.png')]);
 return {shape,farShape,detail,weather,turbulence};
}
function interpolateProfile(current,target,amount){
 for(const key of Object.keys(target)){
  const v=target[key];if(typeof v==='number')current[key]=lerp(current[key],v,amount);
  else current[key].lerp(v,amount);
 }
 current.direction.normalize();
}

export function createWeatherSky(renderer,scene,air,{onStatus=()=>{},onAtmosphere=()=>{},onEnvironment=()=>{},onActive=()=>{},keyLight=null}={}){
 const node=renderer.isWebGPURenderer===true,Target=node?T.RenderTarget:T.WebGLRenderTarget;
 const hdr=node||renderer.extensions.has('EXT_color_buffer_float');
 const maxTextureSize=node?renderer.backend.device?.limits?.maxTextureDimension2D??4096:renderer.capabilities.maxTextureSize;
 const placeholder=new T.DataTexture(new Uint8Array([0,0,0,0]),1,1);placeholder.needsUpdate=true;
 const wind=new T.Vector2(),flow=new T.Vector3(),lastOrigin=new T.Vector3(Infinity,0,Infinity),lastWind=new T.Vector2(Infinity,Infinity);
 const state={quality:'original',resolution:'2k',time:'day',weather:'off',active:false,loading:false,cloudUpdates:0,probeUpdates:0,cloudSize:0,wind,lightning:0};
 const assets={};let cirrusTask,volumeTask,composition,mesh,cloudShadows,shadowAge=0,profile,targetProfile,config,cloudPass,cloudTargets=[],currentCloud=-1,building=-1,band=0;
 let cloudAge=Infinity,probeAge=Infinity,photoAge=1,profileAge=2,cloudBlendAge=1,lastCoverage=-1,lastThickness=0,lastExtinction=0,lastSun=new T.Vector3(),lastCloudSun=new T.Color(),lastCloudAmbient=new T.Color(),probeDirty=true;
 let currentPhoto=null,previousPhoto=null,photoKey='',photoRotation=0,requested='',requestId=0,pending=Promise.resolve(),abort;
 const reflectionTargets=[];let reflectionSlot=-1,probeTarget=null,pmrem=null,generator=null,stormClock=0,nextFlash=7,flashAge=Infinity,flashCount=0,lastProbeCloudUpdate=-1,lastProbeWind=new T.Vector2(Infinity,Infinity);
 function renderTarget(w,h){const t=new Target(w,h,{depthBuffer:false,type:hdr?T.HalfFloatType:T.UnsignedByteType,format:T.RGBAFormat,minFilter:T.LinearFilter,magFilter:T.LinearFilter});t.texture.wrapS=T.RepeatWrapping;t.texture.colorSpace=T.LinearSRGBColorSpace;t.texture.generateMipmaps=false;return t;}
 function configureClouds(quality){
  cloudPass?.dispose();for(const target of cloudTargets)target.dispose();cloudTargets=[];cloudPass=null;currentCloud=building=-1;band=0;lastCoverage=-1;cloudAge=Infinity;cloudBlendAge=1;
  const u=composition.uniforms;u.cloudA.value=u.cloudB.value=placeholder;u.cloudMix.value=1;u.cloudAmount.value=0;
  config=qualityLevels[quality];state.cloudSize=config?.size??0;
  if(config?.size){cloudPass=createCloudPass(renderer,assets,config.steps);cloudTargets=[renderTarget(config.size,config.size/2),renderTarget(config.size,config.size/2)];}
 }
 function status(){onStatus(state.loading?'Loading sky textures…':state.active?`${state.resolution.toUpperCase()} HDR · ${state.cloudSize?state.cloudSize+' × '+state.cloudSize/2+' cloud cache':'photographic sky'}`:'Original sky');}
 function set(settings){
  const quality=Object.hasOwn(qualityLevels,settings.quality)?settings.quality:'medium',resolution=settings.resolution==='4k'&&maxTextureSize>=4096?'4k':'2k';
  const time=Object.hasOwn(times,settings.time)?settings.time:'day',weather=Object.hasOwn(weatherProfiles,settings.weather)?settings.weather:'off';
  const intensity=Number.isFinite(settings.intensity)?settings.intensity:1,key=[quality,resolution,time,weather,intensity].join('|');
  if(key===requested)return pending;
  requested=key;const id=++requestId;abort?.abort();abort=new AbortController();
  if(quality==='original'){
   state.active=false;state.quality=quality;state.loading=false;if(mesh)mesh.visible=false;cloudShadows?.disable();
   if(composition)configureClouds(quality);currentPhoto?.dispose();if(previousPhoto!==currentPhoto)previousPhoto?.dispose();currentPhoto=previousPhoto=null;photoKey='';
   onActive(false);status();return pending=Promise.resolve();
  }
  const nextProfile=skyAtmosphere(time,weather,intensity),nextName=photoName(time,weather,quality),nextKey=nextName+'-'+resolution;
  // Weather sliders within the same photo never initiate another download.
  state.loading=!assets.cirrus||quality!=='low'&&!assets.shape||nextKey!==photoKey;status();
  pending=(async()=>{
   let photo;
   try{
    assets.cirrus??=await (cirrusTask??=loadSkyImage('cirrus.webp',true).catch(error=>{cirrusTask=null;throw error;}));
    if(quality!=='low'&&!assets.shape)Object.assign(assets,await (volumeTask??=loadVolumeAssets().catch(error=>{volumeTask=null;throw error;})));
    if(id!==requestId)return;
    photo=nextKey===photoKey?currentPhoto:await loadPanorama(nextName,resolution,abort.signal);
    if(id!==requestId){if(photo!==currentPhoto)photo.dispose();return;}
    if(!composition){composition=skyComposition(renderer,placeholder,assets.cirrus);mesh=new T.Mesh(new T.SphereGeometry(760,64,32),composition.material);mesh.name='Photographic atmosphere and volumetric clouds';mesh.frustumCulled=false;mesh.renderOrder=100;scene.add(mesh);}
    const u=composition.uniforms;
    if(keyLight&&quality!=='low'&&!cloudShadows){cloudShadows=createSkyShadows(scene,keyLight,assets,node);cloudShadows.refresh();}
    if(photo!==currentPhoto||nextProfile.rotation!==photoRotation){
     if(previousPhoto&&previousPhoto!==currentPhoto)previousPhoto.dispose();
     previousPhoto=currentPhoto??photo;u.baseA.value=previousPhoto;u.rotationA.value=currentPhoto?photoRotation:nextProfile.rotation;
     currentPhoto=photo;photoKey=nextKey;photoRotation=nextProfile.rotation;u.baseB.value=photo;u.rotationB.value=photoRotation;
     photoAge=state.active?0:1;u.photoMix.value=photoAge;
    }
    if(quality!==state.quality||!config)configureClouds(quality);
    targetProfile=nextProfile;profileAge=state.active?0:2;if(!state.active)profile=skyAtmosphere(time,weather,intensity);
    Object.assign(state,{active:true,loading:false,quality,resolution,time,weather});mesh.visible=true;probeDirty=true;cloudAge=Infinity;
    onActive(true);status();applyProfile(0);
   }catch(error){if(id!==requestId||error.name==='AbortError')return;state.loading=false;requested='';console.warn('Sky textures unavailable:',error);onStatus('Sky asset error · '+error.message);}
  })();return pending;
 }
 function applyProfile(dt){
  if(!profile)return;
  interpolateProfile(profile,targetProfile,dt?1-Math.exp(-dt*2.8):0);
  const u=composition.uniforms;
  u.cirrusAmount.value=profile.cirrus;u.hazeAmount.value=profile.haze;u.hazeColor.value.copy(profile.hazeColor);u.cloudTint.value.copy(profile.cirrusTint);
  u.sun.value.copy(profile.direction);u.sunGlow.value.copy(profile.sunGlow);u.photoBrightness.value=profile.photoBrightness;
  u.lightning.value=state.lightning;
  onAtmosphere(profile,state.lightning);
 }
 function drawTo(target,render){
  const old=renderer.getRenderTarget(),face=renderer.getActiveCubeFace?.()??0,mip=renderer.getActiveMipmapLevel?.()??0,auto=renderer.autoClear;
  try{renderer.autoClear=false;renderer.setRenderTarget(target);render();}finally{renderer.setRenderTarget(old,face,mip);renderer.autoClear=auto;}
 }
 function startCloudBuild(position){
  building=currentCloud===0?1:0;band=0;
  const u=cloudPass.uniforms;u.origin.value.copy(position);u.wind.value.copy(wind);u.sun.value.copy(profile.direction);u.sunColor.value.copy(profile.cloudSun);u.ambient.value.copy(profile.cloudAmbient);
  u.coverage.value=profile.coverage;u.thickness.value=profile.thickness;u.extinction.value=profile.extinction;
  lastOrigin.copy(position);lastWind.copy(wind);lastCoverage=profile.coverage;lastThickness=profile.thickness;lastExtinction=profile.extinction;lastSun.copy(profile.direction);lastCloudSun.copy(profile.cloudSun);lastCloudAmbient.copy(profile.cloudAmbient);cloudAge=0;
 }
 function updateClouds(position,dt){
  if(!cloudPass)return;
  const u=composition.uniforms;
  if(profile.coverage<=.025){u.cloudAmount.value=0;currentCloud=building=-1;cloudBlendAge=1;return;}
  cloudAge+=dt;cloudBlendAge=Math.min(1,cloudBlendAge+dt/Math.max(.3,config.interval*.70));u.cloudMix.value=cloudBlendAge;
  const moved=position.distanceToSquared(lastOrigin)>16**2||wind.distanceToSquared(lastWind)>3**2;
  const weatherChanged=Math.abs(profile.coverage-lastCoverage)>.006||Math.abs(profile.thickness-lastThickness)>35||Math.abs(profile.extinction-lastExtinction)>.00008;
  const lightChanged=profile.direction.distanceToSquared(lastSun)>.0001||Math.abs(profile.cloudSun.r-lastCloudSun.r)>.025||Math.abs(profile.cloudAmbient.r-lastCloudAmbient.r)>.025;
  const needsUpdate=currentCloud<0||cloudAge>=config.interval&&(moved||weatherChanged||lightChanged||cloudAge>5&&probeDirty);
  if(building<0&&cloudBlendAge===1&&needsUpdate)startCloudBuild(position);
  if(building<0)return;
  // Render the atlas in horizontal strips to spread cost over several frames.
  const target=cloudTargets[building],bands=state.cloudSize>=1024?16:8,rows=target.height/bands;
  target.scissor.set(0,band*rows,target.width,rows);target.scissorTest=true;
  drawTo(target,()=>cloudPass.render());band++;
  if(band!==bands)return;
  target.scissorTest=false;state.cloudUpdates++;
  u.cloudA.value=currentCloud<0?target.texture:cloudTargets[currentCloud].texture;u.cloudB.value=target.texture;u.cloudAmount.value=1;
  cloudBlendAge=currentCloud<0?1:0;u.cloudMix.value=cloudBlendAge;currentCloud=building;building=-1;
 }
 function updateProbe(dt){
  if(!hdr)return;
  probeAge+=dt;
  if(state.lightning>.02||photoAge<1||profileAge<1.2||cloudPass&&profile.coverage>.025&&currentCloud<0||cloudBlendAge<1)return;
  if(!probeDirty&&probeAge<10)return;
  if(!probeDirty&&lastProbeCloudUpdate===state.cloudUpdates&&wind.distanceToSquared(lastProbeWind)<25**2)return;
  try{
   probeTarget??=renderTarget(256,128);probeTarget.texture.mapping=T.EquirectangularReflectionMapping;
   drawTo(probeTarget,()=>composition.renderProbe());
   generator??=new (node?NodePMREMGenerator:T.PMREMGenerator)(renderer);
   reflectionSlot=(reflectionSlot+1)%3;pmrem=generator.fromEquirectangular(probeTarget.texture,reflectionTargets[reflectionSlot]);reflectionTargets[reflectionSlot]=pmrem;pmrem.texture.name='Weather sky HDR reflection';
   state.probeUpdates++;lastProbeCloudUpdate=state.cloudUpdates;lastProbeWind.copy(wind);probeAge=0;probeDirty=false;onEnvironment(pmrem.texture,probeTarget.texture);
  }catch(error){console.warn('Weather sky reflection capture failed:',error);probeDirty=false;probeAge=0;}
 }
 function update(position,dt){
  if(!state.active)return;
  mesh.position.copy(position);composition.uniforms.origin.value.copy(position);
  // Use the ambient field at cloud altitude. Car slipstreams do not affect the sky.
  air.base(0,1500,0,flow);wind.x+=flow.x*dt;wind.y+=flow.z*dt;composition.uniforms.wind.value.copy(wind);
  if(state.weather==='storm'){
   stormClock+=dt;flashAge+=dt;
   if(stormClock>=nextFlash){flashAge=0;nextFlash=stormClock+8+4*(.5+.5*Math.sin(++flashCount*2.399));}
   state.lightning=(Math.exp(-flashAge*12)+.55*Math.exp(-Math.abs(flashAge-.23)*23))*targetProfile.coverage;
  }else{stormClock=0;nextFlash=7;flashAge=Infinity;state.lightning=0;}
  applyProfile(dt);profileAge+=dt;
  if(cloudShadows){cloudShadows.update(profile,wind,!!cloudPass);shadowAge+=dt;if(shadowAge>2&&cloudPass){cloudShadows.refresh();shadowAge=0;}}
  photoAge=Math.min(1,photoAge+dt/1.2);composition.uniforms.photoMix.value=photoAge;
  if(photoAge===1&&previousPhoto!==currentPhoto){composition.uniforms.baseA.value=currentPhoto;composition.uniforms.rotationA.value=photoRotation;previousPhoto?.dispose();previousPhoto=currentPhoto;}
  updateClouds(position,dt);updateProbe(dt);
 }
 renderer.domElement.addEventListener('webglcontextrestored',()=>{
  if(!composition)return;const u=composition.uniforms;u.cloudA.value=u.cloudB.value=placeholder;u.cloudAmount.value=0;
  currentCloud=building=-1;cloudBlendAge=1;cloudAge=Infinity;probeAge=Infinity;probeDirty=true;
 });
 return {set,update,get active(){return state.active;},get environment(){return state.active?pmrem?.texture:null;},get reflection(){return state.active&&composition?{material:composition.material,version:state.probeUpdates,profile}:null;},get stats(){return {...state,wind:wind.toArray(),cloudBlend:cloudBlendAge,photoBlend:photoAge};}};
}
