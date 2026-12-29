import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict} from '../road.js';
import {forestQuality} from '../forest-quality.js';
import {createRaceSimulation} from '../race-simulation.js';
import {resolveLight,loadValeLight} from '../vale-light.js';

const read=file=>readFileSync(new URL('../assets/'+file,import.meta.url));
const unpack=file=>gunzipSync(read('vale/'+file));
const data={survey:unpack('survey.bin').buffer,index:JSON.parse(read('vale/stage.json')),scenery:unpack('scenery.bin').buffer};
const track=makeTrack('vale',data);

test('survey length, road clearance, all stored visuals and physics',()=>{
 let distance=0,trees=0;
 for(let z=4;z<=track.finishZ;z+=.5){
  const x=track.center(z);
  if(z!==4)distance+=Math.hypot(.5,x-track.center(z-.5),track.profile(z).elev-track.profile(z-.5).elev);
  assert.equal(track.branch(z),x);
  assert.equal(track.roadInfo(x,z).branch,false);
  assert.equal(track.surface(x,z).name,'GRAVEL');
  assert.ok(Math.abs(track.height(x,z)-track.profile(z).elev)<.15);
  assert.ok(Math.abs(track.distanceAt(z)-distance)<.005);
 }
 assert.ok(distance>=7000&&distance<=9000);
 assert.equal(track.distanceAt(track.finishZ),track.length);
 assert.equal(Object.keys(data.index.tiles).length,684);
 for(const key of Object.keys(data.index.tiles)){
  const [tx,tz]=key.split(',').map(Number),visual=track.tile(tx,tz),physics=track.tile(tx,tz,true);
  assert.deepEqual(visual.grid,physics.grid);
  assert.deepEqual(visual.props,physics.props);
  assert.equal(visual.treeLists.length,5);assert.equal(visual.plantLists.length,7);
  for(const list of visual.treeLists)trees+=list.length/16;
  for(const p of visual.props)assert.ok(track.roadInfo(p.x,p.z).distance>p.rad);
  for(let i=0;i<65;i++)for(let j=0;j<65;j++){
   const k=(i+j*65)*3;
   assert.equal(visual.p[k+1],visual.grid[i*65+j]);
   assert.ok(Math.abs(visual.p[k+1]-track.height(visual.p[k],visual.p[k+2]))<.001);
  }
 }
 assert.throws(()=>track.tile(0,111),RangeError);
 console.log('Fixed route (m)',distance,'trees',trees);
});

test('both lighting resolutions contain nonuniform data throughout the stage',()=>{
 const sun=unpack('sun.bin'),ao=unpack('ambient.bin');
 for(const high of [false,true]){
  const layer=resolveLight(sun,ao,high),{w,h}=layer;
  assert.equal(h,high?2048:1024);assert.equal(w*2,h);
  for(let j=0;j<82;j++){
   const section=layer.sun.subarray(j*w*h,(j+1)*w*h);
   assert.ok(section.includes(255)&&section.includes(0)&&section.some(x=>x>20&&x<235));
   const indirect=layer.ao.subarray(j*w*h/32,(j+1)*w*h/32);
   assert.ok(indirect.some(x=>x<128)&&indirect.some(x=>x>220));
  }
 }
});

test('render and collider streaming across probe locations, dynamic and baked',async()=>{
 await R.init();
 const old=globalThis.fetch;
 globalThis.fetch=async url=>new Response(readFileSync(url));
 try{
  const manifest=JSON.parse(read('forest/models.json')),bytes=read('forest/models.bin').buffer;
  const textures=Object.fromEntries(readdirSync(new URL('../assets/forest/',import.meta.url)).filter(s=>s.endsWith('.webp')).map(s=>[s.slice(0,-5),new T.Texture()]));
  for(const useBake of [true,false]){
   const tr=makeTrack('vale',data),scene=new T.Scene(),world=new R.World({x:0,y:-9.81,z:0});
   if(useBake)tr.bake=await loadValeLight(tr,'standard');
   const d=buildDistrict(scene,world,tr,textures,false,{manifest,bytes,textures,mobile:false});
   d.setForestQuality(forestQuality('medium'));
   const camera=new T.PerspectiveCamera(63,1.6,.1,850);
   for(const z of [4,3480,6080,7684,4]){
    const x=tr.center(z),y=tr.height(x,z);
    d.stream(z,x);world.step();
    camera.position.set(x,y+2,z-6);camera.lookAt(tr.center(z+10),y+1,z+10);camera.updateMatrixWorld();
    d.updateLights(camera.position,false);d.beginRenderFrame();d.updateForestFrame(camera.position,.016,camera);
    scene.onBeforeRender({},scene,camera);
    assert.ok(Math.abs(d.groundHeight(x,z)-y)<.001);
    assert.ok(d.treeStats.triangles>0);
    if(useBake)assert.equal(d.shadowStats.triangles,0);
    else assert.ok(d.shadowStats.triangles>0);
    assert.ok(d.chunkCount()>=20&&d.chunkCount()<=30);
   }
   world.free();
  }
 }finally{globalThis.fetch=old;}
});

test('stage ignores elimination time limit, waits for finish, resolves rival and player wins',()=>{
 const entries=[0,1].map(id=>{
  const p={x:0,y:0,z:0},body={translation:()=>p,setEnabled(){}};
  return {id,name:'car'+id,vehicle:{body,current:{p,q:{x:0,z:0}},reset:pos=>Object.assign(p,pos),step(){},afterStep(){}}};
 });
 const sim=createRaceSimulation({track,entries,player:entries[0].vehicle,world:{contactPair(){}},damage:{mode:'off',multiplier:1,step(){}},impacts:{scan(){}},stream(){},repair(){}});
 for(const winner of [0,1]){
  sim.reset();sim.start();entries[1].aiClock=999;
  sim.beforeStep(150,{gas:0});sim.afterStep(1/120);assert.equal(sim.phase,'running');
  for(const e of entries)Object.assign(e.vehicle.current.p,{x:0,y:4,z:track.finishZ+(e.id===winner?.1:-10)});
  sim.afterStep(1/120);
  assert.equal(sim.phase,winner?'lost':'won');assert.equal(sim.finishOrder.at(-1).id,winner);
 }
 sim.reset();assert.equal(sim.phase,'ready');assert.equal(sim.time,0);
});
