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
