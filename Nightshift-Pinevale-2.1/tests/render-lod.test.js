import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createTerrainLOD,patchIndices,PATCH} from '../terrain-lod.js';
import {createRivalLOD,simplifyBody} from '../rival-lod.js';
import {SEG,TILE} from '../rural-data.js';
import {createSceneryBatches} from '../scenery-batches.js';
import {RoadBloom} from '../bloom.js';
import {gpuTimer} from '../performance-hud.js';

test('terrain LOD covers each patch once and preserves every edge segment',()=>{
 const stride=SEG+1;
 let previous=Infinity;
 for(const step of [1,2,4,8]){
  const pattern=patchIndices(step),edges=new Map();
  assert.ok(pattern.length<previous);
  previous=pattern.length;
  let area=0;
  for(let i=0;i<pattern.length;i+=3){
   const [a,b,c]=pattern.subarray(i,i+3);
   const x=k=>k%stride,z=k=>Math.floor(k/stride);
   const twice=(z(b)-z(a))*(x(c)-x(a))-(x(b)-x(a))*(z(c)-z(a));
   assert.ok(twice>0);
   area+=twice*.5;
   for(const [u,v] of [[a,b],[b,c],[c,a]]){
    assert.ok(x(u)<=PATCH&&z(u)<=PATCH);
    const key=Math.min(u,v)+','+Math.max(u,v);
    edges.set(key,(edges.get(key)||0)+1);
   }
  }
  assert.equal(area,PATCH**2);
  for(let i=0;i<PATCH;i++){
   for(const offset of [0,PATCH]){
    const a=offset*stride+i,b=i*stride+offset;
    for(const key of [a+','+(a+1),b+','+(b+stride)]){
     assert.equal(edges.get(key),1);
     edges.delete(key);
    }
   }
  }
  for(const n of edges.values())assert.equal(n,2);
 }
});

test('terrain only uploads changed indices, with hysteresis and unchanged positions',()=>{
 const g=new T.PlaneGeometry(TILE,TILE,SEG,SEG).rotateX(-Math.PI/2);
 const copy=g.attributes.position.array.slice(),mesh=new T.Mesh(g);
 const update=createTerrainLOD(mesh),frustum={intersectsBox:()=>true};
 const eye=new T.Vector3();
 update(frustum,eye);
 assert.equal(g.drawRange.count,SEG*SEG*6);
 const version=g.index.version;
 update(frustum,eye);
 assert.equal(g.index.version,version);
 update(frustum,eye.set(0,200,0));
 assert.ok(g.drawRange.count<SEG*SEG*3);
 assert.deepEqual(g.attributes.position.array,copy);
 update(frustum,eye.set(0,68,0));
 const coarse=g.drawRange.count;
 update(frustum,eye.set(0,0,0));
 update(frustum,eye.set(0,68,0));
 assert.ok(g.drawRange.count>coarse);
 update({intersectsBox:()=>false},eye);
 assert.equal(mesh.visible,false);
 update(frustum,eye.set(0,0,0));
 assert.equal(mesh.visible,true);
 assert.equal(g.drawRange.count,SEG*SEG*6);
});

test('rival LOD reuses geometry and lamp material and leaves damage on the real body',()=>{
 const body=new T.Group(),root=new T.Group(),vehicle={scars:[new T.Vector4(0,0,0,0)]};
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute([0,0,0,.01,0,0,0,1,0, 0,0,0,1,0,0,0,1,0],3));
 geo.setAttribute('uv',new T.Float32BufferAttribute([0,0,0,0,0,0, 1,1,1,0,0,1],2));
 const paint=new T.Mesh(geo);
 paint.name='Paint';
 body.add(paint);root.add(body);
 const update=createRivalLOD(root,body,vehicle);
 const far=root.children[1],proxy=far.children[0];
 assert.equal(proxy.material,paint.material);
 assert.equal(proxy.geometry,simplifyBody(geo));
 assert.equal(proxy.geometry.attributes.position.count,3);
 assert.deepEqual([...proxy.geometry.attributes.uv.array],[1,1,1,0,0,1]);
 assert.equal(geo.attributes.position.count,6);
 for(const [distance,near] of [[65,true],[80,false],[65,false],[50,true],[75,false]]){
  update(new T.Vector3(0,0,distance));
  assert.equal(body.visible,near);
  assert.equal(far.visible,!near);
 }
 vehicle.scars[0].w=.3;
 update(new T.Vector3(0,0,120));
 assert.ok(body.visible&&!far.visible);
});

