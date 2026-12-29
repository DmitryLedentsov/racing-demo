import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSceneryBatches} from '../scenery-batches.js';

function setup(){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,80);
 const batches=createSceneryBatches(scene);
 const part={g:new T.BoxGeometry(),m:new T.MeshBasicMaterial()};
 function tile(x,count=1){
  const source=new T.InstancedMesh(part.g,part.m,count);
  for(let i=0;i<count;i++)source.setMatrixAt(i,new T.Matrix4().makeTranslation(x,0,-10));
  source.computeBoundingSphere();
  batches.add(part,source);
  return source;
 }
 function update(){camera.updateMatrixWorld();batches.update(camera);return scene.children[0];}
 return {scene,camera,tile,update};
}

test('visible tiles share one draw and stable views keep the instance buffer',()=>{
 const {scene,camera,tile,update}=setup();
 const left=tile(-2),right=tile(2);
 tile(100);
 const mesh=update();
 assert.equal(scene.children.length,1);
 assert.equal(mesh.count,2);
 const version=mesh.instanceMatrix.version;
 assert.equal(update().instanceMatrix.version,version);
 left.visible=false;
 assert.equal(update().count,1);
 assert.equal(mesh.instanceMatrix.array[12],2);
 right.dispose();
 assert.equal(update().visible,false);
 camera.position.x=100;
 assert.equal(update().visible,true);
 assert.equal(mesh.count,1);
 assert.equal(mesh.instanceMatrix.array[12],100);
});

test('streaming can grow and retire a batch without leaving stale instances',()=>{
 const {scene,tile,update}=setup();
 const first=tile(1),initial=update();
 let released=false;
 initial.addEventListener('dispose',()=>{released=true;});
 const next=tile(2,initial.instanceMatrix.count);
 const grown=update();
 assert.ok(released);
 assert.equal(scene.children.length,1);
 assert.equal(grown.count,next.count+1);
 first.dispose();
 assert.equal(update().count,next.count);
 assert.equal(grown.instanceMatrix.array[12],2);
 next.dispose();
 assert.equal(update().visible,false);
});
