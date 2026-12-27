import test from 'node:test';
import assert from 'node:assert/strict';
import {stepWheel} from '../wheel-dynamics.js';
const base={omega:0,speed:0,radius:.34,dt:1/120};
test('airborne wheel accelerates from torque, without producing road force',()=>{
 const w=stepWheel({...base,driveTorque:320});assert.ok(Math.abs(w.omega-320*base.dt/1.6)<1e-5);assert.equal(w.force,0);
});
test('road reaction conserves wheel angular impulse and respects grip',()=>{
 const w=stepWheel({...base,driveTorque:1600,capacity:3000});assert.ok(w.force>0&&w.force<=3000);assert.ok(Math.abs(1.6*w.omega-(1600-.34*w.force)*base.dt)<1e-5);
});
test('free rolling wheel spins up from moving road, with opposing force',()=>{
 const w=stepWheel({...base,speed:12,capacity:4000});assert.ok(w.omega>0&&w.force<0);
});
test('locked brake holds zero without reversing, in either direction',()=>{
 for(const speed of [-10,10]){const w=stepWheel({...base,speed,capacity:4000,brakeTorque:2200});assert.equal(w.omega,0);assert.equal(w.force,-Math.sign(speed)*4000);}
});
test('reverse drive produces negative traction',()=>{
 const w=stepWheel({...base,driveTorque:-800,capacity:3000});assert.ok(w.omega<0&&w.force<0);
});

test('zero grip uses exact free spin and braking in both directions',()=>{
 for(const sign of [-1,1])for(const brakeTorque of [0,120,10000]){
  const omega=sign*10,driveTorque=sign*320,free=omega+driveTorque*base.dt/1.6;
  const expected=sign*Math.max(0,Math.abs(free)-brakeTorque*base.dt/1.6);
  const w=stepWheel({...base,omega,driveTorque,brakeTorque,capacity:0});
  assert.ok(Math.abs(w.omega-expected)<1e-12);
  assert.equal(w.force,0);
  assert.equal(w.slip,w.omega*base.radius/2);
 }
});

test('interpolated wheel speed reduces evaluations while balancing torque',()=>{
 for(const sign of [-1,1]){
  let calls=0;
  const tireForce=s=>{calls++;return 4200*Math.tanh(s*6);};
  const omega=sign*40,speed=sign*13,driveTorque=sign*150;
  const w=stepWheel({...base,omega,speed,driveTorque,capacity:4200,tireForce});
  assert.ok(calls<24);
  assert.ok(Math.abs((w.omega-omega)*1.6/base.dt+base.radius*w.force-driveTorque)<1e-5);
 }
});

test('closed-form legacy solver balances impulse across brake, saturation and reverse cases',()=>{
 for(const omega of [-120,-20,0,20,120])for(const speed of [-25,-2,0,2,25])for(const driveTorque of [-1600,0,1600])for(const brakeTorque of [0,90,2200]){
  const opts={...base,omega,speed,driveTorque,brakeTorque,capacity:3100};
  const a=stepWheel(opts),b=stepWheel({...opts,tireForce:s=>opts.capacity*s/.12});
  assert.ok(Math.abs(a.omega-b.omega)<.00001);
  assert.ok(Math.abs(a.force-b.force)<.025);
  const residual=(a.omega-omega)*1.6/base.dt+base.radius*a.force-driveTorque;
  assert.ok(a.omega===0?Math.abs(residual)<=brakeTorque+1e-5:Math.abs(residual+Math.sign(a.omega)*brakeTorque)<1e-5);
 }
});
