import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {FrameTimes} from '../performance-hud.js';
import {createVehicleLighting,upgradeFinish} from '../vehicle-lighting.js';

test('frame timing counts long frames without applying the physics cap',()=>{
 const times=new FrameTimes();
 assert.equal(times.push(0),null);
 for(let i=1;i<=20;i++)assert.equal(times.push(i*10),null);
 const result=times.push(500);
 assert.equal(result.fps,42);
 assert.equal(result.mean,500/21);
 assert.equal(result.p99,300);
 times.reset();
 assert.equal(times.push(80000),null);
 assert.equal(times.count,0);
});

test('frame time percentile drops old samples when the buffer wraps',()=>{
 const times=new FrameTimes(100);
 times.push(0);
 times.push(340);times.push(500);
 let stats;
 for(let i=1;i<=100;i++)stats=times.push(500+i*10);
 assert.deepEqual(stats,{fps:100,mean:10,p99:10});
});

test('enhanced materials retain atlas, tint and existing lamp shader hooks',()=>{
 const atlas=new T.Texture(),env=new T.Texture();
 const base=new T.MeshStandardMaterial({name:'Impala Civil / Paint',map:atlas,color:0xbb7766});
 const headlight={value:3.2};
 base.onBeforeCompile=shader=>{shader.uniforms.headlight=headlight;};
 const paint=upgradeFinish(base,'Paint',env),wheel=upgradeFinish(base,'Wheel_FL',env);
 assert.equal(paint.map,atlas);assert.ok(paint.color.equals(base.color));
 assert.equal(paint.envMap,env);assert.equal(base.envMap,null);
 assert.ok(paint.clearcoat>0);assert.equal(wheel.clearcoat,0);
 assert.notEqual(wheel.customProgramCacheKey(),paint.customProgramCacheKey());
 const shader={...T.ShaderLib.physical,uniforms:{}};
 paint.onBeforeCompile(shader);
 assert.equal(shader.uniforms.headlight,headlight);
 assert.match(shader.fragmentShader,/material\.clearcoat\*=coat/);
 assert.match(shader.vertexShader,/panelHeight=position.y/);
});

test('lighting handles new meshes, reuses finishes and releases the shadow target',()=>{
 const scene=new T.Scene(),sun=new T.DirectionalLight(),renderer={shadowMap:{}};
 const lighting=createVehicleLighting(renderer,scene,sun);
 const car=new T.Mesh(undefined,new T.MeshStandardMaterial()),original=car.material;
 car.castShadow=true;
 lighting.setVehicles([car]);
 assert.equal(lighting.mode,'original');
 lighting.setMode('pbr');
 const upgraded=car.material;
 assert.ok(upgraded.isMeshPhysicalMaterial);
 assert.ok(sun.shadow.map);
 assert.equal(lighting.mode,'shadows');
 assert.ok(renderer.shadowMap.enabled&&sun.castShadow);
 const imported=car.clone(),materials=[original,original];
 imported.material=materials;
 lighting.setVehicles([car,imported]);
 assert.ok(imported.material.every(m=>m.isMeshPhysicalMaterial));
 lighting.setMode('shadows');
 assert.ok(renderer.shadowMap.enabled&&sun.castShadow);
 const map=sun.shadow.map;
 let disposed=false;
 map.addEventListener('dispose',()=>{disposed=true;});
 lighting.setMode('original');
 assert.ok(disposed);assert.equal(sun.shadow.map,null);
 assert.equal(renderer.shadowMap.enabled,false);
 assert.equal(car.material,original);assert.equal(imported.material,materials);
 lighting.setMode('pbr');
 assert.equal(car.material,upgraded);
 assert.throws(()=>lighting.setMode('unknown'),RangeError);
});

test('node finishes preserve existing color and emission graphs and clone atlas variants',async()=>{
 const {MeshStandardNodeMaterial}=await import('three/webgpu');
 const {vec4,vec3}=await import('three/tsl');
 const atlas=new T.Texture(),env=new T.Texture();
 const base=new MeshStandardNodeMaterial({name:'Impala Civil / Paint',map:atlas,color:0xbb7766});
 base.colorNode=vec4(.1,.2,.3,1);base.emissiveNode=vec3(1,0,0);
 const paint=upgradeFinish(base,'Paint',env),wheel=upgradeFinish(base,'Wheel_FL',env);
 assert.ok(paint.isMeshPhysicalNodeMaterial);assert.equal(paint.map,atlas);
 assert.equal(paint.envMap,env);assert.equal(paint.colorNode,base.colorNode);
 assert.equal(paint.emissiveNode,base.emissiveNode);assert.equal(base.envMap,null);
 assert.ok(paint.roughnessNode&&paint.metalnessNode&&paint.clearcoatNode);
 assert.ok(wheel.roughnessNode&&wheel.metalnessNode);assert.equal(wheel.clearcoatNode,null);
 assert.equal(paint.panelFill,true);assert.equal(wheel.panelFill,false);
 const clone=paint.clone();assert.equal(clone.panelFill,true);assert.equal(clone.colorNode,base.colorNode);
 assert.notEqual(paint.customProgramCacheKey(),wheel.customProgramCacheKey());
 const imported=upgradeFinish(new MeshStandardNodeMaterial({name:'Original FBX / Paint'}),'Paint',env);
 assert.equal(imported.panelFill,false);assert.equal(imported.envMapIntensity,1.35);
});

test('WebGPU car finishes upload scalar baked AO as float32 and keep the original values',async()=>{
 const {MeshStandardNodeMaterial}=await import('three/webgpu');
 const scene=new T.Scene(),sun=new T.DirectionalLight();
 const lighting=createVehicleLighting({shadowMap:{},isWebGPURenderer:true},scene,sun,new T.Texture());
 const g=new T.PlaneGeometry();
 g.setAttribute('bakedAO',new T.Uint8BufferAttribute([0,80,170,255],1,true));
 const car=new T.Mesh(g,new MeshStandardNodeMaterial());
 car.castShadow=true;
 lighting.setVehicles([car]);lighting.setMode('shadows');lighting.update();
 const ao=g.getAttribute('bakedAO');
 assert.deepEqual(ao.array,new Float32Array([0,80/255,170/255,1]));
 assert.ok(!ao.normalized&&car.material.aoNode);
 assert.equal(sun.shadow.camera.layers.mask,2);
 assert.equal(sun.shadow.autoUpdate,false);
 assert.equal(sun.shadow.needsUpdate,true);
});

test('data maps retain full scale and the steering column stays uncoated',async()=>{
 const {MeshStandardNodeMaterial}=await import('three/webgpu');
 for(const Material of [T.MeshStandardMaterial,MeshStandardNodeMaterial]){
  const base=new Material({name:'Original FBX / Tire',map:new T.Texture(),
   metalnessMap:new T.Texture(),roughnessMap:new T.Texture(),normalMap:new T.Texture()});
  const wheel=upgradeFinish(base,'Wheel',new T.Texture());
  for(const key of ['metalnessMap','roughnessMap','normalMap'])assert.equal(wheel[key],base[key]);
  assert.equal(wheel.metalness,1);assert.equal(wheel.roughness,1);
  const column=upgradeFinish(new Material({name:'Impala Civil / Civil',map:new T.Texture()}),'Column',null);
  assert.equal(column.clearcoat,0);
 }
});
