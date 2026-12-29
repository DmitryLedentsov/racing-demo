import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {prepareRival} from '../rival-geometry.js';
import {createBeamGrid} from '../rival-effects.js';
import {createRivalWheelBatches} from '../rival-wheel-batches.js';
import {simplifyBody} from '../rival-lod.js';

function stock(){
 const body=new T.Group(),panel=new T.Mesh(new T.PlaneGeometry().toNonIndexed());
 panel.castShadow=true;
 panel.geometry.setAttribute('bakedAO',new T.Uint8BufferAttribute([1,2,3,2,4,3],1,true));
 body.add(panel);
 for(const sign of [-1,1]){
  const pane=new T.Mesh(new T.PlaneGeometry(1,1,8,4).translate(0,0,sign));
  pane.geometry.userData.glassGrid={nx:8,ny:4};
  pane.userData.generatedGlass=true;body.add(pane);
 }
 return body;
}

test('rivals share indexed opaque parts and a lighter window grid without editing the player',()=>{
 const player=stock(),a=player.clone(),b=player.clone();
 const shadow=prepareRival(a,[],false);
 prepareRival(b,[],true);
 assert.equal(player.children.length,3);
 assert.equal(player.children[0].geometry.index,null);
 assert.equal(player.children[1].geometry.index.count,8*4*6);
 assert.equal(a.children.length,2);
 const [paint,glass]=a.children;
 assert.equal(glass.geometry.index.count,2*2*6);
 for(let i=0;i<2;i++)assert.equal(a.children[i].geometry,b.children[i].geometry);
 const low=simplifyBody(paint.geometry);
 assert.deepEqual(low.attributes.bakedAO.array,player.children[0].geometry.attributes.bakedAO.array);
 assert.equal(low.attributes.bakedAO.normalized,true);
 assert.deepEqual(shadow.geometry.toNonIndexed().attributes.position.array,
  player.children[0].geometry.attributes.position.array);
 const original=paint.geometry;
 paint.geometry=original.clone();
 assert.equal(shadow.eligible(),false);
 paint.geometry=original;
 assert.equal(shadow.eligible(),true);
});

test('offscreen cars can cast shadows, detached wheels stay hidden, and batches unwind on failure',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,100);
 camera.layers.set(1);
 const light=new T.DirectionalLight();
 light.castShadow=true;light.position.set(0,10,1);
 light.shadow.camera.layers.set(1);
 scene.add(light,light.target);
 const base=stock(),part=new T.Mesh(new T.BoxGeometry());
 part.userData.batchRivalWheel=true;part.castShadow=true;part.layers.set(1);
 const views=[-3,3,80].map(z=>{
  const root=new T.Group(),body=base.clone(),wheels=[part.clone(),part.clone()];
  wheels[1].visible=false;
  root.position.z=z;root.add(body,...wheels);scene.add(root);
  return {root,parts:{body,wheels},shadowBody:prepareRival(body,wheels,false)};
 });
 const batches=createRivalWheelBatches(scene);
 scene.updateMatrixWorld();
 assert.throws(()=>batches.render(views,()=>{
  const meshes=scene.children.filter(m=>m.isInstancedMesh&&m.visible);
  assert.equal(meshes.length,2);
  const casters=meshes.find(m=>m.layers.isEnabled(4));
  assert.equal(casters.count,2);
  assert.equal(camera.layers.test(casters.layers),false);
  assert.ok(light.shadow.camera.layers.test(casters.layers));
  const wheel=meshes.find(m=>m.userData.rivalWheelBatch);
  assert.equal(wheel.count,2);
  wheel.onBeforeRender(null,scene,light.shadow.camera);assert.equal(wheel.count,2);
  wheel.onAfterRender();
  wheel.onBeforeRender(null,scene,camera);assert.equal(wheel.count,1);
  assert.equal(wheel.instanceMatrix.array[14],-3);
  wheel.onAfterRender();assert.equal(wheel.count,2);
  throw Error('abort pass');
 },camera,light),/abort pass/);
 assert.equal(light.shadow.camera.layers.mask,2);
 for(const {parts} of views){
  assert.ok(parts.body.children[0].castShadow);
  assert.ok(parts.wheels[0].visible);
  assert.ok(!parts.wheels[1].visible);
 }
 assert.ok(scene.children.every(o=>!o.isInstancedMesh||!o.visible));
 const damaged=views[0].parts.body.children[0];
 damaged.geometry=damaged.geometry.clone();
 batches.render(views,()=>{
  assert.equal(damaged.castShadow,true);
  assert.equal(views[1].parts.body.children[0].castShadow,false);
  assert.ok(views.every(v=>v.parts.wheels[0].visible));
  assert.ok(!scene.children.some(o=>o.userData.rivalWheelBatch&&o.visible));
 },camera,light,true);
 batches.dispose();
 assert.ok(scene.children.every(o=>!o.isInstancedMesh));
});

test('trimmed beams keep every triangle that could contain a lit fragment',()=>{
 const {geometry,vertices}=createBeamGrid(),full=new T.PlaneGeometry(1,1,10,14);
 const {uv}=full.attributes;
 assert.deepEqual(geometry.attributes.uv.array,uv.array);
 assert.ok(vertices.length<uv.count);
 assert.deepEqual(new Set(vertices),new Set(geometry.index.array));
 const triangles=g=>{
  const result=[];
  for(let i=0;i<g.index.count;i+=3)result.push([...g.index.array.slice(i,i+3)]);
  return result;
 };
 const kept=new Set(triangles(geometry).map(t=>t.join()));
 for(const t of triangles(full)){
  if(kept.has(t.join()))continue;
  assert.ok([-1,1].some(sign=>t.every(i=>
   sign*(2*uv.getX(i)-1)>.14+.74*uv.getY(i))));
 }
});
