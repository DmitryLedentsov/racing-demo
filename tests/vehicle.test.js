import test from 'node:test';import assert from 'node:assert/strict';import R from 'rapier';import {Vehicle,steeringLimit,simulationDefaults} from '../vehicle.js';await R.init();
function sim(){const world=new R.World({x:0,y:-9.81,z:0});world.timestep=1/120;world.createCollider(R.ColliderDesc.cuboid(200,.2,200).setTranslation(0,-.2,0));const track={spawn:{x:0,z:0,yaw:0},height:()=>0,surface:()=>({name:'ASPHALT',grip:1})};const vehicle=new Vehicle(world,track);world.step();vehicle.reset();const step=(n,input={})=>{for(let i=0;i<n;i++){vehicle.step(1/120,{gas:0,reverse:0,steer:0,hand:false,...input});world.step();vehicle.afterStep();}};return {vehicle,world,step};}
test('four springs support the chassis at rest',()=>{const {vehicle,step,world}=sim();try{step(360);assert.equal(vehicle.wheels.filter(w=>w.contact).length,4);assert.ok(vehicle.body.translation().y>.4&&vehicle.body.translation().y<.85);assert.ok(Math.abs(vehicle.body.linvel().y)<.2);assert.ok(vehicle.wheels.every(w=>w.load>1000&&w.load<5500));}finally{world.free();}});
test('accelerates, steers and brakes without teleporting',()=>{const {vehicle,step,world}=sim();try{step(240);step(360,{gas:1});assert.ok(vehicle.body.linvel().z>8);const before=vehicle.speed;step(100,{gas:1,steer:.6});assert.ok(Math.abs(vehicle.body.rotation().y)>.02);step(120,{reverse:1});assert.ok(vehicle.speed<before+5);assert.ok(Number.isFinite(vehicle.body.translation().y));}finally{world.free();}});
test('high speed straight and steering reversals remain upright',()=>{const {vehicle,step,world}=sim();try{step(240);vehicle.body.setLinvel({x:0,y:0,z:32},true);let maxTilt=0;for(let i=0;i<24;i++){step(30,{gas:.45,steer:i<4?0:i%4<2?.85:-.85});const q=vehicle.body.rotation();const upY=1-2*(q.x*q.x+q.z*q.z);maxTilt=Math.max(maxTilt,Math.acos(Math.max(-1,Math.min(1,upY))));assert.ok(upY>.7,'chassis should remain upright in high-speed lane changes');}assert.ok(maxTilt<.7);assert.ok(vehicle.speed>65);}finally{world.free();}});

test('technical driving: generous lock and strong low-speed lateral recovery',()=>{assert.ok(steeringLimit(5,2.14)>.65);assert.ok(steeringLimit(11.1,2.14)>.42);assert.ok(steeringLimit(16.7,2.14)>.25);const {vehicle,step,world}=sim();try{step(240);vehicle.body.setLinvel({x:4,y:0,z:8},true);step(60);const b=vehicle.body,q=b.rotation(),v=b.linvel();const side=v.x*(1-2*(q.y*q.y+q.z*q.z))+v.z*2*(q.x*q.z-q.y*q.w);assert.ok(Math.abs(side)<1.5,'sideways slip must recover promptly');assert.ok(1-2*(q.x*q.x+q.z*q.z)>.8);}finally{world.free();}});

test('optional muscle-car launch squats on rear suspension and braking dives',()=>{const {vehicle,step,world}=sim();try{vehicle.tune.artificialWeightTransfer=true;step(360);let maxPitch=0,maxSquat=0;const measure=()=>{const q=vehicle.body.rotation();const pitch=2*(q.y*q.z-q.w*q.x);const w=vehicle.wheels;return {pitch,squat:(w[0].length+w[1].length-w[2].length-w[3].length)*.5};};for(let i=0;i<120;i++){step(1,{gas:1});const m=measure();maxPitch=Math.max(maxPitch,m.pitch);maxSquat=Math.max(maxSquat,m.squat);}let dive=0;for(let i=0;i<100;i++){step(1,{reverse:1});dive=Math.max(dive,-measure().pitch);}console.log('Suspension launch/brake', {launchDeg:Math.asin(maxPitch)*180/Math.PI,rearSquatCm:maxSquat*100,brakeDeg:Math.asin(dive)*180/Math.PI});assert.ok(maxPitch>.025,'launch must visibly pitch nose up');assert.ok(maxSquat>.045,'rear suspension must compress relative to front');assert.ok(dive>.020,'braking must visibly pitch nose down');step(480);const q=vehicle.body.rotation();assert.ok(1-2*(q.x*q.x+q.z*q.z)>.97,'suspension settles after input');}finally{world.free();}});

