import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {instanceBounds,createValeVisibility} from '../vale-visibility.js';
import {prepareValeGeometry,reorderRockIndices} from '../vale-geometry.js';

test('occlusion requires complete terrain, the entire footprint below a seam, and an above-ground camera',()=>{
 const field=createValeVisibility(),grid=new Float32Array(65*65);
 const chunks=new Map([[0,{tx:0,tz:0,grid}]]);
 const camera=new T.PerspectiveCamera(60,1.6,.1,850);
 const start=(x,y,z)=>{camera.position.set(x,y,z);camera.updateMatrixWorld();field.begin(camera,chunks);};
 const box=new T.Box3(new T.Vector3(25,0,50),new T.Vector3(29,2,54));
 start(27,2,8);
 assert.equal(field.hidden(box),false);
 for(let i=0;i<65;i++)grid[i*65+32]=5;
 assert.equal(field.hidden(box),true);
 box.max.y=12;assert.equal(field.hidden(box),false);
 box.max.y=2;grid[24*65+32]=0;assert.equal(field.hidden(box),false);
 grid[24*65+32]=5;start(27,.2,8);assert.equal(field.hidden(box),false);
 start(27,2,8);box.max.z=80;assert.equal(field.hidden(box),false);
 box.min.z=10;box.max.z=13;start(27,2,57);assert.equal(field.hidden(box),true);
 grid.fill(0);for(let i=0;i<65;i++)grid[32*65+i]=6;
 start(60,2,12);assert.equal(field.hidden(box),true);
 start(8,2,12);box.min.x=54;box.max.x=58;assert.equal(field.hidden(box),true);
});
test('baked foliage reproduces the vertex formula for each preset and keeps maximum wind in bounds',()=>{
 const g=new T.BoxGeometry(1,2,1).translate(0,1,0),m=new T.MeshStandardMaterial();
 const source=g.attributes.normal;
 const apply=prepareValeGeometry({trees:[[[{g,m,crown:true}]]],rocks:[],rockProxies:[],state:{foliage:1}},[]);
 const matrix=new T.Matrix4().makeRotationY(.8).scale(new T.Vector3(18,20,19)).setPosition(24,7,7000);
 const box=instanceBounds(g,matrix,.045);
 for(const amount of [0,.45,1]){
  apply(amount);
  for(let i=0;i<source.count;i++){
   const n=new T.Vector3().fromBufferAttribute(source,i);
   const v=new T.Vector3(n.x,.45+Math.abs(n.y),n.z).normalize();
   assert.ok(n.lerp(v,amount*.45).normalize().distanceTo(new T.Vector3().fromBufferAttribute(g.attributes.normal,i))<1e-6);
   const p=new T.Vector3().fromBufferAttribute(g.attributes.position,i),bend=g.attributes.valeBend.getX(i);
   assert.ok(Math.abs(bend-.045*Math.pow(p.y,1.35))<1e-6);
   for(const a of [-1,1])for(const b of [-1,1])
    assert.ok(box.containsPoint(p.clone().add(new T.Vector3(bend*a,0,.6*bend*b)).applyMatrix4(matrix)));
  }
 }
});
test('rock indices preserve all oriented triangles and improve simulated vertex reuse',()=>{
 const load=name=>readFileSync(new URL('../assets/forest/models.'+name,import.meta.url));
 const models=JSON.parse(load('json')),bytes=load('bin');
 function faces(a){const out=[];for(let i=0;i<a.length;i+=3)out.push(a.subarray(i,i+3).join(','));return out.sort();}
 function misses(a){
  const cache=new Set();let n=0;
  for(const v of a){
   if(!cache.delete(v))n++;
   cache.add(v);
   if(cache.size>24)cache.delete(cache.values().next().value);
  }
  return n;
 }
 let before=0,after=0;
 for(const p of [...models.rocks.flat(),...models.rocksMobile.flat()]){
  const index=new Uint32Array(bytes.buffer,bytes.byteOffset+p.iOffset,p.indices);
  const reordered=reorderRockIndices(index);
  assert.deepEqual(faces(reordered),faces(index));
  before+=misses(index);after+=misses(reordered);
 }
 console.log('24-entry simulated cache misses',before,after);
 assert.ok(after<before);
});
