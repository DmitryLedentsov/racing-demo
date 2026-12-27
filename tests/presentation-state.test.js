import test from 'node:test';
import assert from 'node:assert/strict';
import {createPresentationState} from '../presentation-state.js';
import {VERSION,STRIDE,BODY_FIELDS,WHEEL_FIELDS} from '../simulation-snapshot.js';
test('presentation interpolates endpoints without a physics body and retains uniform objects',()=>{
 const buffer=new ArrayBuffer(STRIDE*8),data=new Float64Array(buffer);
 const set=(k,v)=>data[BODY_FIELDS.indexOf(k)]=v;
 set('active',1);set('px',4);set('prevX',2);set('qw',1);set('prevQw',1);set('vx',7);set('lamp0',.5);
 const offset=BODY_FIELDS.length+16;data[offset+WHEEL_FIELDS.indexOf('length')]=.4;data[offset+WHEEL_FIELDS.indexOf('previousLength')]=.2;
 const snapshot={version:VERSION,vehicleCount:1,debrisCount:0,buffer,race:{mode:'free'},mounts:[[[1,2,3],[0,0,0],[0,0,0],[0,0,0]]],surfaces:[[null,null,null,null]]};
 const reader=createPresentationState(),{player}=reader.read(snapshot),health=player.lampHealth;
 assert.equal(player.body,undefined);assert.equal(player.pose(.5).p.x,3);assert.ok(Math.abs(player.pose(.5).lengths[0]-.3)<1e-12);assert.equal(player.velocity.x,7);assert.equal(player.wheels[0].mount.x,1);
 set('lamp0',.2);assert.equal(reader.read(snapshot).player,player);assert.equal(player.lampHealth,health);assert.equal(health.x,.2);
});
test('worker presentation spans publication ticks rather than the last physics step',()=>{
 const make=(x,prev,length,rotation)=>{
  const buffer=new ArrayBuffer(STRIDE*8),data=new Float64Array(buffer);
  for(const [k,v] of Object.entries({active:1,px:x,prevX:prev,qw:1,prevQw:1}))data[BODY_FIELDS.indexOf(k)]=v;
  const offset=BODY_FIELDS.length+16;
  data[offset+WHEEL_FIELDS.indexOf('length')]=length;data[offset+WHEEL_FIELDS.indexOf('rotation')]=rotation;
  return {version:VERSION,vehicleCount:1,debrisCount:0,buffer,race:{mode:'free'},mounts:[[[0,0,0],[0,0,0],[0,0,0],[0,0,0]]],surfaces:[[null,null,null,null]]};
 };
 const a=make(2,1,.2,10),b=make(6,5,.6,30),reader=createPresentationState();
 const pose=reader.read(b,a).player.pose(.5);
 assert.equal(pose.p.x,4);assert.ok(Math.abs(pose.lengths[0]-.4)<1e-12);assert.equal(pose.rotations[0],20);
 // Without an older publication, interpolate the snapshot's own 5 -> 6 endpoints.
 assert.equal(reader.read(b).player.pose(.5).p.x,5.5);
});