test('short-geared launch responds immediately and gains speed faster than old tuning',()=>{function run(old){const {vehicle,step,world}=sim();try{if(old){vehicle.tune.power=6200;vehicle.tune.launch=0;}step(360);step(6,{gas:1});const pedal=vehicle.throttle;step(54,{gas:1});const halfSecond=vehicle.body.linvel().z*3.6;step(60,{gas:1});const oneSecond=vehicle.body.linvel().z*3.6;const q=vehicle.body.rotation();assert.ok(1-2*(q.x*q.x+q.z*q.z)>.85);return {pedal,halfSecond,oneSecond};}finally{world.free();}}const old=run(true),now=run(false);console.log('Launch punch', {comparison:old,updated:now});assert.ok(now.pedal>.85,'throttle responds within 50 ms');assert.ok(now.halfSecond>old.halfSecond*1.12,'faster initial pull');assert.ok(now.oneSecond>old.oneSecond*1.08);});

test('arcade steering responds promptly at technical racing speeds',()=>{for(const km of [25,40,60]){const {vehicle,step,world}=sim();try{step(360);vehicle.body.setLinvel({x:0,y:0,z:km/3.6},true);step(6,{steer:1});const ratio=vehicle.steer/steeringLimit(km/3.6,2.69,vehicle.tune.steer);assert.ok(ratio>.48&&ratio<.83,'progressive steering take-up, no snap');step(54,{steer:1});const q=vehicle.body.rotation(),heading=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));console.log('Turn response', {km,headingDeg:heading*180/Math.PI,steerDeg:vehicle.steer*180/Math.PI});assert.ok(heading>.20,'car heading must respond, not just wheel angle');assert.ok(1-2*(q.x*q.x+q.z*q.z)>.8);}finally{world.free();}}});

test('arcade turn-in changes the trajectory at 40–80 km/h without spinning out',()=>{for(const km of [40,60,80]){const {vehicle,step,world}=sim();try{step(360);vehicle.body.setLinvel({x:0,y:0,z:km/3.6},true);step(120,{steer:1,gas:.3});const q=vehicle.body.rotation(),p=vehicle.body.translation(),vel=vehicle.body.linvel();const heading=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));const course=Math.atan2(vel.x,vel.z),slip=Math.abs(Math.atan2(Math.sin(heading-course),Math.cos(heading-course)));console.log('Arcade turn-in',{km,headingDeg:heading*180/Math.PI,courseDeg:course*180/Math.PI,slipDeg:slip*180/Math.PI,speed:vehicle.speed,x:p.x});assert.ok(heading>.42,'heading response must exceed previous ~19 degrees');assert.ok(course>.19&&p.x>.8,'actual trajectory must turn');assert.ok(slip<.65,'not just spinning the body');assert.ok(vehicle.speed>km*.55,'avoid excessive scrub');assert.ok(1-2*(q.x*q.x+q.z*q.z)>.8);}finally{world.free();}}});
test('driven wheels develop angular velocity under throttle',()=>{const {vehicle,step,world}=sim();try{step(360);step(18,{gas:1});assert.ok(vehicle.wheels.slice(2).every(w=>w.omega>0));assert.ok(vehicle.wheels.slice(0,2).every(w=>w.launchSmoke===0));step(360,{gas:1});assert.ok(vehicle.wheels.every(w=>Number.isFinite(w.omega)));}finally{world.free();}});

