import test from 'node:test';
import assert from 'node:assert/strict';
import R from 'rapier';
import {Vehicle,defaults,simulationDefaults,arcadeOriginalDefaults} from '../vehicle.js';
import {Vehicle as Original} from './reference/original-vehicle.js';
import {makeTrack} from '../rural-data.js';
await R.init();
const zero={gas:0,reverse:0,steer:0,hand:false};
function run(Type,scenario){
 const world=new R.World({x:0,y:-9.81,z:0});world.timestep=1/120;
 world.createCollider(R.ColliderDesc.cuboid(200,.2,200).setTranslation(0,-.2,0));
 const v=new Type(world,{spawn:{x:0,z:0,yaw:0},height:()=>0,surface:()=>({name:'ROAD',grip:1})});
 try{
  function step(n,input={}){for(let i=0;i<n;i++){v.step(1/120,{...zero,...input});world.step();v.afterStep();}}
  if(Type===Vehicle)Object.assign(v.tune,arcadeOriginalDefaults);
  v.reset();step(360);scenario(v,step);
  const p=v.body.translation(),q=v.body.rotation(),vel=v.body.linvel();
  return {x:p.x,z:p.z,y:p.y,speed:Math.hypot(vel.x,vel.z)*3.6,yaw:Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y)),pitch:2*(q.y*q.z-q.w*q.x)};
 }finally{world.free();}
}
for(const [label,scenario] of [
 ['launch 1s',(v,step)=>step(120,{gas:1})],
 ['launch 3s',(v,step)=>step(360,{gas:1})],
 ...[40,60,80].map(km=>['turn '+km,(v,step)=>{v.body.setLinvel({x:0,y:0,z:km/3.6},true);step(120,{gas:.3,steer:1});}]),
 ['countersteer',(v,step)=>{v.body.setLinvel({x:0,y:0,z:16},true);step(120,{gas:.3,steer:1});step(120,{gas:.3,steer:-1});}],
 ['braking',(v,step)=>{v.body.setLinvel({x:0,y:0,z:16},true);step(120,{reverse:1});}]
])test('Arcade original: '+label,()=>{const old=run(Original,scenario),now=run(Vehicle,scenario);console.log(label,{old,now});for(const k of Object.keys(old))assert.ok(Math.abs(old[k]-now[k])<=.06+Math.abs(old[k])*.06,k+': '+old[k]+' vs '+now[k]);});
test('arcade uses original dry grip; simulation retains new profiles',()=>{const t=makeTrack(),z=100;assert.equal(defaults.physicsPreset,'arcade');assert.equal(simulationDefaults.physicsPreset,'simulation');assert.equal(t.arcadeSurface(t.center(z),z).grip,1);assert.equal(t.arcadeSurface(t.branch(z),z).grip,.91);assert.equal(t.surface(t.center(z),z).grip,.7);});

test('arcade dry override and map grass use calibrated grip; wet and ice remain distinct',()=>{
 const t=makeTrack(),z=100,x=t.center(z);
 for(const [name,expected] of [['dirt',1],['gravel',.91],['ice',.08]]){
  t.weather.override=name;assert.ok(Math.abs(t.arcadeSurface(x,z,0,defaults.grassBoost).grip-expected)<1e-9);
 }
 t.weather.override='grass';const dry=t.arcadeSurface(x,z,0,defaults.grassBoost).grip;
 assert.ok(dry>=.70+defaults.grassBoost&&dry<=.75+defaults.grassBoost);
 t.weather.wetness=1;assert.equal(t.arcadeSurface(x,z,0,defaults.grassBoost).grip,.3);
});
