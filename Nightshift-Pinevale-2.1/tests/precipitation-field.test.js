import test from 'node:test';
import assert from 'node:assert/strict';
import {createAirflow} from '../airflow.js';
import {createPrecipitationField,PRECIP_HALF} from '../precipitation-field.js';
function rng(){let seed=17;return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);}
const eye=(x=0,y=2,z=0)=>({x,y,z});

test('rain and snow use terminal speeds and true world wind; density is independent',()=>{
 const air=createAirflow({enabled:true,speed:9,direction:90,gust:0}),f=createPrecipitationField(air,{random:rng()});
 f.set('rain',1,1,true);f.update(0,eye());assert.equal(f.count,3600);
 assert.ok(f.velocity[0]>8.9&&f.velocity[1]<-5);
 const before=f.position[0];f.update(.05,eye());assert.ok(Math.abs(f.position[0]-before-.45)<1e-4);
 f.set('rain',1,2,true);f.update(0,eye());assert.equal(f.count,7200);
 f.set('snow',1,1,true);f.update(0,eye());assert.equal(f.count,2000);assert.ok(f.velocity[1]<-.6&&f.velocity[1]>-2.2);
 f.set('snow',1,0,true);f.update(0,eye());assert.equal(f.count,0);
 f.set('rain',1,1,false);f.update(.1,eye());assert.equal(f.count,0);
});
test('7200 drops remain uniformly distributed during long high-speed motion, not at screen edges',()=>{
 const air=createAirflow({enabled:true,speed:16,direction:90,gust:0}),f=createPrecipitationField(air,{random:rng()});
 f.set('rain',1,2,true);
 for(let i=0;i<600;i++){
  f.update(1/60,eye(i*.12,3,i*.75));
  assert.equal(f.count,7200);
 }
 const histX=Array(8).fill(0),histZ=Array(8).fill(0);
 for(let i=0;i<f.count;i++){
  const k=i*3,dx=f.position[k]-f.center.x,dy=f.position[k+1]-f.center.y,dz=f.position[k+2]-f.center.z;
  assert.ok(Math.abs(dx)<=PRECIP_HALF.x+.0001&&Math.abs(dy)<=PRECIP_HALF.y+.0001&&Math.abs(dz)<=PRECIP_HALF.z+.0001);
  histX[Math.min(7,Math.floor((dx/PRECIP_HALF.x+1)*4))]++;
  histZ[Math.min(7,Math.floor((dz/PRECIP_HALF.z+1)*4))]++;
 }
 for(const n of [...histX,...histZ])assert.ok(n>740&&n<1060,`density bin: ${n}`);
 assert.ok(f.cameraVelocity.z>44&&f.cameraVelocity.z<46);
 f.update(.016,eye(10000,20,-20000));assert.deepEqual(f.cameraVelocity,{x:0,y:0,z:0});assert.equal(f.count,7200);
});
