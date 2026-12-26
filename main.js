import {setupGarage} from './car-catalog.js?v=20261226e';
import {createPerformanceHUD,PhysicsTimes} from './performance-hud.js?v=20261226rap3';
import {createVehicleLighting} from './vehicle-lighting.js?v=20261226e';
import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict,loadRuralAssets} from './road.js?v=20261226mem2';
import {Vehicle,defaults,steeringLimit} from './vehicle.js?v=20261226collision1';
import {createCar} from './car.js?v=20261226g';
import {createTireEffects} from './tire-effects.js?v=20261226ruts1';
import {ChaseRig} from './chase-rig.js?v=20261225w';
import {createRace} from './race.js?v=20261226collision1';
import {createGameAudio} from './audio.js?v=20261225y';
import {createGraphics} from './graphics.js?v=20261226b';
import {impalaFbx} from './assets/impala-fbx-v1.js';
import {impalaAtlas} from './assets/impala-atlas-v1.js';
const el=id=>document.getElementById(id),V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
await R.init();
const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,innerWidth/innerHeight,.1,850),renderer=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
el('stage').appendChild(renderer.domElement);
const world=new R.World({x:0,y:-9.81,z:0});const STEP=1/120;world.timestep=STEP;
el('loadText').textContent='Loading rural landscape…';const ruralAssets=await loadRuralAssets();
const track=makeTrack(),district=buildDistrict(scene,world,track,ruralAssets),vehicle=new Vehicle(world,track),car=createCar(scene,vehicle,district.groundHeight),graphics=createGraphics(renderer,scene,camera);const inspectLight=new T.DirectionalLight(0xffeddb,0);scene.add(inspectLight,inspectLight.target);
const perf=createPerformanceHUD(renderer,el('perfHUD'),el('showPerf'));
const lighting=createVehicleLighting(renderer,scene,district.keyLight);
el('vehicleLighting').onchange=e=>{
 lighting.setMode(e.target.value);
 car.setContact(lighting.mode!=='original');
 updateInspectionLight();
 graphics.resetAA();
 e.target.blur();
};
function renderScene(dt){lighting.update();graphics.render(dt);}
function updateInspectionLight(){
 inspectLight.intensity=camMode===3?(lighting.mode==='original'?2.3:1.35):0;
}
world.step();vehicle.reset();graphics.resize();window.addEventListener('resize',()=>graphics.resize());
const keys=new Set(),controlKeys=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','Space']);
let camMode=0,camReady=false,focus=V(),last=performance.now(),acc=0,frames=0,fps=60,fpsAt=last,fallen=0,lightTick=0,camWeight=0,camHeight=0,camShake=0,camPhase=0;const chaseRig=new ChaseRig(),camAnchor=V();let race=null;
function reset(){graphics.resetAA();if(race?.mode==='race'){race.reset();race.start();camReady=false;chaseRig.reset();fallen=0;camWeight=0;return;}race.repair();const pos=vehicle.body.translation(),z=pos.z;track.spawn=track.spawnAt(Number.isFinite(z)?z:4,pos.x);district.stream(track.spawn.z,track.spawn.x);world.step();vehicle.reset();camReady=false;chaseRig.reset();fallen=0;camWeight=0;}
function setCamera(n){graphics.resetAA();camMode=n;camWeight=0;camShake=0;updateInspectionLight();el('camera').value=String(n);camReady=false;chaseRig.reset();}
let scanCars;
function togglePanel(){el('panel').hidden=!el('panel').hidden;keys.clear();if(!el('panel').hidden)scanCars?.();}
window.addEventListener('keydown',e=>{if(['INPUT','SELECT','BUTTON'].includes(e.target.tagName)&&e.target!==document.body)return;if(controlKeys.has(e.code)){keys.add(e.code);e.preventDefault();}if(e.repeat)return;if(e.code==='KeyR')reset();if(e.code==='KeyC')setCamera((camMode+1)%4);if(e.code==='KeyT')togglePanel();if(e.code==='KeyH')car.toggleLights();if(e.code==='KeyN')audio.next();if(e.code==='KeyB')audio.prev();if(e.code==='KeyP'){if(!audio.info.enabled)audio.unlock();else audio.toggleRadio();}if(e.code==='KeyM')audio.toggleMute();if(e.code==='KeyV'){graphics.cycleLook();el('look').value=String(graphics.lookIndex);}});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>keys.clear());document.addEventListener('visibilitychange',()=>{keys.clear();acc=0;last=performance.now();});
for(const event of ['selectstart','contextmenu'])el('touch').addEventListener(event,e=>e.preventDefault());
for(const button of document.querySelectorAll('[data-key]')){const k=button.dataset.key;button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);keys.add(k);});for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>keys.delete(k));}
const has=(...k)=>k.some(x=>keys.has(x));
function readInput(){const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean),axis=pad?.axes[0]||0;const steer=(has('KeyA','ArrowLeft')?1:0)-(has('KeyD','ArrowRight')?1:0);return {steer:steer||(Math.abs(axis)>.10?-axis:0),gas:Math.max(Number(has('KeyW','ArrowUp')),pad?.buttons[7]?.value||0),reverse:Math.max(Number(has('KeyS','ArrowDown')),pad?.buttons[6]?.value||0),hand:has('Space')||!!pad?.buttons[0]?.pressed};}
const sliders=[['spring','Spring rate',15000,46000,500],['damper','Damping',1800,7000,100],['grip','Tire grip',.65,1.65,.025],['power','Engine force',3500,12000,250],['steer','Steering lock',.32,.95,.01],['weightShift','Squat / weight transfer',0,1.5,.05],['launch','Launch punch',0,1.5,.05]];
for(const [k,name,min,max,step] of sliders){const label=document.createElement('label'),o=document.createElement('output'),input=document.createElement('input');label.textContent=name;label.append(o,input);input.type='range';input.min=min;input.max=max;input.step=step;input.value=vehicle.tune[k];o.value=input.value;input.dataset.param=k;input.addEventListener('input',()=>{vehicle.tune[k]=Number(input.value);o.value=input.value;});el('sliders').append(label);}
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
el('defaults').onclick=()=>{scale.value=scale.defaultValue;scale.oninput();Object.assign(vehicle.tune,defaults);for(const input of el('sliders').querySelectorAll('input')){input.value=defaults[input.dataset.param];input.previousElementSibling.value=input.value;}syncWeightTransfer();syncTireModel();};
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
el('raceMode').onchange=e=>{race.setMode(e.target.value);el('modeLabel').textContent=race.mode==='race'?'ELIMINATION':'FREE DRIVE';camReady=false;chaseRig.reset();};el('style').onchange=e=>graphics.setStyle(e.target.value);el('look').onchange=e=>graphics.setLook(Number(e.target.value));el('camera').onchange=e=>setCamera(Number(e.target.value));el('settings').onclick=togglePanel;el('close').onclick=togglePanel;
function classifyCars(){
 const roots=[car.root,...race.entries.slice(1).map(e=>e.view.root)];
 graphics.setVehicles(roots);
 lighting.setVehicles(roots);
}
const aaCars=el('aaCars'),aaWorld=el('aaWorld');
for(const select of [aaCars,aaWorld]){
 for(const {id,label,disabled} of graphics.aaOptions){
  const option=new Option(label+(disabled?' (unavailable)':''),id);
  option.disabled=!!disabled;select.add(option);
 }
 select.value=graphics.aaOptions.some(option=>option.id==='msaa4'&&!option.disabled)?'msaa4':'fxaa';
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
graphics.setStyle(el('style').value);
graphics.setAA(aaCars.value,aaWorld.value);
if(aaCars.value!=='msaa4')el('aaStatus').textContent='MSAA 4× unavailable. Using FXAA.';
document.addEventListener('visibilitychange',()=>graphics.resetAA());
for(let i=0;i<4;i++)el('wheels').appendChild(document.createElement('i'));
const tireFX=createTireEffects(scene,track,vehicle,renderer);
const audio=createGameAudio({title:el('radioTitle'),artist:el('radioArtist'),index:el('radioIndex'),play:el('radioPlay'),prev:el('radioPrev'),next:el('radioNext'),mute:el('audioMute'),status:el('radioStatus'),sfx:el('sfxVolume'),music:el('radioVolume')});
// Browser autoplay policies require a real user gesture. Never block startup.
const unlockSound=e=>{if(e.type==='keydown'&&!['KeyW','ArrowUp','KeyA','KeyD','KeyS','Space'].includes(e.code))return;if(e.target?.closest?.('#radioHUD'))return;if(!audio.info.enabled)audio.unlock();};window.addEventListener('pointerdown',unlockSound,{passive:true});window.addEventListener('keydown',unlockSound);
function cameraStep(dt,pose){
 const p=pose.p,f=V(0,0,1).applyQuaternion(pose.q);f.y=0;f.normalize();if(f.lengthSq()<.1)f.set(0,0,1);
 const velocity=vehicle.body.linvel(),v=V(velocity.x,0,velocity.z),speed=v.length(),bodyYaw=Math.atan2(f.x,f.z),courseYaw=speed>1?Math.atan2(v.x,v.z):bodyYaw;
 let desired,look;
 if(camMode===3){inspectLight.position.copy(p).add(V(5,8,7).applyQuaternion(pose.q));inspectLight.target.position.copy(p);desired=p.clone().add(V(5.5,2.4,6.3).applyQuaternion(pose.q));look=p.clone().add(V(0,.35,0));}
 else if(camMode===2){desired=p.clone().add(V(0,.61,2.05).applyQuaternion(pose.q));look=desired.clone().addScaledVector(f,17);look.y+=.15;}
 else{
  const high=camMode===1;if(!camReady){chaseRig.reset();camAnchor.copy(p);camHeight=p.y;camShake=0;}
  const yaw=chaseRig.step(dt,bodyYaw,courseYaw,speed,v.dot(f)>0),dir=V(Math.sin(yaw),0,Math.cos(yaw)),right=V(dir.z,0,-dir.x);
  // Follow translation separately from the orbit. A fixed world-up keeps the
  // horizon stable. Aim predominantly at the vehicle, not its rapidly turning nose.
  camAnchor.lerp(p,1-Math.exp(-dt*12));camHeight=T.MathUtils.lerp(camHeight,p.y,1-Math.exp(-dt*4.4));
  camWeight=T.MathUtils.lerp(camWeight,T.MathUtils.clamp((vehicle.longitudinalAccel||0)*.09,-.42,.52),1-Math.exp(-dt*4.5));
  desired=V(camAnchor.x,camHeight,camAnchor.z).addScaledVector(dir,-(high?9.8:7.25)-Math.min(speed*.026,1)-camWeight);
  desired.y+=high?6.5:2.65;
  const ahead=dir.clone();if(speed>2&&v.dot(f)>0)ahead.lerp(v.clone().normalize(),.20).normalize();
  look=p.clone().addScaledVector(ahead,high?3.5:3.0);look.y+=high?.55:.85;
  // Only substantial impacts shake the view; ordinary suspension travel is visible
  // on the car itself, not as constant screen shake.
  camShake=Math.max(camShake*Math.exp(-dt*10),Math.max(0,(vehicle.impact||0)-.30)*.55);camPhase+=dt*24;
  desired.y+=Math.sin(camPhase)*camShake*.09;desired.addScaledVector(right,Math.sin(camPhase*.73)*camShake*.04);
  const pivot=p.clone().add(V(0,.7,0)),rayDir=desired.clone().sub(pivot),len=rayDir.length();rayDir.normalize();
  const hit=world.castRay(new R.Ray(pivot,rayDir),len,true,undefined,undefined,undefined,vehicle.body);if(hit){const toi=hit.timeOfImpact??hit.toi;desired.copy(pivot).addScaledVector(rayDir,Math.max(.7,toi-.36));}
 }
 const blend=1-Math.exp(-dt*(camMode===2?18:8));if(!camReady){camera.position.copy(desired);focus.copy(look);camReady=true;}else{camera.position.lerp(desired,blend);focus.lerp(look,1-Math.exp(-dt*8));}
 camera.lookAt(focus);const fov=(camMode===1?61:62)+Math.min(7,speed*.25);camera.fov=T.MathUtils.lerp(camera.fov,fov,1-Math.exp(-dt*3));camera.updateProjectionMatrix();car.root.visible=true;
 graphics.setFocus(camMode===2?p.clone().addScaledVector(f,17):p.clone().add(V(0,.35,0)),dt);
}
function hud(now,pose){frames++;if(now-fpsAt>500){fps=Math.round(frames*1000/(now-fpsAt));frames=0;fpsAt=now;}el('speed').textContent=String(Math.round(vehicle.speed||0)).padStart(3,'0');el('gear').textContent=vehicle.gear<0?'R':vehicle.gear;el('rpm').style.width=(vehicle.rpm/7400*100)+'%';el('surface').textContent=track.surface(pose.p.x,pose.p.z).name;const lost=vehicle.wheels.filter(w=>w.detached).length;
 el('status').textContent=(perf.visible||lost?'':fps+' FPS  /  ')+vehicle.wheels.filter(w=>w.contact).length+' CONTACTS'+(lost?' / '+lost+' LOST':'');
 Array.from(el('wheels').children).forEach((e,i)=>{const w=vehicle.wheels[i];e.style.background=w.detached?'#fb4535':w.wear>.45?'#ffcd58':w.contact?'#eb8b50':'#5c4c48';e.style.transform='scaleX('+T.MathUtils.clamp(w.load/5000,.13,1)+')';});}
// Timings are opt-in: no clock reads on the normal hidden-HUD path.
function physicsStep(input,profile=null){
 if(!profile){track.weather.step(STEP);const applied=race.beforeStep(STEP,input);world.step();race.afterStep(STEP);return applied;}
 const start=performance.now();track.weather.step(STEP);const applied=race.beforeStep(STEP,input);
 const before=performance.now();world.step();const solved=performance.now();race.afterStep(STEP);const end=performance.now();
 profile.add(before-start,solved-before,end-solved);return applied;
}
let reviewPaused=false;function loop(now){requestAnimationFrame(loop);if(reviewPaused){last=now;acc=0;return;}const dt=Math.min(.10,Math.max(0,(now-last)/1000));last=now;acc+=dt;const input=readInput();let applied=input,steps=0;while(acc>=STEP&&steps++<12){applied=physicsStep(input,perf.visible?perf.physics:null);acc-=STEP;}if(steps>=12)acc=0;const pose=vehicle.pose(acc/STEP);const up=V(0,1,0).applyQuaternion(pose.q);if(up.y<.22||pose.p.y<track.height(pose.p.x,pose.p.z)-4)fallen+=dt;else fallen=0;if(fallen>2&&race.mode==='free'){reset();return;}
 car.update(pose,applied);cameraStep(dt,pose);race.update(dt,acc/STEP);audio.update(camera,vehicle,race.mode==='race'?race.entries:[]);tireFX.update(dt,race.mode==='race'?race.entries.filter(e=>e.id&&e.active).map(e=>e.vehicle):[]);district.updateStreaming(race.mode==='race'?race.streamFocus:pose.p,vehicle.body.linvel());lightTick+=dt;if(lightTick>.1){district.updateLights(pose.p,race.mode!=='race');lightTick=0;}hud(now,pose);perf.render(now,renderScene,dt);}
const bundled=[impalaFbx(),impalaAtlas()];el('loadText').textContent='Loading 1979 Chevrolet Impala…';await car.loadModel(bundled);vehicle.reset();el('modelStatus').textContent='1979 Chevrolet Impala / Civil 1024²';
const reviewMode=new URLSearchParams(location.search).has('review');
race=createRace({world,track,scene,player:vehicle,car,district,initialFree:reviewMode,onImpact:event=>{tireFX.impact(event);audio.impact(event);},onReset:()=>{graphics.resetAA();camReady=false;chaseRig.reset();camWeight=camShake=fallen=0;},onMode:mode=>{graphics.resetAA();el('modeLabel').textContent=mode==='race'?'ELIMINATION':'FREE DRIVE';},ui:{root:el('raceHUD'),count:el('raceCount'),speed:el('zoneSpeed'),margin:el('zoneMargin'),phase:el('racePhase'),message:el('raceMessage'),start:el('raceStart'),feed:el('raceFeed'),map:el('raceMap')}});syncWeightTransfer();syncTireModel();el('raceMode').value=race.mode;el('modeLabel').textContent=race.mode==='race'?'ELIMINATION':'FREE DRIVE';
classifyCars();
race.damage.setMode(el('vehicleDamage').value);
scale.disabled=race.damage.mode==='off';
scale.oninput();
scanCars=setupGarage(bundled,async files=>{
 const result=await car.loadModel(files,old=>{
  race.damage.repair(vehicle);
  lighting.releaseModel(old);
 });
 classifyCars();
 car.update(vehicle.pose(1),race.entries[0].input);
 graphics.resetAA();
 return result;
});
district.updateLights(vehicle.current.p);window.nightshift={vehicle,track,world,renderer,car,district,tireFX,audio,camera,graphics,chaseRig,race,readInput,steeringLimit,lighting,build:'20261226e'};// Deterministic browser-only review harness, enabled by ?review=1.
if(new URLSearchParams(location.search).has('review'))window.nightshift.review={
 pause(){reviewPaused=true;keys.clear();},
 resume(){reviewPaused=false;last=performance.now();acc=0;},
 reset(z=4){race.setMode('free');el('raceMode').value='free';track.spawn=track.spawnAt(z);district.stream(z,track.spawn.x);world.step();vehicle.reset();camReady=false;chaseRig.reset();camWeight=0;camShake=0;},
 setSpeed(kmh){const q=vehicle.body.rotation(),f=V(0,0,1).applyQuaternion(q);f.y=0;f.normalize();vehicle.body.setLinvel(f.multiplyScalar(kmh/3.6),true);},
 advance(n,input={}){const command={gas:0,reverse:0,steer:0,hand:false,...input};let maxViewRate=0,maxOrbitRate=0;for(let i=0;i<n;i++){(track.weather.step(STEP),race.beforeStep(STEP,command));world.step();race.afterStep(STEP);if(i%2===1){const before=camera.quaternion.clone();const ready=camReady;cameraStep(STEP*2,vehicle.pose(1));if(ready)maxViewRate=Math.max(maxViewRate,before.angleTo(camera.quaternion)/(STEP*2));maxOrbitRate=Math.max(maxOrbitRate,Math.abs(chaseRig.rate));}}
  const pose=vehicle.pose(1);car.update(pose,command);race.update(STEP,1);district.updateLights(pose.p);hud(performance.now(),pose);renderScene(STEP*2);return {maxViewRate,maxOrbitRate,speed:vehicle.speed,position:pose.p.toArray(),quaternion:pose.q.toArray(),camera:camera.position.toArray()};},
 raceAdvance(n,input={}){let command={gas:0,reverse:0,steer:0,hand:false,...input};for(let i=0;i<n;i++){if(input.auto)command=race.reviewPilot(STEP);(track.weather.step(STEP),race.beforeStep(STEP,command));world.step();race.afterStep(STEP);if(i%4===0)tireFX.update(STEP*4,race.entries.filter(e=>e.id&&e.active).map(e=>e.vehicle));if(i%12===0){const p=vehicle.body.translation();district.updateStreaming(race.mode==='race'?race.streamFocus:p,vehicle.body.linvel());}if(i%4===3)cameraStep(STEP*4,vehicle.pose(1));}const pose=vehicle.pose(1);car.update(pose,command);race.update(.12,1);cameraStep(STEP,pose);district.updateLights(pose.p,false);hud(performance.now(),pose);renderScene(STEP*2);return race.state;},
 // Run from a fresh page for each comparison. No rendering or camera work in timed sections.
 benchmark(n=1200,input={gas:1},sampleEvery=120){
  if(!reviewPaused)throw new Error('Pause review before benchmarking');
  if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(sampleEvery)||sampleEvery<1)throw new RangeError('Invalid sample count');
  const profile=new PhysicsTimes(),samples=[],command={gas:0,reverse:0,steer:0,hand:false,...input};
  for(let i=0;i<n;i++){
   physicsStep(input.auto?race.reviewPilot(STEP):command,profile);
   if(i%12===0){const p=vehicle.body.translation();district.updateStreaming(race.mode==='race'?race.streamFocus:p,vehicle.body.linvel());}
   if((i+1)%sampleEvery===0||i===n-1)samples.push({step:i+1,state:race.state,vehicles:race.entries.map(({id,vehicle:v})=>({id,q:v.body.rotation(),velocity:v.body.linvel(),angular:v.body.angvel(),wheels:v.wheels.map(w=>({omega:w.omega,length:w.length,slip:w.slip,load:w.load,detached:!!w.detached}))}))});
  }
  return {timing:profile.snapshot(),samples};
 },
 cameraMode(n){setCamera(n);},render(){renderScene(STEP*2);}
};
el('loading').hidden=true;requestAnimationFrame(loop);