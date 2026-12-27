import test from 'node:test';
import assert from 'node:assert/strict';
import R from 'rapier';
import {createRoadPhysics} from '../road-physics.js';
import {TILE,SEG} from '../rural-data.js';
await R.init();

test('physics-only tiles preserve activation hysteresis and remove colliders',()=>{
 const world=new R.World({x:0,y:-9.81,z:0});
 try{
  const physics=createRoadPhysics(world),grid=new Float32Array((SEG+1)**2);
  const terrain=physics.createTerrain(0,0,grid);
  physics.registerTerrain(terrain);
  const props=[{x:10,y:1,z:10,box:[1,1,1],angle:.5,friction:.55}];
  physics.addTile('0,0',0,0,terrain,props);
  const update=x=>{physics.updateAnchors([{x,z:10}],{x:0,z:0});while(physics.pumpProps()){};};
  update(74);assert.equal(physics.activeProps,1);
  update(86);assert.equal(physics.activeProps,1);
  update(94);assert.equal(physics.activeProps,0);
  update(10);assert.equal(physics.activeProps,1);
  assert.equal(world.colliders.len(),2);
  assert.equal(physics.isTerrain(terrain),true);
  assert.equal(terrain.translation().x,TILE/2);
  assert.equal('collider' in props[0],false);
  for(const _ of physics.removeTile('0,0')){}
  assert.equal(physics.activeProps,0);
  assert.equal(world.colliders.len(),0);
  assert.equal(physics.isTerrain(terrain),false);
 }finally{world.free();}
});
