import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import fs from 'node:fs';
import {initialMap,normalizeMap} from '../map-catalog.js';
import {makeTrack,tileData,TILE,SEG} from '../rural-data.js';
import {createTileProducer} from '../rural-worker.js';
import {chooseForestLOD,forestLODBands,createForestTreeBatches} from '../forest-lod.js';
import {buildForestModels} from '../forest-assets.js';
import {createForestTerrain} from '../forest-material.js';
import {createTerrainLOD} from '../terrain-lod.js';
const manifest=JSON.parse(fs.readFileSync(new URL('../assets/forest/models.json',import.meta.url)));
const b=fs.readFileSync(new URL('../assets/forest/models.bin',import.meta.url)),bytes=b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
const allNames=fs.readdirSync(new URL('../assets/forest/',import.meta.url));
const textures=Object.fromEntries(allNames.filter(x=>x.endsWith('.webp')).map(x=>[x.slice(0,-5),new T.Texture()]));
const models=buildForestModels({manifest,bytes,textures},false);
function finish(job){let r;do{r=job.next()}while(!r.done);return r.value;}
const visual=(track,x,z)=>finish(tileData(track,x,z,5,7));
test('map choice is validated and original remains independent',()=>{
 assert.equal(initialMap('',null),'rural');assert.equal(initialMap('?map=forest','rural'),'forest');assert.equal(initialMap('','forest'),'forest');assert.equal(normalizeMap('invalid'),'rural');
 const original=makeTrack(),forest=makeTrack('forest');
 assert.equal(original.mapId,'rural');assert.equal(forest.mapId,'forest');
 assert.notEqual(forest.center(4),original.center(4));assert.notEqual(forest.height(50,60),original.height(50,60));
 assert.ok(Math.abs(forest.slope(4))<1);
});
test('all authored LODs are indexed, decrease triangles and preserve trunk pivot / height',()=>{
 for(const t of models.trees){
  assert.equal(t.length,4);let previous=Infinity,ref;
  for(const parts of t){
   const box=new T.Box3();let tris=0;
   for(const p of parts){
    const g=p.g,pos=g.attributes.position;tris+=g.index.count/3;
    assert.ok(g.index.array.every(i=>i<pos.count));
    assert.ok(Array.from(pos.data.array).every(Number.isFinite));
    box.union(g.boundingBox);
   }
   assert.ok(tris<previous);previous=tris;
   if(!ref)ref=box.clone();
   assert.ok(Math.abs(box.max.y-ref.max.y)<.045,JSON.stringify(box));
   assert.ok(Math.abs(box.min.y-ref.min.y)<.045);
   assert.ok(Math.abs((box.max.x+box.min.x)-(ref.max.x+ref.min.x))<.10);
  }
  assert.ok(previous<=20);
 }
});
test('adjacent forest tile heights and normals match exactly; visual and physics placements agree',()=>{
 const track=makeTrack('forest'),n=SEG+1;
 for(const [x,z] of [[0,0],[-2,1],[1,3]]){
  const a=visual(track,x,z),east=visual(track,x+1,z),north=visual(track,x,z+1);
  for(let i=0;i<n;i++){
   assert.equal(a.grid[SEG*n+i],east.grid[i]);
   assert.equal(a.grid[i*n+SEG],north.grid[i*n]);
   assert.equal(a.shade[i*n+SEG],east.shade[i*n]);
   assert.equal(a.shade[SEG*n+i],north.shade[i]);
   const e=(i*n+SEG)*3,ee=(i*n)*3,n1=(SEG*n+i)*3,n2=i*3;
   assert.deepEqual(a.norm.slice(e,e+3),east.norm.slice(ee,ee+3));
   assert.deepEqual(a.norm.slice(n1,n1+3),north.norm.slice(n2,n2+3));
  }
  const physics=finish(tileData(track,x,z,5,7,{physicsOnly:true}));
  assert.deepEqual(a.grid,physics.grid);assert.deepEqual(a.props,physics.props);
  for(const list of a.treeLists)for(let k=0;k<list.length;k+=16)assert.ok(track.roadInfo(list[k+12],list[k+14]).distance>1.65);
  assert.equal(a.barns.length,0);
 }
});
test('terrain worker selects the forest variant, cache remains deterministic',()=>{
 const producer=createTileProducer('forest'),request={key:'0,1',tx:0,tz:1,treeCount:5,plantCount:7,id:1};
 const ref=visual(makeTrack('forest'),0,1),physics=producer.forPhysics(request),display=producer.forDisplay(request);
 assert.deepEqual(physics.grid,ref.grid);assert.deepEqual(display.grid,ref.grid);assert.deepEqual(physics.props,ref.props);
 assert.notDeepEqual(display.grid,finish(tileData(makeTrack(),0,1,4,11)).grid);
});
test('forest LOD thresholds have hysteresis on phones and desktop; distant billboard is reached',()=>{
 for(const mobile of [false,true]){
  const bands=forestLODBands(50,mobile);
  for(let i=0;i<3;i++){
   const t=bands[i];
   assert.equal(chooseForestLOD(t,50,i,mobile),i);
   assert.equal(chooseForestLOD(t,50,i+1,mobile),i+1);
   assert.equal(chooseForestLOD(t+Math.max(1.5,t*.075)+.01,50,i,mobile),i+1);
   assert.equal(chooseForestLOD(t-Math.max(1.5,t*.075)-.01,50,i+1,mobile),i);
  }
  assert.equal(chooseForestLOD(200,50,0,mobile),3);
 }
});
test('one visible level per tree; same instance matrices; no stale draw after retirement',()=>{
 const scene=new T.Scene(),batch=createForestTreeBatches(scene,models.trees,false);
 const camera=new T.PerspectiveCamera(),frustum={intersectsBox:()=>true,intersectsSphere:()=>true};
 const matrix=new T.Matrix4().compose(new T.Vector3(1,2,0),new T.Quaternion(),new T.Vector3(16,16,16));
 const dispose=batch.add(0,Float32Array.from(matrix.elements));
 batch.setTrees({lod:50,distance:250}); 
 function update(x){camera.position.set(x,5,0);camera.updateMatrixWorld();batch.update(camera,frustum,[]);return scene.children.filter(m=>m.visible&&m.count);}
 let visible=update(0);assert.equal(batch.treeStats.lod0,1);assert.equal(batch.treeStats.visibleTrees,1);
 for(const d of [35,65,112,65,35,0]){
  visible=update(d);assert.equal(batch.treeStats.visibleTrees,1);assert.equal(new Set(visible.map(m=>m.userData.forestLOD)).size,1);
  for(const m of visible){const actual=new T.Matrix4();m.getMatrixAt(0,actual);assert.deepEqual(actual.elements,matrix.elements);}
 }
 const far=update(155);assert.equal(far[0].userData.forestLOD,3);assert.equal(batch.treeStats.triangles,16);
 const version=far[0].instanceMatrix.version;update(156);assert.equal(far[0].instanceMatrix.version,version);
 dispose();assert.equal(update(155).length,0);assert.equal(batch.treeStats.visibleTrees,0);
});
test('forest rock and fern packs keep valid low-poly meshes',()=>{
 assert.equal(models.rocks.length,6);assert.equal(models.ferns.length,4);
 for(const r of models.rocks)assert.ok(r.reduce((n,p)=>n+p.g.index.count/3,0)<=1202);
 const mobile=buildForestModels({manifest,bytes,textures,mobile:true},false);
 assert.equal(mobile.rocks.length,models.rocks.length);
 for(const r of mobile.rocks)assert.ok(r.reduce((n,p)=>n+p.g.index.count/3,0)<=422);
 for(const f of models.ferns)assert.ok(f.reduce((n,p)=>n+p.g.index.count/3,0)<=452);
});
test('both terrain material constructors and shader patches exist',()=>{
 const weather={cover:.5};
 const m=createForestTerrain(textures,weather,false);assert.equal(m.isMeshStandardMaterial,true);
 const shader={uniforms:{},vertexShader:'#include <common>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>'};
 m.onBeforeCompile(shader);assert.ok(shader.fragmentShader.includes('textureGrad'));assert.ok(shader.fragmentShader.includes('fPool'));
 const node=createForestTerrain(textures,weather,true);assert.ok(node.isNodeMaterial);assert.ok(node.normalNode&&node.roughnessNode);
});