test('grass culls individual cells inside a visible tile and respects distance settings',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,100);
 const batches=createSceneryBatches(scene);
 const part={g:new T.BoxGeometry(),m:new T.MeshBasicMaterial()};
 const source=new T.InstancedMesh(part.g,part.m,3);
 [1,50,2].forEach((x,i)=>source.setMatrixAt(i,new T.Matrix4().makeTranslation(x,0,-10)));
 source.computeBoundingSphere();
 batches.add(part,source,new Map());
 batches.update(camera);
 const mesh=scene.children[0],version=mesh.instanceMatrix.version;
 assert.equal(mesh.count,2);
 batches.update(camera);
 assert.equal(mesh.instanceMatrix.version,version);
 camera.position.x=50;camera.updateMatrixWorld();batches.update(camera);
 assert.equal(mesh.count,1);
 assert.equal(mesh.instanceMatrix.array[12],50);
 source.visible=false;batches.update(camera);
 assert.equal(mesh.visible,false);
});

test('bloom performs five reduced draws and detaches its output when disabled',()=>{
 const output=new OutputPass(),bloom=new RoadBloom(output,true);
 const sizes=[];
 bloom.setSize(359,647);
 bloom.render({setRenderTarget:t=>sizes.push([t.width,t.height]),render(){}},null,{texture:new T.Texture()});
 assert.deepEqual(sizes,[[180,324],[90,162],[45,81],[23,41],[90,162]]);
 assert.equal(output.uniforms.glowAmount.value,.75);
 assert.ok(output.material.fragmentShader.indexOf('gl_FragColor.rgb+=glowAmount')>0);
 bloom.configure(false,false);
 assert.equal(output.uniforms.roadGlow.value,null);
 assert.equal(output.uniforms.glowAmount.value,0);
 bloom.configure(true,false);
 assert.ok(bloom.targets.every(t=>t.texture.type===T.UnsignedByteType&&!t.depthBuffer));
 bloom.dispose();output.dispose();
});

test('optional GPU timing never reads pending or disjoint results',()=>{
 assert.equal(gpuTimer({getExtension:()=>null}),null);
 assert.equal(gpuTimer({}),null); // GPUCanvasContext has no WebGL extensions.
 let ready=false,disjoint=false,reads=0;
 const gl={
  getExtension:()=>({}),createQuery:()=>({}),deleteQuery(){},isContextLost:()=>false,
  beginQuery(){},endQuery(){},getParameter:()=>disjoint,QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,
  getQueryParameter(q,k){if(k===1)return ready;reads++;return 2500000;}
 };
 const timer=gpuTimer(gl);
 function frames(){for(let i=0;i<6;i++)if(timer.begin())timer.end();}
 frames();frames();
 assert.equal(reads,0);
 ready=disjoint=true;frames();
 assert.equal(reads,0);
 assert.equal(timer.average(),null);
 disjoint=false;frames();
 assert.equal(timer.average(),2.5);
 timer.reset();
});

test('WebGPU timestamps never block and late results cannot pollute the next capture',async()=>{
 const resolve=[];
 const backend={hasTimestamp:true,beginTimer(){return {};},endTimer(){return new Promise(done=>resolve.push(done));}};
 const renderer={isWebGPURenderer:true,backend};
 const timer=gpuTimer(renderer);
 assert.equal(timer.begin(),true);timer.end();
 for(let i=0;i<6;i++)assert.equal(timer.begin(),false);
 assert.equal(timer.average(),null);
 timer.reset();
 assert.equal(timer.begin(),true);timer.end();
 resolve[0]({delta:99});resolve[1]({delta:4.5});
 await Promise.resolve();
 assert.equal(timer.average(),4.5);
 assert.equal(timer.average(),null);
 backend.hasTimestamp=false;
 assert.equal(gpuTimer(renderer),null);
});
