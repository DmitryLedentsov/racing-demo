import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createRenderOptions,indexedCopy,opaqueSort} from '../render-options.js';
import {createRivalWheelBatches} from '../rival-wheel-batches.js';

test('indexed geometry preserves normalized AO, seams and material groups',()=>{
 const g=new T.PlaneGeometry().toNonIndexed();
 g.addGroup(0,3,0);g.addGroup(3,3,1);
 g.setAttribute('bakedAO',new T.Uint8BufferAttribute([80,90,100,91,110,100],1,true));
 const copy=indexedCopy(g);
 assert.equal(copy.attributes.position.count,5);
 assert.deepEqual(copy.groups,g.groups);
 const expanded=copy.toNonIndexed();
 for(const [name,attr] of Object.entries(g.attributes))assert.deepEqual(expanded.attributes[name].array,attr.array);
 assert.equal(g.index,null);
});

test('indexed wheels batch together and geometry survives dents, repair and exceptions',()=>{
 const scene=new T.Scene(),opts=createRenderOptions({},scene);
 const g=new T.PlaneGeometry().toNonIndexed(),mat=new T.MeshBasicMaterial();
 function car(){
  const root=new T.Group(),body=new T.Group(),wheel=new T.Mesh(g,mat);
  wheel.userData.batchRivalWheel=true;
  body.add(new T.Mesh(g,mat));root.add(body,wheel);scene.add(root);
  return {root,parts:{body,wheels:[wheel]}};
 }
 const a=car(),b=car(),player=car(),rivals=[a.parts,b.parts];
 opts.bind(player.parts,rivals);
 opts.set('indexed',true);
 const body=a.parts.body.children[0],dent=g.clone();
 body.geometry=dent;
 const imported=car();
 opts.bind(imported.parts,rivals);
 const batches=createRivalWheelBatches(scene);
 assert.throws(()=>opts.withGeometry(()=>batches.render([a,b],()=>{
  assert.ok(imported.parts.wheels[0].geometry.index);
  assert.equal(body.geometry,dent);
  const batch=scene.children.find(o=>o.isInstancedMesh);
  assert.equal(batch.count,2);
  assert.ok(batch.geometry.index);
  throw Error('draw failed');
 })),/draw failed/);
 assert.equal(a.parts.wheels[0].geometry,g);
 assert.equal(body.geometry,dent);
 body.geometry=g;
 opts.withGeometry(()=>assert.ok(body.geometry.index));
 opts.set('indexed',false);
 opts.withGeometry(()=>assert.equal(body.geometry,g));
 batches.dispose();
});

test('temporary state is restored after multiple passes and exceptions',()=>{
 const scene=new T.Scene(),on=new T.SpotLight(),off=new T.SpotLight();
 off.visible=false;scene.add(on,off);
 const opts=createRenderOptions({},scene);
 opts.bind({body:new T.Group(),wheels:[]},[]);
 let calls=0;
 const update=scene.updateMatrixWorld.bind(scene);
 scene.updateMatrixWorld=()=>{calls++;update();};
 opts.set('noSpots',true);
 assert.throws(()=>opts.passes(()=>{
  for(let i=0;i<3;i++)if(scene.matrixWorldAutoUpdate)scene.updateMatrixWorld();
  assert.equal(on.visible,false);
  throw Error('failed pass');
 }),/failed pass/);
 assert.equal(calls,1);
 assert.ok(scene.matrixWorldAutoUpdate&&on.visible&&!off.visible);
 opts.set('noSpots',false);
 opts.passes(()=>assert.ok(on.visible));
});

test('opaque sorting respects explicit order, bands and material locality',()=>{
 let sort;
 const opts=createRenderOptions({setOpaqueSort:fn=>sort=fn},new T.Scene());
 opts.set('frontFirst',true);
 assert.equal(sort,opaqueSort);
 const a={groupOrder:0,renderOrder:0,material:{id:5},materialVariant:0,z:16,id:1};
 const b={...a,z:35,material:{id:1}};
 assert.ok(sort(a,b)<0);
 assert.ok(sort(a,{...b,z:18})>0);
 assert.ok(sort(a,{...b,renderOrder:-1})>0);
 opts.set('frontFirst',false);
 assert.equal(sort,null);
});

test('close transformed positions stay separate without losing exact duplicates',()=>{
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute([
  .1018140167,0,0, 1,0,0, 0,1,0,
  .1018141955,0,0, 1,0,0, 0,1,0
 ],3));
 const body=new T.Group();
 body.add(new T.Mesh(g),new T.Mesh(g));
 const opts=createRenderOptions({},new T.Scene());
 opts.bind({body,wheels:[]},[]);
 opts.set('indexed',true);
 assert.deepEqual(opts.stats(),{vertices:4,baseVertices:6,indexed:1,total:1});
 opts.withGeometry(()=>{
  const indexed=body.children[0].geometry;
  assert.deepEqual(indexed.toNonIndexed().attributes.position.array,g.attributes.position.array);
 });
 opts.set('indexed',false);
 assert.equal(opts.stats().vertices,6);
});
