import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict} from '../road.js';
import {tileData,TILE} from '../rural-data.js';

await R.init();

function setup(){
 const track=makeTrack(),world=new R.World({x:0,y:-9.81,z:0});
 // Only road signs draw on a canvas during headless generation.
 globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},strokeRect(){},fillText(){}})})};
 const textures=new Proxy({},{get:()=>null});
 const district=buildDistrict(new T.Scene(),world,track,textures);
 return {world,track,district};
}
function drain(d){
 let i=0;
 while(d.streaming.pending&&i++<500)d.pump(2);
 assert.equal(d.streaming.pending,0);
}

test('terrain uses the rendered triangles including slopes and tile seams',()=>{
 const {world,track,district}=setup();
 try{
  world.step();
  for(const z of [-72,-.001,0,.001,4.35,71.999,72,72.001,134.37,142.05]){
   for(const x of [-72,-1.7,0,track.center(z),track.branch(z),72]){
    const ray=new R.Ray({x,y:50,z},{x:0,y:-1,z:0});
    const hit=world.castRayAndGetNormal(ray,100,true,undefined,undefined,undefined,undefined,track.isTerrain);
    assert.ok(hit,'missing terrain at '+[x,z]);
    assert.ok(Math.abs((50-hit.timeOfImpact)-district.groundHeight(x,z))<.0001,'height at '+[x,z]);
    assert.ok(hit.normal.y>0);
   }
  }
 }finally{world.free();delete globalThis.document;}
});

test('prop colliders follow every active car and survive a small reversal',()=>{
 const {world,track,district:d}=setup();
 try{
  assert.equal(d.streaming.loaded,30);
  assert.ok(d.streaming.activeProps>0&&d.streaming.activeProps<300);
  const a={...track.spawn},b={x:24,z:145};
  const entries=[a,b].map(p=>({active:true,vehicle:{current:{p}}}));
  d.setRacers(entries);
  const update=()=>{d.updateStreaming({x:12,z:65});drain(d);};
  function obstacles(){
   const list=[];
   world.forEachCollider(c=>{if(!track.isTerrain(c))list.push(c.translation());});
   return list;
  }
  update();
  const close=(p,q,r)=>Math.hypot(p.x-q.x,p.z-q.z)<r;
  for(const car of [a,b])assert.ok(obstacles().some(p=>close(p,car,30)));
  const prop=obstacles().find(p=>close(p,b,20));
  const exists=()=>obstacles().some(p=>close(p,prop,.01));
  b.x=prop.x+72;b.z=prop.z;update();assert.ok(exists());
  b.x+=16;update();assert.ok(!exists());
  b.x=prop.x;update();assert.ok(exists());
  entries[1].active=false;update();assert.ok(!exists());
  d.setGrassDistance(0);assert.equal(d.streaming.grassDistance,0);
  d.plan(320,0);d.pump(.25);d.stream(-160,0);
  assert.equal(d.streaming.loaded,30);
  assert.equal(world.colliders.len(),30+d.streaming.activeProps);
  assert.equal(d.streaming.pending,0);
 }finally{world.free();delete globalThis.document;}
});

test('tile data survives worker transfer and matches incremental generation',()=>{
 function generate(){
  const job=tileData(makeTrack(),-1,2,4,11);
  let step;
  do{step=job.next();}while(!step.done);
  return step.value;
 }
 const source=generate();
 const copy=structuredClone(source,{transfer:['grid','p','uv','bl','norm'].map(k=>source[k].buffer)});
 assert.deepEqual(copy,generate());
 assert.equal(copy.p[0],-TILE);
});
