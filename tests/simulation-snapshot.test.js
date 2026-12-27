import test from 'node:test';
import assert from 'node:assert/strict';
import {captureSnapshot,snapshotViews,STRIDE,BODY_FIELDS,WHEEL_FIELDS} from '../simulation-snapshot.js';
import {Simulation} from '../simulation.js';
const vec=(x=0,y=0,z=0,w=1)=>({x,y,z,w});
function fixture(){
 const pose=x=>({p:vec(x),q:vec(),lengths:[1,2,3,4],rotations:[5,6,7,8]});
 const v={current:pose(2),previous:pose(1),body:{linvel:()=>vec(3),angvel:()=>vec(4)},speed:10,rpm:900,gear:1,throttle:0,steer:0,disabled:false,lampHealth:vec(1,1,1),scars:Array.from({length:4},()=>vec(0,0,0,0)),wheels:Array.from({length:4},()=>({angle:0,omega:0,load:0,slip:0,point:vec(),contact:true}))};
 const race={entries:[{id:0,active:true,vehicle:v,input:{gas:0,reverse:0,steer:0,hand:false}}],damage:{mode:'full',multiplier:1,debrisPoses:()=>[{id:9,p:[1,2,3],q:[0,0,0,1]}]},state:{positions:[{id:0,p:vec(),speed:10}],zone:{rear:5}},beforeStep:()=>null,afterStep(){v.current.p.x++;}};
 return {race,v};
}
test('snapshot preserves endpoints, wheel state, debris and detached metadata',()=>{
 const {race,v}=fixture(),s=captureSnapshot(race,12),{vehicles,debris}=snapshotViews(s);
 assert.equal(vehicles.length,STRIDE);assert.equal(vehicles[BODY_FIELDS.indexOf('px')],2);assert.equal(vehicles[BODY_FIELDS.indexOf('prevX')],1);
 assert.equal(vehicles[BODY_FIELDS.length+16+3*WHEEL_FIELDS.length],4);assert.deepEqual([...debris],[9,1,2,3,0,0,0,1]);assert.ok([...vehicles].every(Number.isFinite));
 v.current.p.x=99;race.state.zone.rear=100;assert.equal(vehicles[2],2);assert.equal(s.race.zone.rear,5);
 const moved=structuredClone(s,{transfer:[s.buffer]});assert.equal(s.buffer.byteLength,0);assert.equal(snapshotViews(moved).vehicles[2],2);
 assert.throws(()=>snapshotViews(s),RangeError);assert.throws(()=>captureSnapshot(race,0,new ArrayBuffer(8)),RangeError);
 const reused=captureSnapshot(race,13,moved.buffer);assert.equal(reused.buffer,moved.buffer);assert.equal(snapshotViews(reused).vehicles[2],99);
});
test('simulation snapshot tick advances only after completed steps',()=>{
 const {race}=fixture(),sim=new Simulation({race,world:{step(){}},track:{weather:{step(){}}}});
 assert.equal(sim.snapshot().tick,0);sim.step({});const s=sim.snapshot();assert.equal(s.tick,1);assert.equal(snapshotViews(s).vehicles[2],3);
});
