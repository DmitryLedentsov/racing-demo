import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import R from 'rapier';
import {Vehicle} from '../vehicle.js';
import {createImpacts} from '../impacts.js';
import {createDamage} from '../damage.js';

await R.init();
const dt=1/120,idle={gas:0,steer:0,reverse:0,hand:false};
const track={height:()=>0,spawn:{x:0,z:0,yaw:0},surface:()=>({grip:1})};
function fixture(t){
 const scene=new T.Scene(),world=new R.World({x:0,y:-9.81,z:0});
 t.after(()=>world.free());
 world.timestep=dt;
 world.createCollider(R.ColliderDesc.cuboid(200,.2,200).setTranslation(0,-.2,0));
 const original=new T.BoxGeometry(1.75,.7,4.2,8,4,20);
 const entries=[0,1].map(id=>{
  const vehicle=new Vehicle(world,track);
  vehicle.reset({x:0,z:id*22,yaw:0});
  const body=new T.Group();
  body.add(new T.Mesh(original));
  const wheels=vehicle.wheels.map(()=>{
   const pivot=new T.Group(),spin=new T.Group();
   const g=new T.CylinderGeometry(.34,.34,.22).rotateZ(Math.PI/2);
   g.computeBoundingBox();
   const mesh=new T.Mesh(g);mesh.layers.set(1);
   spin.add(mesh);pivot.add(spin);return pivot;
  });
  return {vehicle,view:{parts:{body,wheels},refreshContact(){}}};
 });
 const [a,b]=entries.map(e=>e.vehicle);
 const damage=createDamage(world,scene,entries);
 const impacts=createImpacts(world);
 function step(count){
  for(let i=0;i<count;i++){
   for(const v of [a,b])v.step(dt,idle);
   world.step();impacts.scan([a,b],dt,damage.record);damage.step(dt);
   for(const v of [a,b])v.afterStep();
  }
  damage.update();
 }
 function strike(x=.8,z=1.6){
  const point=new T.Vector3(x,.1,z).applyQuaternion(a.current.q).add(a.current.p);
  damage.record({a,point,normal:new T.Vector3(1,0,0),impulse:15000});
  damage.step(dt);damage.update();
 }
 const geometry=i=>entries[i].view.parts.body.children[0].geometry;
 step(65);
 return {world,scene,a,b,damage,step,strike,geometry,original,entries};
}

test('Off preserves shared FBX data, Visual isolates dents and broken lamps and repairs exactly',t=>{
 const {damage,geometry,original,strike,a,b}=fixture(t);
 strike();assert.equal(geometry(0),original);
 damage.setMode('visual');strike(.8,1.9);
 assert.notEqual(geometry(0),original);
 assert.equal(geometry(1),original);
 assert.notDeepEqual(geometry(0).attributes.position.array,original.attributes.position.array);
 assert.equal(a.lampHealth.y,0);assert.equal(b.lampHealth.y,1);
 for(let i=0;i<10;i++)strike();
 assert.equal(damage.looseCount,0);
 assert.ok(a.wheels.every(w=>!w.wear&&!w.detached));
 const pos=geometry(0).attributes.position,base=original.attributes.position;
 for(let i=0;i<pos.count;i++)assert.ok(Math.abs(pos.getX(i)-base.getX(i))<.391);
 damage.setMode('off');
 assert.equal(geometry(0),original);
 assert.equal(a.lampHealth.y,1);
 assert.ok(a.scars.every(s=>s.w===0));
});

test('Full loses support and spawns one rolling collider on the car layer, repair clears it',t=>{
 const {damage,strike,scene,world,entries,a,step}=fixture(t);
 const bodies=world.bodies.len(),wheel=a.wheels[1],pivot=entries[0].view.parts.wheels[1];
 damage.setMode('full');
 strike();assert.ok(wheel.wear>.4&&!wheel.detached);
 step(10);assert.ok(Math.abs(wheel.angle)>.01);
 a.body.setLinvel({x:0,y:0,z:7},true);wheel.omega=20;
 strike();strike();assert.ok(wheel.detached&&!pivot.visible);
 assert.equal(world.bodies.len(),bodies+1);
 const mesh=scene.children[0],start=mesh.position.clone(),q=mesh.quaternion.clone();
 assert.equal(mesh.layers.mask,2);
 step(70);
 assert.ok(mesh.position.distanceTo(start)>1&&q.angleTo(mesh.quaternion)>.1);
 assert.ok(!wheel.contact&&wheel.load===0&&wheel.slip===0);
 assert.ok(a.wheels.some(w=>w.contact));
 damage.repair();assert.ok(!wheel.detached&&pivot.visible);
 assert.equal(world.bodies.len(),bodies);assert.equal(scene.children.length,0);
 step(160);assert.ok(a.wheels.every(w=>w.contact));
});

