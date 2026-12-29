import test from 'node:test';
import assert from 'node:assert/strict';
import R from 'rapier';
import * as T from 'three';
import {Vehicle} from '../vehicle.js';
import {vehicleSpecs,profileFor,roadDrag} from '../vehicle-specs.js';
import {readFileSync} from 'node:fs';
import {botCommand,zoneAt} from '../race-core.js';
import {surfaces,createSurfaceWeather,weatherSurface,poolDepth} from '../surface-physics.js';
import {importedLampPositions} from '../car-import.js';
import {hitPane,breakWindow} from '../window-damage.js';
await R.init();

test('bundled FBX names select profiles without affecting arbitrary imports',()=>{
 assert.deepEqual(['1979 Chevrolet Impala.fbx','delthf.fbx','Quattro.FBX','retro.fbx'].map(profileFor),['impala','delta','quattro',null]);
});

test('every catalog FBX selects an explicit profile; generic names need context',()=>{
 const paths=JSON.parse(readFileSync(new URL('../assets/cars/catalog.json',import.meta.url)));
 const models=paths.filter(p=>/\.fbx$/i.test(p));
 assert.equal(models.length,14);
 assert.ok(models.every(p=>profileFor(p)),models.filter(p=>!profileFor(p)).join(', '));
 assert.equal(profileFor('model.fbx'),null);assert.equal(profileFor('Car.fbx'),null);
 assert.equal(profileFor('model.fbx',[{name:'niva_bodyshell_albedo.jpg'}]),'niva');
 assert.equal(profileFor('Car.fbx',[{name:'Car-red.webp'}]),'retro');
 for(const s of Object.values(vehicleSpecs))assert.ok(Number.isFinite(roadDrag(s))&&roadDrag(s)>0);
});

for(const [profile,s] of Object.entries(vehicleSpecs)){
 test(profile+' accelerates through all gears to its level-road equilibrium',t=>{
  const world=new R.World({x:0,y:-9.81,z:0});
  t.after(()=>world.free());
  world.timestep=1/120;
  world.createCollider(R.ColliderDesc.cuboid(200,.2,9000).setTranslation(0,-.2,0));
  const track={spawn:{x:0,z:0,yaw:0},height:()=>0,surface:()=>surfaces.asphalt};
  const v=new Vehicle(world,track);
  const wheels=[-1,1,-1,1].map((k,i)=>({x:k*s.width*.4,z:(i<2?1:-1)*s.wheelbase*.5}));
  v.configureGeometry({profile,width:s.width,length:s.length,radius:s.radius,wheels});
  world.step();v.reset();
  assert.ok(Math.abs(v.body.mass()-s.mass)<.001);
  const com=v.body.localCom();
  assert.ok(Math.abs(com.y+s.radius-v.nominalWheelY-s.cgHeight)<1e-5);
  assert.ok(Math.abs((com.z+s.wheelbase*.5)/s.wheelbase-s.frontWeight)<1e-5);
  assert.ok(Math.abs(v.springRate-v.tune.spring*(s.springScale??1))<.01);
  assert.ok(Math.abs(v.tireGrip-v.tune.grip*(s.gripScale??1))<.001);
  assert.equal(structuredClone(v.geometryConfig(s.width,s.length)).profile,profile);
  let hundred=null;const seen=new Set(),command={gas:1,reverse:0,steer:0,hand:false};
  for(let i=0;i<120*100;i++){
   v.step(world.timestep,command);world.step();v.afterStep();seen.add(v.gear);if(hundred==null&&v.speed>=100)hundred=(i+1)/120;
  }
  assert.equal(seen.size,s.gears.length);
  console.log(profile,{topKmh:+v.speed.toFixed(1),zeroTo100:hundred?.toFixed(2),gears:seen.size});
  assert.ok(Math.abs(v.speed-s.topKmh)<4,'km/h = '+v.speed);
  // A downhill overspeed is allowed. No direct clamp of chassis velocity.
  v.body.setLinvel({x:0,y:0,z:(s.topKmh+15)/3.6},true);
  v.step(world.timestep,command);world.step();
  assert.ok(v.body.linvel().z*3.6>s.topKmh+10);
 });
}

test('bot stays on throttle above the former limit on a clear straight',()=>{
 const track={center:()=>0,branch:()=>0,slope:()=>0,period:205};
 const pose={p:{x:0,z:100},velocity:{x:0,z:42},heading:0,yawRate:0,wheelbase:3,lock:.7};
 const bot={id:1,route:'main',aggression:.85};
 const input=botCommand({track,zone:zoneAt({z:100,speed:5},track),bot,pose});
 assert.equal(input.gas,1);assert.equal(input.reverse,0);
});

test('puddles, snow and manual wetness are reversible and spatially consistent',()=>{
 const w=createSurfaceWeather(),sample=x=>weatherSurface(surfaces.dirt,w,x,0,32);
 const dry=sample(0);w.cover=.9;
 const x=Array.from({length:200},(_,i)=>i/10-10).find(x=>poolDepth(x,0,w.cover)===1);
 assert.ok(Number.isFinite(x));assert.equal(sample(x).particle,'water');
 assert.ok(sample(x).grip<sample(0).grip&&sample(0).grip<dry.grip);
 w.cover=-1;assert.equal(sample(0).grip,surfaces.packedSnow.grip);
 assert.equal(weatherSurface(surfaces.grass,w,0,0,32).name,'SNOW');
 w.cover=0;assert.deepEqual(sample(0),dry);
});

test('front light positions use the outer lens instead of the trim or reflector',()=>{
 const group=new T.Group();
 for(const side of [-1,1]){
  const mesh=new T.Mesh(new T.BoxGeometry(.14,.08,.01).translate(side*.61,.1,1.81));
  mesh.name=side<0?'glassRHL_glass_':'glassLHL_glass_';group.add(mesh);
 }
 const trim=new T.Mesh(new T.BoxGeometry(1,1,1));trim.name='headlightL_black_';group.add(trim);
 const {head}=importedLampPositions(group);
 assert.ok(head[0].x<0&&head[1].x>0&&head.every(p=>Math.abs(p.z-1.815)<1e-5));
});

test('batched glass loses only the struck pane, preserving other cars',()=>{
 const g=new T.PlaneGeometry(1,1);
 g.userData.panes=[{start:0,count:3,name:'Windshield'},{start:3,count:3,name:'Rear glass'}];
 const m=new T.Mesh(g),rear=hitPane({x:0,z:-2},{x:0,z:1});
 breakWindow(m,g,rear);
 assert.notEqual(m.geometry,g);
 assert.deepEqual(m.geometry.index.array.slice(0,3),g.index.array.slice(0,3));
 assert.equal(new Set(m.geometry.index.array.slice(3)).size,1);
 assert.equal(new Set(g.index.array.slice(3)).size,3);
});
