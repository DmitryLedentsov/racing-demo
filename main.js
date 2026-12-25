import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict,loadRuralAssets} from './road.js?v=20261225n';
import {Vehicle,defaults,steeringLimit} from './vehicle.js?v=20261225n';
import {createCar} from './car.js?v=20261225n';
import {createTireEffects} from './tire-effects.js?v=20261225n';
import {createGraphics} from './graphics.js?v=20261225n';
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
let camMode=0,camReady=false,focus=V(),last=performance.now(),acc=0,frames=0,fps=60,fpsAt=last,fallen=0,lightTick=0,camWeight=0,camYaw=0,camHeight=0,camShake=0,camPhase=0;
function reset(){const pos=vehicle.body.translation(),z=pos.z;track.spawn=track.spawnAt(Number.isFinite(z)?z:4,pos.x);district.stream(track.spawn.z,track.spawn.x);world.step();vehicle.reset();camReady=false;fallen=0;camWeight=0;}
function setCamera(n){camMode=n;camWeight=0;camShake=0;inspectLight.intensity=n===3?2.3:0;el('camera').value=String(n);camReady=false;}
function togglePanel(){el('panel').hidden=!el('panel').hidden;keys.clear();}
window.addEventListener('keydown',e=>{if(['INPUT','SELECT','BUTTON'].includes(e.target.tagName)&&e.target!==document.body)return;if(controlKeys.has(e.code)){keys.add(e.code);e.preventDefault();}if(e.repeat)return;if(e.code==='KeyR')reset();if(e.code==='KeyC')setCamera((camMode+1)%4);if(e.code==='KeyT')togglePanel();if(e.code==='KeyH')car.toggleLights();});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>keys.clear());document.addEventListener('visibilitychange',()=>{keys.clear();acc=0;last=performance.now();});
for(const button of document.querySelectorAll('[data-key]')){const k=button.dataset.key;button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);keys.add(k);});for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>keys.delete(k));}
const has=(...k)=>k.some(x=>keys.has(x));
function readInput(){const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean),axis=pad?.axes[0]||0;const steer=(has('KeyA','ArrowLeft')?1:0)-(has('KeyD','ArrowRight')?1:0);return {steer:steer||(Math.abs(axis)>.10?-axis:0),gas:Math.max(Number(has('KeyW','ArrowUp')),pad?.buttons[7]?.value||0),reverse:Math.max(Number(has('KeyS','ArrowDown')),pad?.buttons[6]?.value||0),hand:has('Space')||!!pad?.buttons[0]?.pressed};}
const sliders=[['spring','Spring rate',15000,46000,500],['damper','Damping',1800,7000,100],['grip','Tire grip',.65,1.65,.025],['power','Engine force',3500,12000,250],['steer','Steering lock',.32,.95,.01],['assist','Yaw stability',0,1,.05],['weightShift','Squat / weight transfer',0,1.5,.05],['launch','Launch punch',0,1.5,.05],['turnAssist','Arcade turn-in',0,2,.05]];
for(const [k,name,min,max,step] of sliders){const label=document.createElement('label'),o=document.createElement('output'),input=document.createElement('input');label.textContent=name;label.append(o,input);input.type='range';input.min=min;input.max=max;input.step=step;input.value=vehicle.tune[k];o.value=input.value;input.dataset.param=k;input.addEventListener('input',()=>{vehicle.tune[k]=Number(input.value);o.value=input.value;});el('sliders').append(label);}
el('defaults').onclick=()=>{Object.assign(vehicle.tune,defaults);for(const input of el('sliders').querySelectorAll('input')){input.value=defaults[input.dataset.param];input.previousElementSibling.value=input.value;}};
el('style').onchange=e=>graphics.setStyle(e.target.value);el('camera').onchange=e=>setCamera(Number(e.target.value));el('settings').onclick=togglePanel;el('close').onclick=togglePanel;
el('model').onchange=async e=>{try{el('modelStatus').textContent='Loading…';await car.loadModel(Array.from(e.target.files));el('modelStatus').textContent='Custom car loaded';}catch(err){console.error(err);el('modelStatus').textContent=err.message;}};
for(let i=0;i<4;i++)el('wheels').appendChild(document.createElement('i'));
const tireFX=createTireEffects(scene,track,vehicle,renderer);
function cameraStep(dt,pose){
 const p=pose.p,f=V(0,0,1).applyQuaternion(pose.q);f.y=0;f.normalize();if(f.lengthSq()<.1)f.set(0,0,1);
 const velocity=vehicle.body.linvel(),v=V(velocity.x,0,velocity.z),speed=v.length(),bodyYaw=Math.atan2(f.x,f.z);
 const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)),courseYaw=speed>1?Math.atan2(v.x,v.z):bodyYaw;
 const courseWeight=T.MathUtils.smoothstep(speed,1.5,8)*.55;
 const courseOffset=v.dot(f)>0?T.MathUtils.clamp(wrap(courseYaw-bodyYaw),-.85,.85)*courseWeight:0;
 const targetYaw=bodyYaw+courseOffset;let desired,look;
 if(camMode===3){inspectLight.position.copy(p).add(V(5,8,7).applyQuaternion(pose.q));inspectLight.target.position.copy(p);desired=p.clone().add(V(5.5,2.4,6.3).applyQuaternion(pose.q));look=p.clone().add(V(0,.35,0));}
 else if(camMode===2){desired=p.clone().add(V(0,.61,2.05).applyQuaternion(pose.q));look=desired.clone().addScaledVector(f,17);look.y+=.15;}
 else{
  const high=camMode===1;
  if(!camReady){camYaw=targetYaw;camHeight=p.y;camShake=0;}
  // Persistent orbit independent from chassis yaw, especially during countersteer.
  const yawLag=wrap(targetYaw-camYaw);camYaw+=yawLag*(1-Math.exp(-dt*(speed<2?5:3.5)));
  const dir=V(Math.sin(camYaw),0,Math.cos(camYaw)),right=V(dir.z,0,-dir.x);
  camHeight=T.MathUtils.lerp(camHeight,p.y,1-Math.exp(-dt*5.2));
  camWeight=T.MathUtils.lerp(camWeight,T.MathUtils.clamp((vehicle.longitudinalAccel||0)*.10,-.44,.58),1-Math.exp(-dt*5.5));
  const yawRate=vehicle.body.angvel().y,steer=vehicle.steer,sideOffset=T.MathUtils.clamp(yawRate*.32,-.55,.55);
  const ahead=V(Math.sin(camYaw+T.MathUtils.clamp(steer*.30,-.20,.20)),0,Math.cos(camYaw+T.MathUtils.clamp(steer*.30,-.20,.20)));
  desired=V(p.x,camHeight,p.z).addScaledVector(dir,-(high?9.8:6.7)-Math.min(speed*.034,1.2)-camWeight).addScaledVector(right,-sideOffset);
  desired.y+=high?6.5:2.38;
  look=V(p.x,p.y,p.z).addScaledVector(ahead,high?3.9:4.7);look.y+=high?.55:1.0;
  // Damped, bounded reaction to actual contacts and sudden body impulses.
  const bump=Math.max(...vehicle.wheels.map(w=>w.bump||0));camShake=Math.max(camShake*Math.exp(-dt*8),Math.min(.85,(vehicle.impact||0)*.75+bump*.14));camPhase+=dt*31;
  desired.y+=Math.sin(camPhase)*camShake*.14;desired.addScaledVector(right,Math.sin(camPhase*.73)*camShake*.075);
  const pivot=p.clone().add(V(0,.7,0)),rayDir=desired.clone().sub(pivot),len=rayDir.length();rayDir.normalize();const hit=world.castRay(new R.Ray(pivot,rayDir),len,true,undefined,undefined,undefined,vehicle.body);if(hit){const toi=hit.timeOfImpact??hit.toi;desired.copy(pivot).addScaledVector(rayDir,Math.max(.7,toi-.32));}
 }
 const blend=1-Math.exp(-dt*(camMode===2?18:9));if(!camReady){camera.position.copy(desired);focus.copy(look);camReady=true;}else{camera.position.lerp(desired,blend);focus.lerp(look,1-Math.exp(-dt*10));}
 camera.lookAt(focus);const fov=(camMode===1?61:60)+Math.min(10,speed*.32);camera.fov=T.MathUtils.lerp(camera.fov,fov,1-Math.exp(-dt*3));camera.updateProjectionMatrix();car.root.visible=true;
}
function hud(now,pose){frames++;if(now-fpsAt>500){fps=Math.round(frames*1000/(now-fpsAt));frames=0;fpsAt=now;}el('speed').textContent=String(Math.round(vehicle.speed||0)).padStart(3,'0');el('gear').textContent=vehicle.gear<0?'R':vehicle.gear;el('rpm').style.width=(vehicle.rpm/7400*100)+'%';el('surface').textContent=track.surface(pose.p.x,pose.p.z).name;el('status').textContent=fps+' FPS  /  '+vehicle.wheels.filter(w=>w.contact).length+' CONTACTS';Array.from(el('wheels').children).forEach((e,i)=>{const w=vehicle.wheels[i];e.style.background=w.contact?'#eb8b50':'#5c4c48';e.style.transform='scaleX('+T.MathUtils.clamp(w.load/5000,.13,1)+')';});}
function loop(now){requestAnimationFrame(loop);const dt=Math.min(.10,Math.max(0,(now-last)/1000));last=now;acc+=dt;const input=readInput();let steps=0;while(acc>=STEP&&steps++<12){vehicle.step(STEP,input);world.step();vehicle.afterStep();acc-=STEP;}if(steps>=12)acc=0;const pose=vehicle.pose(acc/STEP);const up=V(0,1,0).applyQuaternion(pose.q);if(up.y<.22||pose.p.y<track.height(pose.p.x,pose.p.z)-4)fallen+=dt;else fallen=0;if(fallen>2){reset();return;}
 car.update(pose,input);cameraStep(dt,pose);tireFX.update(dt);lightTick+=dt;if(lightTick>.1){district.updateLights(pose.p);lightTick=0;}hud(now,pose);graphics.render(dt);}
const bundled=[impalaFbx(),impalaAtlas()];el('loadText').textContent='Loading 1979 Chevrolet Impala…';await car.loadModel(bundled);vehicle.reset();el('modelStatus').textContent='1979 Chevrolet Impala / Civil 1024²';
district.updateLights(vehicle.current.p);window.nightshift={vehicle,track,world,renderer,car,district,tireFX,camera,readInput,steeringLimit,build:'20261225n'};el('loading').hidden=true;requestAnimationFrame(loop);