test('rival impacts deform both cars separately and expired debris stays detached',t=>{
 const {damage,geometry,original,scene,a,b}=fixture(t);
 damage.setMode('full');
 b.body.setTranslation({x:1.7,y:a.current.p.y,z:0},true);
 for(let i=0;i<2;i++){
  damage.record({a,b,point:new T.Vector3(.84,.6,1.5),normal:new T.Vector3(1,0,0),impulse:15500});
  damage.step(dt);
 }
 assert.notEqual(geometry(0),original);assert.notEqual(geometry(1),original);
 assert.notEqual(geometry(0),geometry(1));
 assert.ok(a.wheels[1].detached&&b.wheels[0].detached);
 assert.equal(damage.looseCount,2);
 damage.step(16);assert.equal(scene.children.length,0);assert.ok(b.wheels[0].detached);
});

test('real Rapier impacts at a pole dent the struck panel and ordinary road contact does not',t=>{
 const {world,a,damage,step,original,geometry}=fixture(t);
 damage.setMode('full');step(50);
 assert.equal(geometry(0),original);
 a.configureBody(2.07,5.57);
 world.createCollider(R.ColliderDesc.cylinder(2,.25).setTranslation(.8,1,4.15));
 a.body.setLinvel({x:0,y:0,z:9},true);step(60);
 assert.notEqual(geometry(0),original);
 assert.ok(a.wheels[1].wear>0);assert.equal(a.wheels[3].wear,0);
 assert.equal(damage.looseCount,0);
});

test('repeated side impacts with a fixed obstacle accumulate at one suspension mount',t=>{
 const {world,a,damage,step}=fixture(t);
 damage.setMode('full');
 const start=a.current.p.clone();
 world.createCollider(R.ColliderDesc.cylinder(2,.25).setTranslation(2.45,1,1.35));
 for(let i=0;i<4&&!damage.looseCount;i++){
  a.body.setTranslation(start,true);
  a.body.setRotation(new T.Quaternion(),true);
  a.body.setAngvel(new T.Vector3(),true);
  a.body.setLinvel({x:19,y:0,z:0},true);
  step(55);
  if(!i)assert.ok(a.wheels[1].wear>0&&!a.wheels[1].detached);
 }
 assert.equal(damage.looseCount,1);
 assert.ok(a.wheels[1].detached&&!a.wheels[1].contact);
 assert.ok(a.wheels.every((w,i)=>i===1||!w.detached));
});

test('strength scales dents and suspension wear without repairing previous hits',t=>{
 const {damage,geometry,original,strike,a}=fixture(t);
 damage.setMode('full');
 const maxDent=()=>{
  const pos=geometry(0).attributes.position,base=original.attributes.position;
  let max=0;
  for(let i=0;i<pos.count;i++)max=Math.max(max,Math.abs(pos.getX(i)-base.getX(i)));
  return max;
 };
 const samples=[];
 for(const value of [.5,1,1.75,4]){
  damage.repair();damage.setMultiplier(value);strike();
  samples.push({depth:maxDent(),wear:a.wheels[1].wear});
 }
 assert.ok(samples[0].depth<samples[1].depth&&samples[1].depth<samples[2].depth&&samples[2].depth<samples[3].depth);
 assert.ok(samples[0].wear<samples[1].wear&&samples[1].wear<samples[2].wear);
 assert.equal(samples[3].wear,1);assert.equal(damage.looseCount,1);
 damage.setMultiplier(.5);
 assert.equal(maxDent(),samples[3].depth);assert.ok(a.wheels[1].detached);
 assert.throws(()=>damage.setMultiplier(NaN),RangeError);
 assert.throws(()=>damage.setMultiplier(8),RangeError);
 damage.setMode('visual');damage.setMultiplier(4);strike();
 assert.equal(damage.looseCount,0);assert.ok(a.wheels.every(w=>!w.wear));
});

test('replacing the player model preserves rival dents and detached wheels',t=>{
 const {damage,geometry,original,a,b}=fixture(t);
 damage.setMode('full');damage.setMultiplier(3);
 b.body.setTranslation({x:1.7,y:a.current.p.y,z:0},true);
 damage.record({a,b,point:new T.Vector3(.84,.6,1.5),normal:new T.Vector3(1,0,0),impulse:15500});
 damage.step(dt);assert.equal(damage.looseCount,2);
 damage.repair(a);
 assert.equal(geometry(0),original);assert.notEqual(geometry(1),original);
 assert.ok(!a.wheels[1].detached&&b.wheels[0].detached);
 assert.equal(damage.looseCount,1);
});

