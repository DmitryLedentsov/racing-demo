import test from 'node:test';
import assert from 'node:assert/strict';
import {tireForces} from '../tire-models.js';
import {stepWheel} from '../wheel-dynamics.js';
for(const model of ['brush','pacejka']){
 test(`${model}: friction circle, symmetry and zero load`,()=>{
  for(const slip of [-3,-.2,0,.2,3])for(const alpha of [-1,-.1,0,.1,1]){
   const f=tireForces(model,slip,alpha,4000),g=tireForces(model,-slip,-alpha,4000);
   assert.ok(Math.hypot(f.fx,f.fy)<=4000+1e-8);
   assert.ok(f.fx*slip>=0&&f.fy*alpha<=0);
   assert.ok(Math.abs(f.fx+g.fx)<1e-8&&Math.abs(f.fy+g.fy)<1e-8);
  }
  assert.deepEqual(tireForces(model,1,.2,0),{fx:0,fy:0});
 });
 test(`${model}: combined slip reduces cornering force`,()=>{
  assert.ok(Math.abs(tireForces(model,.5,.1,4000).fy)<Math.abs(tireForces(model,0,.1,4000).fy));
 });
 test(`${model}: implicit wheel solver balances torque`,()=>{
  const dt=1/120,radius=.32,omega=20,driveTorque=500,capacity=3500;
  const tireForce=s=>tireForces(model,s,.08,capacity).fx;
  const result=stepWheel({omega,speed:5,radius,driveTorque,capacity,tireForce,dt});
  assert.ok(Math.abs(1.6*(result.omega-omega)/dt+radius*result.force-driveTorque)<.01);
 });
}
