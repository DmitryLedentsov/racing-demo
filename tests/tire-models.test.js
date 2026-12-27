import test from 'node:test';
import assert from 'node:assert/strict';
import {tireForces,prepareTire} from '../tire-models.js';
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

test('prepared tire preserves combined forces and longitudinal-only evaluation',()=>{
 for(const model of ['brush','pacejka'])for(const front of [true,false])
 for(const capacity of [0,100,4000])for(const alpha of [-1,-.1,0,.1,1])
 for(const surface of [{},{slipScale:1.4,angleScale:1.8}]){
  const prepared=prepareTire(model,alpha,capacity,front,surface);
  for(const slip of [-3,-.2,0,.2,3]){
   const x=slip/(.12*(surface.slipScale??1)),y=-Math.tan(alpha)/((front?.043:.052)*(surface.angleScale??1));
   const r=Math.hypot(x,y),u=1.5*r,q=Math.min(1,r/3);
   const magnitude=model==='pacejka'?Math.sin(Math.atan(u-.2*(u-Math.atan(u)))):1-(1-q)**3;
   const scale=capacity*magnitude/r;
   const expected=capacity>0&&r?{fx:x*scale,fy:y*scale}:{fx:0,fy:0};
   assert.deepEqual(prepared.forces(slip),expected);
   assert.equal(prepared.forceX(slip),expected.fx);
  }
 }
});