test('Longitudinal impacts buckle the upper front and rear overhang inward and upward',t=>{
 const {damage,original,geometry,a}=fixture(t);
 damage.setMode('visual');
 for(const end of [1,-1]){
  damage.repair();
  const q=new T.Quaternion().copy(a.body.rotation());
  const point=new T.Vector3(0,.05,end*1.91).applyQuaternion(q).add(a.body.translation());
  const normal=new T.Vector3(0,0,-end).applyQuaternion(q);
  damage.record({a,point,normal,impulse:a.mass*12});
  damage.step(dt);
  const base=original.attributes.position,pos=geometry(0).attributes.position;
  let folded=0;
  for(let i=0;i<base.count;i++){
   const z=base.getZ(i),dy=pos.getY(i)-base.getY(i),dz=pos.getZ(i)-z;
   if(base.getY(i)>.3&&end*z>1&&end*z<1.8&&Math.abs(base.getX(i))<.4){
    assert.ok(dy>.02&&end*dz<0);folded++;
   }
   if(end*z<-.5)assert.equal(dz,0);
   assert.ok(Math.hypot(pos.getX(i)-base.getX(i),dy,dz)<.391);
  }
  assert.ok(folded>0);
 }
 damage.repair();assert.equal(geometry(0),original);
});

 test('catastrophic damage disables propulsion until repair, but visual mode does not',t=>{
 const {a,b,damage}=fixture(t);
 const hit=()=>{damage.record({a,point:new T.Vector3(0,.6,1.9),normal:new T.Vector3(0,0,-1),impulse:a.mass*25});damage.step(dt);};
 damage.setMode('visual');hit();assert.equal(a.disabled,false);
 damage.setMode('full');hit();assert.equal(a.disabled,true);assert.equal(b.disabled,false);
 for(const input of [{...idle,gas:1},{...idle,reverse:1}]){
  a.throttle=1;a.step(dt,input);assert.equal(a.throttle,0);assert.equal(a.rpm,0);
 }
 damage.repair(a);assert.equal(a.disabled,false);assert.equal(a.structuralDamage,0);
 a.step(dt,{...idle,gas:1});assert.ok(a.throttle>0);
});

test('Full compresses physical front only; repair restores collider and mass',t=>{
 const {a,damage}=fixture(t),handle=a.collider.handle,mass=a.body.mass();
 const hit=()=>{
  const q=new T.Quaternion().copy(a.body.rotation());
  damage.record({a,point:new T.Vector3(0,.15,1.91).applyQuaternion(q).add(a.body.translation()),normal:new T.Vector3(0,0,-1).applyQuaternion(q),impulse:a.mass*12});
  damage.step(dt);
 };
 damage.setMode('visual');hit();assert.ok(Math.abs(a.collider.halfExtents().z-1.91)<1e-5);
 damage.setMode('full');hit();assert.ok(a.collider.halfExtents().z<1.85);
 assert.equal(a.crushBounds.min[2],-1.91);assert.equal(a.collider.handle,handle);
 assert.ok(Math.abs(a.body.mass()-mass)<1e-4);
 damage.repair();assert.ok(Math.abs(a.collider.halfExtents().z-1.91)<1e-5);
});

test('only a hard impact removes the facing window, repair restores its buffer',t=>{
 const {a,entries,damage,scene}=fixture(t);
 const [front,rear]=['Windshield','Rear glass'].map(name=>{
  const mesh=new T.Mesh(new T.PlaneGeometry(1,.4));mesh.name=name;
  entries[0].view.parts.body.add(mesh);return mesh;
 });
 const f=front.geometry,r=rear.geometry;
 damage.setMode('visual');
 for(const speed of [3,9]){
  const point=new T.Vector3(0,.1,2).applyQuaternion(a.current.q).add(a.current.p);
  damage.record({a,point,normal:new T.Vector3(0,0,1),impulse:a.mass*speed});
  damage.step(dt);
  assert.equal(front.geometry===f,speed===3);
  assert.equal(rear.geometry,r);
 }
 assert.ok(scene.children.some(o=>o.isInstancedMesh));
 damage.repair();assert.equal(front.geometry,f);assert.equal(scene.children.length,0);
});