test('mass and direction change remain bounded in a full-lock corner and reversal',()=>{for(const km of [40,60,80]){const {vehicle,step,world}=sim();try{step(360);vehicle.body.setLinvel({x:0,y:0,z:km/3.6},true);let maxYaw=0,maxRoll=0,maxAccel=0,lastYaw=0;for(let i=0;i<120;i++){step(1,{steer:1,gas:.3});const w=vehicle.body.angvel(),q=vehicle.body.rotation();maxYaw=Math.max(maxYaw,Math.abs(w.y));maxRoll=Math.max(maxRoll,Math.abs(w.z));maxAccel=Math.max(maxAccel,Math.abs(w.y-lastYaw)*120);lastYaw=w.y;}const vel=vehicle.body.linvel(),course=Math.atan2(vel.x,vel.z),turnSpeed=vehicle.speed;for(let i=0;i<120;i++){step(1,{steer:-1,gas:.3});const w=vehicle.body.angvel();maxYaw=Math.max(maxYaw,Math.abs(w.y));maxAccel=Math.max(maxAccel,Math.abs(w.y-lastYaw)*120);lastYaw=w.y;}console.log('Mass review',{km,courseDeg:course*180/Math.PI,turnSpeed,maxYaw,maxRoll,maxAccel});assert.ok(course>.28&&course<1.17,'course change without exaggerated pivot');assert.ok(maxYaw<2.1,'bounded yaw');assert.ok(maxAccel<20,'bounded steering reversal acceleration');assert.ok(turnSpeed>km*.55);}finally{world.free();}}});

// In free flight there is no tire contact to mask unintended brake torque.
test('disabled vehicle coasts with no pedal, but retains driver braking',()=>{
 const {vehicle,world}=sim();try{
  vehicle.structuralDamage=1;vehicle.throttle=1;
  vehicle.body.setTranslation({x:0,y:10,z:0},true);
  vehicle.body.setLinvel({x:0,y:0,z:15},true);
  for(const w of vehicle.wheels)w.omega=15/vehicle.radius;
  const initial=vehicle.wheels[0].omega;
  const input={gas:0,reverse:0,steer:0,hand:false};
  vehicle.step(1/120,input);
  assert.equal(vehicle.throttle,0);assert.equal(vehicle.rpm,0);
  assert.ok(vehicle.wheels.every(w=>w.omega>initial-1),'failure must not apply service brakes');
  const before=vehicle.wheels[0].omega;
  vehicle.step(1/120,{...input,reverse:1});
  assert.ok(vehicle.wheels[0].omega<before-1,'driver can still brake');
  const rear=vehicle.wheels[2].omega;
  vehicle.step(1/120,{...input,hand:true});
  assert.ok(vehicle.wheels[2].omega<rear-1,'handbrake remains available');
 }finally{world.free();}
});

// Steering on a zero-grip surface cannot create lateral acceleration or yaw.
test('steering cannot generate chassis yaw or side impulse without tire grip',()=>{
 const {vehicle,world,step}=sim();try{
  step(360);vehicle.track.surface=()=>({name:'ZERO GRIP',grip:0});
  vehicle.body.setLinvel({x:0,y:0,z:15},true);
  vehicle.body.setAngvel({x:0,y:0,z:0},true);
  step(60,{steer:1});
  assert.ok(vehicle.wheels.some(w=>w.contact));
  assert.ok(Math.abs(vehicle.body.linvel().x)<.05);
  assert.ok(Math.abs(vehicle.body.angvel().y)<.05);
 }finally{world.free();}
});

test('zero-grip yaw is not corrected by a steering stability torque',()=>{
 const {vehicle,world,step}=sim();try{
  step(360);vehicle.track.surface=()=>({name:'ZERO GRIP',grip:0});
  vehicle.body.setLinvel({x:0,y:0,z:15},true);
  vehicle.body.setAngvel({x:0,y:1,z:0},true);
  const before=vehicle.body.angvel().y;
  vehicle.step(1/120,{gas:0,reverse:0,steer:0,hand:false});
  assert.ok(vehicle.wheels.filter(w=>w.contact).length>=3);
  assert.ok(Math.abs(vehicle.body.angvel().y-before)<1e-5);
 }finally{world.free();}
});

