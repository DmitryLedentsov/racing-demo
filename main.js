import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict,loadRuralAssets} from './road.js?v=20261225m';
import {Vehicle,defaults,steeringLimit} from './vehicle.js?v=20261225m';
import {createCar} from './car.js?v=20261225m';
import {createTireEffects} from './tire-effects.js?v=20261225m';
import {createGraphics} from './graphics.js?v=20261225m';
import {impalaFbx} from './assets/impala-fbx-v1.js';
import {impalaAtlas} from './assets/impala-atlas-v1.js';
const el=id=>document.getElementById(id),V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
await R.init();
const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,innerWidth/innerHeight,.1,850),renderer=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
el('stage').appendChild(renderer.domElement);
const world=new R.World({x:0,y:-9.81,z:0});const STEP=1/120;world.timestep=STEP;
el('loadText').textContent='Loading rural landscape…';const ruralAssets=await loadRuralAssets();
const track=makeTrack(),district=buildDistrict(scene,world,track,ruralAssets),vehicle=new Vehicle(world,track),car=createCar(scene,vehicle),graphics=createGraphics(renderer,scene,camera);const inspectLight=new T.DirectionalLight(0xffeddb,0);scene.add(inspectLight,inspectLight.target);
world.step();vehicle.reset();graphics.resize();window.addEventListener('resize',()=>graphics.resize());
const keys=new Set(),controlKeys=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','Space']);
let camMode=0,camReady=false,focus=V(),last=performance.now(),acc=0,frames=0,fps=60,fpsAt=last,fallen=0,lightTick=0,camWeight=0;
function reset(){const pos=vehicle.body.translation(),z=pos.z;track.spawn=track.spawnAt(Number.isFinite(z)?z:4,pos.x);district.stream(track.spawn.z,track.spawn.x);world.step();vehicle.reset();camReady=false;fallen=0;camWeight=0;}
function setCamera(n){camMode=n;camWeight=0;inspectLight.intensity=n===3?2.3:0;el('camera').value=String(n);camReady=false;}
function togglePanel(){el('panel').hidden=!el('panel').hidden;keys.clear();}
window.addEventListener('keydown',e=>{if(['INPUT','SELECT','BUTTON'].includes(e.target.tagName)&&e.target!==document.body)return;if(controlKeys.has(e.code)){keys.add(e.code);e.preventDefault();}if(e.repeat)return;if(e.code==='KeyR')reset();if(e.code==='KeyC')setCamera((camMode+1)%4);if(e.code==='KeyT')togglePanel();if(e.code==='KeyH')car.toggleLights();});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>keys.clear());document.addEventListener('visibilitychange',()=>{keys.clear();acc=0;last=performance.now();});
for(const button of document.querySelectorAll('[data-key]')){const k=button.dataset.key;button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);keys.add(k);});for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>keys.delete(k));}
const has=(...k)=>k.some(x=>keys.has(x));
function readInput(){const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean),axis=pad?.axes[0]||0;const steer=(has('KeyA','ArrowLeft')?1:0)-(has('KeyD','ArrowRight')?1:0);return {steer:steer||(Math.abs(axis)>.10?-axis:0),gas:Math.max(Number(has('KeyW','ArrowUp')),pad?.buttons[7]?.value||0),reverse:Math.max(Number(has('KeyS','ArrowDown')),pad?.buttons[6]?.value||0),hand:has('Space')||!!pad?.buttons[0]?.pressed};}
const sliders=[['spring','Spring rate',15000,46000,500],['damper','Damping',1800,7000,100],['grip','Tire grip',.65,1.65,.025],['power','Engine force',3500,12000,250],['steer','Steering lock',.32,.95,.01],['assist','Yaw stability',0,1,.05],['weightShift','Squat / weight transfer',0,1.5,.05],['launch','Launch punch',0,1.5,.05],['turnAssist','Arcade turn-in',0,1.5,.05]];
for(const [k,name,min,max,step] of sliders){const label=document.createElement('label'),o=document.createElement('output'),input=document.createElement('input');label.textContent=name;label.append(o,input);input.type='range';input.min=min;input.max=max;input.step=step;input.value=vehicle.tune[k];o.value=input.value;input.dataset.param=k;input.addEventListener('input',()=>{vehicle.tune[k]=Number(input.value);o.value=input.value;});el('sliders').append(label);}
el('defaults').onclick=()=>{Object.assign(vehicle.tune,defaults);for(const input of el('sliders').querySelectorAll('input')){input.value=defaults[input.dataset.param];input.previousElementSibling.value=input.value;}};
el('style').onchange=e=>graphics.setStyle(e.target.value);el('camera').onchange=e=>setCamera(Number(e.target.value));el('settings').onclick=togglePanel;el('close').onclick=togglePanel;
el('model').onchange=async e=>{try{el('modelStatus').textContent='Loading…';await car.loadModel(Array.from(e.target.files));el('modelStatus').textContent='Custom car loaded';}catch(err){console.error(err);el('modelStatus').textContent=err.message;}};
for(let i=0;i<4;i++)el('wheels').appendChild(document.createElement('i'));
const tireFX=createTireEffects(scene,track,vehicle,renderer);
function cameraStep(dt,pose){if(camMode===3){inspectLight.position.copy(pose.p).add(V(5,8,7).applyQuaternion(pose.q));inspectLight.target.position.copy(pose.p);}const f=V(0,0,1).applyQuaternion(pose.q);f.y=0;f.normalize();if(f.lengthSq()<.1)f.set(0,0,1);const p=pose.p,velocity=vehicle.body.linvel(),v=V(velocity.x,0,velocity.z);const speed=v.length();const direction=f.clone();if(speed>4&&v.dot(f)>0)direction.lerp(v.normalize(),Math.min(.18,speed*.006)).normalize();let desired,look;
 if(camMode===3){desired=p.clone().add(V(5.5,2.4,6.3).applyQuaternion(pose.q));look=p.clone().add(V(0,.35,0));}else if(camMode===2){desired=p.clone().add(V(0,.61,2.05).applyQuaternion(pose.q));look=desired.clone().addScaledVector(f,17);look.y+=.15;}else{const high=camMode===1;const targetWeight=T.MathUtils.clamp((vehicle.longitudinalAccel||0)*.087,-.37,.48);camWeight=T.MathUtils.lerp(camWeight,targetWeight,1-Math.exp(-dt*5.5));desired=p.clone().addScaledVector(direction,-(high?10.3:7.8)-Math.min(speed*.034,1.5)-camWeight*(high?.55:1));desired.y+=(high?6.7:2.25)+camWeight*.10;look=p.clone().addScaledVector(f,high?4.7:8.5);look.y+=high?.55:1.75;}
 // Raycast the chase camera against scenery to avoid looking through brick walls.
 if(camMode===0||camMode===1){const pivot=p.clone().add(V(0,.7,0)),dir=desired.clone().sub(pivot),len=dir.length();dir.normalize();const hit=world.castRay(new R.Ray(pivot,dir),len,true,undefined,undefined,undefined,vehicle.body);if(hit){const toi=hit.timeOfImpact??hit.toi;desired.copy(pivot).addScaledVector(dir,Math.max(.7,toi-.32));}}
 const blend=1-Math.exp(-dt*(camMode===2?18:12));if(!camReady){camera.position.copy(desired);focus.copy(look);camReady=true;}else{camera.position.lerp(desired,blend);focus.lerp(look,1-Math.exp(-dt*15));}camera.lookAt(focus);const fov=(camMode===1?61:64)+Math.min(11,speed*.32);camera.fov=T.MathUtils.lerp(camera.fov,fov,1-Math.exp(-dt*3));camera.updateProjectionMatrix();car.root.visible=true;
}
function hud(now,pose){frames++;if(now-fpsAt>500){fps=Math.round(frames*1000/(now-fpsAt));frames=0;fpsAt=now;}el('speed').textContent=String(Math.round(vehicle.speed||0)).padStart(3,'0');el('gear').textContent=vehicle.gear<0?'R':vehicle.gear;el('rpm').style.width=(vehicle.rpm/7400*100)+'%';el('surface').textContent=track.surface(pose.p.x,pose.p.z).name;el('status').textContent=fps+' FPS  /  '+vehicle.wheels.filter(w=>w.contact).length+' CONTACTS';Array.from(el('wheels').children).forEach((e,i)=>{const w=vehicle.wheels[i];e.style.background=w.contact?'#eb8b50':'#5c4c48';e.style.transform='scaleX('+T.MathUtils.clamp(w.load/5000,.13,1)+')';});}
function loop(now){requestAnimationFrame(loop);const dt=Math.min(.10,Math.max(0,(now-last)/1000));last=now;acc+=dt;const input=readInput();let steps=0;while(acc>=STEP&&steps++<12){vehicle.step(STEP,input);world.step();vehicle.afterStep();acc-=STEP;}if(steps>=12)acc=0;const pose=vehicle.pose(acc/STEP);const up=V(0,1,0).applyQuaternion(pose.q);if(up.y<.22||pose.p.y<track.height(pose.p.x,pose.p.z)-4)fallen+=dt;else fallen=0;if(fallen>2){reset();return;}
 car.update(pose,input);cameraStep(dt,pose);tireFX.update(dt);lightTick+=dt;if(lightTick>.1){district.updateLights(pose.p);lightTick=0;}hud(now,pose);graphics.render(dt);}
const bundled=[impalaFbx(),impalaAtlas()];el('loadText').textContent='Loading 1979 Chevrolet Impala…';await car.loadModel(bundled);vehicle.reset();el('modelStatus').textContent='1979 Chevrolet Impala / Civil 1024²';
district.updateLights(vehicle.current.p);window.nightshift={vehicle,track,world,renderer,car,district,tireFX,readInput,steeringLimit,build:'20261225m'};el('loading').hidden=true;requestAnimationFrame(loop);