// With the assist off, every tire impulse must use the actual contact point.
test('artificial weight transfer is opt-in and changes tire impulse points',()=>{
 const {vehicle,world,step}=sim();try{
  Object.assign(vehicle.tune,simulationDefaults);
  assert.equal(vehicle.tune.artificialWeightTransfer,false);
  step(360);vehicle.body.setLinvel({x:0,y:0,z:8},true);
  const body=vehicle.body,original=body.applyImpulseAtPoint.bind(body),points=[];
  body.applyImpulseAtPoint=(impulse,point,wake)=>{points.push({x:point.x,y:point.y,z:point.z});original(impulse,point,wake);};
  const input={gas:1,reverse:0,steer:.3,hand:false};
  const atContact=p=>vehicle.wheels.some(w=>w.contact&&Math.hypot(p.x-w.point.x,p.y-w.point.y,p.z-w.point.z)<1e-6);
  vehicle.step(1/120,input);
  assert.equal(points.length,4);assert.ok(points.every(atContact));
  points.length=0;vehicle.tune.artificialWeightTransfer=true;
  vehicle.step(1/120,input);
  assert.equal(points.length,12);assert.ok(points.some(p=>!atContact(p)));
  points.length=0;vehicle.tune.artificialWeightTransfer=false;
  vehicle.step(1/120,input);assert.equal(points.length,4);assert.ok(points.every(atContact));
 }finally{world.free();}
});

// Imported body collision dimensions must not be smaller than the model.
test('simulation chassis uses full dimensions; arcade uses original collision envelope',()=>{
 const {vehicle,world}=sim();try{
  vehicle.configureBody(2.07,5.57);
  const original=vehicle.collider.halfExtents();
  assert.ok(Math.abs(original.x-2.07*.45)<1e-5);
  assert.ok(Math.abs(original.z-5.57*.46)<1e-5);
  assert.equal(vehicle.body.additionalSolverIterations(),0);
  assert.equal(vehicle.collider.contactSkin(),0);
  Object.assign(vehicle.tune,simulationDefaults);vehicle.reset();
  const half=vehicle.collider.halfExtents();
  assert.ok(Math.abs(half.x-2.07/2)<1e-5);
  assert.ok(Math.abs(half.z-5.57/2)<1e-5);
  assert.equal(vehicle.body.additionalSolverIterations(),2);
  assert.ok(Math.abs(vehicle.collider.contactSkin()-.005)<1e-6);
  assert.equal(vehicle.geometryConfig().width,2.07);
 }finally{world.free();}
});

// A model can configure physics using structured-cloneable data, without meshes.
test('vehicle geometry configuration preserves mounts and copies rival dimensions',()=>{
 const {vehicle,world}=sim();try{
  const rival=new Vehicle(world,vehicle.track);
  const wheels=[{x:-.9,z:1.6},{x:.9,z:1.6},{x:-.9,z:-1.5},{x:.9,z:-1.5}];
  const nominal=vehicle.nominalWheelY,oldY=vehicle.wheels.map(w=>w.mount.y);
  vehicle.configureGeometry({width:2.07,length:5.57,radius:.38,wheels});
  assert.equal(vehicle.nominalWheelY,nominal);
  assert.deepEqual(vehicle.wheels.map(w=>w.mount.y),oldY);
  assert.equal(vehicle.radius,.38);
  const config=structuredClone(vehicle.geometryConfig(2.07,5.57));
  rival.configureGeometry(config);
  assert.deepEqual(rival.geometryConfig(2.07,5.57),config);
  assert.ok(Math.abs(rival.collider.halfExtents().z-5.57*.46)<1e-5);
  config.wheels[0].x=99;
  assert.equal(rival.wheels[0].mount.x,-.9);
  assert.equal(vehicle.wheels[0].mount.x,-.9);
 }finally{world.free();}
});
