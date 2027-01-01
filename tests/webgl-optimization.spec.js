import {test,expect} from '@playwright/test';
import * as T from 'three';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {boxPlaneMask,boxInPlanes,sphereInPlanes} from '../frustum-mask.js';
import {createForestTreeBatches} from '../forest-lod.js';
import {createSceneryBatches} from '../scenery-batches.js';
import {updateSpan} from '../upload-ranges.js';
import {optimizeVertexFetch} from '../vale-geometry.js';

test('hierarchical culling preserves individual plane decisions and tree LOD allocation',()=>{
 const camera=new T.PerspectiveCamera(63,1.6,.1,850),frustum=new T.Frustum(),vp=new T.Matrix4();
 const scene=new T.Scene(),reference=new T.Scene(),parts=Array.from({length:4},()=>[{g:new T.BoxGeometry(1,2,1),m:new T.MeshBasicMaterial()}]);
 const optimized=createForestTreeBatches(scene,[parts]),original=createForestTreeBatches(reference,[parts]);
 const transforms=new Float32Array(400*16),spheres=[],matrix=new T.Matrix4();
 for(let i=0;i<400;i++){
  const x=(i*17%103)-51,z=(i*37%127)-64;
  matrix.makeTranslation(x,0,z).toArray(transforms,i*16);
  spheres.push(new T.Sphere(new T.Vector3(x,0,z),2));
 }
 optimized.add(0,transforms);original.add(0,transforms);
 const parent=new T.Box3();for(const sphere of spheres)parent.union(sphere.getBoundingBox(new T.Box3()));
 function snapshot(s){return s.children.filter(o=>o.visible).map(o=>({level:o.userData.forestLOD,count:o.count,matrices:Array.from(o.instanceMatrix.array.subarray(0,o.count*16))}));}
 for(let i=0;i<32;i++){
  camera.position.set(Math.sin(i*.37)*110,4,Math.cos(i*.37)*110);camera.lookAt(Math.sin(i)*25,0,Math.cos(i)*25);camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const mask=boxPlaneMask(frustum,parent);
  for(const sphere of spheres){
   const box=sphere.getBoundingBox(new T.Box3());
   expect(mask>=0&&boxInPlanes(frustum,box,mask)).toBe(frustum.intersectsBox(box));
   expect(mask>=0&&sphereInPlanes(frustum,sphere,mask)).toBe(frustum.intersectsSphere(sphere));
  }
  for(let repeat=0;repeat<2;repeat++){
   optimized.advance(.016);original.advance(.016);
   optimized.update(camera,frustum);
   original.update(camera,{intersectsBox:b=>frustum.intersectsBox(b),intersectsSphere:s=>frustum.intersectsSphere(s)});
   expect(optimized.treeStats).toEqual(original.treeStats);
   expect(snapshot(scene)).toEqual(snapshot(reference));
  }
 }
});

test('scenery preserves packed slots across camera and source changes',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,100),track={fixed:true,roadInfo:()=>({distance:0})},part={g:new T.BoxGeometry(),m:new T.MeshBasicMaterial()};
 const batches=createSceneryBatches(scene,track),positions=[[0,0,-12],[2,0,-28],[-1,0,-46],[50,0,-10]];
 function source(batch,position){const m=new T.InstancedMesh(part.g,part.m,1);m.setMatrixAt(0,new T.Matrix4().makeTranslation(...position));batch.add(part,m,new Map());return m;}
 const sources=positions.map(position=>source(batches,position));
 function check(){
  camera.updateMatrixWorld();batches.update(camera);
  const fresh=new T.Scene(),reference=createSceneryBatches(fresh,track);positions.forEach((p,i)=>{source(reference,p).visible=sources[i].visible;});reference.update(camera);
  const data=s=>s.children.filter(m=>m.visible).flatMap(m=>Array.from(m.instanceMatrix.array.subarray(0,m.count*16)));
  expect(data(scene)).toEqual(data(fresh));
 }
 check();const attr=scene.children[0].instanceMatrix;attr.clearUpdateRanges();const version=attr.version;
 sources[2].visible=false;check();expect(attr.version).toBe(version);
 sources[2].visible=true;check();
 camera.position.x=50;check();check();
 camera.position.x=0;check();sources[0].visible=false;check();sources[0].visible=true;check();
});

test('vertex fetch repacking keeps the exact indexed vertex records',()=>{
 const g=new T.BufferGeometry(),interleaved=new T.InterleavedBuffer(new Float32Array([1,0,0,.2,0,1,0,.4,0,0,1,.6,1,1,1,.8]),4);
 g.setAttribute('position',new T.InterleavedBufferAttribute(interleaved,3,0));
 g.setAttribute('weight',new T.InterleavedBufferAttribute(interleaved,1,3));
 g.setAttribute('ao',new T.Uint8BufferAttribute([10,20,30,40],1,true));g.setIndex([2,0,1,2,1,3]);
 const records=()=>Array.from(g.index.array,i=>Array.from(Object.values(g.attributes),attr=>Array.from({length:attr.itemSize},(_,j)=>attr.getComponent(i,j))));
 const before=records();optimizeVertexFetch(g);
 expect(records()).toEqual(before);expect([...g.index.array]).toEqual([0,1,2,0,2,3]);
 expect(g.attributes.position.data).toBe(g.attributes.weight.data);
});

test('dirty uploads preserve pending spans until the renderer consumes them',()=>{
 const attr=new T.BufferAttribute(new Float32Array(64),1);
 updateSpan(attr,8,16);updateSpan(attr,24,32);updateSpan(attr,10,12);
 expect(attr.updateRanges).toEqual([{start:8,count:24}]);
 attr.clearUpdateRanges();updateSpan(attr,40,44);
 expect(attr.updateRanges).toEqual([{start:40,count:4}]);
});

test.use({viewport:{width:720,height:405},deviceScaleFactor:1});
test('WebGL triple buffering and HDR pixel-pack reads reproduce the same pixels',async({page})=>{
 const root=path.resolve('.'),origin='http://game.test';
 await page.route(origin+'/**',async route=>{
  const pathname=new URL(route.request().url()).pathname;
  if(pathname==='/optimization.html')return route.fulfill({contentType:'text/html',body:'<script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js"}}</script>'});
  const file=path.resolve(root,'.'+decodeURIComponent(pathname));
  if(!file.startsWith(root+path.sep)||!existsSync(file)||!statSync(file).isFile())return route.fulfill({status:404});
  await route.fulfill({path:file});
 });
 await page.goto(origin+'/optimization.html');
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{createWorldPrecipitation}=await import('/world-precipitation.js'),{readProbePixels}=await import('/vale-light.js');
  const r=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});r.setSize(160,96,false);
  const gl=r.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info'),camera=new T.PerspectiveCamera(60,160/96,.1,80);
  camera.layers.enable(2);camera.position.set(0,2,6);camera.lookAt(0,0,-12);
  const random=()=>{let seed=1234567;return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);};
  const scenes=[new T.Scene(),new T.Scene()],systems=scenes.map((scene,i)=>{scene.background=new T.Color(0x263244);return createWorldPrecipitation(scene,null,{random:random(),nodeMaterials:i===1,renderer:r});});
  const pixels=new Uint8Array(160*96*4),comparison=new Uint8Array(pixels.length),slots=new Set();let mismatch=0,drawn=0;
  for(const mode of ['rain','snow','off']){
   for(const system of systems)system.set(mode,1,1,mode!=='off');
   for(let i=0;i<5;i++){
    camera.position.z-=.16;
    systems.forEach(system=>system.update(1/30,camera));slots.add(systems[0].mesh.geometry.id);
    drawn+=systems[0].visibleCount;
    r.render(scenes[0],camera);gl.readPixels(0,0,160,96,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    r.render(scenes[1],camera);gl.readPixels(0,0,160,96,gl.RGBA,gl.UNSIGNED_BYTE,comparison);
    for(let j=0;j<pixels.length;j++)if(pixels[j]!==comparison[j])mismatch++;
   }
  }
  let probe=null;
  if(r.extensions.has('EXT_color_buffer_float')){
   const cube=new T.WebGLCubeRenderTarget(16,{type:T.HalfFloatType,depthBuffer:false}),baseline=new Float32Array(16*16*4*6);
   for(let face=0;face<6;face++){
    r.setRenderTarget(cube,face);r.setClearColor(new T.Color().setRGB(face/6,.25,.5),1);r.clear();
   }
   for(let face=0;face<6;face++){
    r.setRenderTarget(cube,face<2?1-face:face);gl.readPixels(0,0,16,16,gl.RGBA,gl.FLOAT,baseline.subarray(face*1024,(face+1)*1024));
   }
   r.setRenderTarget(null);const pixels=await readProbePixels(r,cube,16,1);
   let differences=0;for(let i=0;i<pixels.length;i++)if(pixels[i]!==baseline[i])differences++;
   probe={differences,error:gl.getError(),restored:r.getRenderTarget()===null};cube.dispose();
  }
  for(const system of systems)system.dispose();r.dispose();
  return {adapter:info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL),slots:slots.size,mismatch,drawn,probe};
 });
 console.log(JSON.stringify(result));expect(result.drawn).toBeGreaterThan(0);expect(result.slots).toBe(3);expect(result.mismatch).toBe(0);
 if(result.probe)expect(result.probe).toEqual({differences:0,error:0,restored:true});
});

for(const lighting of ['standard','dynamic'])test('WebGL Pinevale '+lighting+' renders across streamed tiles with the selected quality',async({page})=>{
 test.setTimeout(240000);
 const root=path.resolve('.'),origin='http://game.test',errors=[];
 page.on('pageerror',error=>{errors.push(error.message);console.log('PAGE ERROR',error.message);});
 page.on('console',message=>{if(/GL_INVALID|shader error|Startup failed|INVALID_OPERATION/i.test(message.text()))errors.push(message.text().slice(0,500));});
 await page.route(origin+'/**',async route=>{
  const file=path.resolve(root,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
  if(!file.startsWith(root+path.sep)||!existsSync(file)||!statSync(file).isFile())return route.fulfill({status:404});
  await route.fulfill({path:file});
 });
 await page.addInitScript(()=>{
  let seed=1234567;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');
  const raf=window.requestAnimationFrame;
  window.requestAnimationFrame=fn=>{if(fn.name==='loop')window.nightshift?.review?.pause();return raf.call(window,fn);};
 });
 await page.goto(origin+'/index.html?review=1&mode=free&renderer=webgl&map=vale&lighting='+lighting+'&volumeQuality=low',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden||document.getElementById('loadText')?.textContent.startsWith('Startup failed'),null,{timeout:180000});
 expect(errors).toEqual([]);
 const rows=await page.evaluate(lighting=>{
  const n=nightshift,r=n.renderer,gl=r.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info'),rows=[];
  const aa=lighting==='dynamic'?'taa2':'fxaa';n.review.pause();n.graphics.setAA(aa,aa);
  for(const z of [65,73,142,151]){
   n.review.reset(z);n.review.advance(10);
   const pixels=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   const colors=new Set();for(let i=0;i<pixels.length;i+=256)colors.add(pixels[i]);
   rows.push({z,colors:colors.size,trees:n.district.treeStats.visibleTrees,grass:n.district.sceneryStats.grassInstances,quality:n.northwoodDiagnostics().lighting,aa:n.graphics.info.aa,shadows:n.district.shadowStats?.triangles??0,cullMs:n.district.streaming.cullMs});
  }
  return {adapter:info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL),rows};
 },lighting);
 console.log(JSON.stringify(rows));
 for(const row of rows.rows){expect(row.colors).toBeGreaterThan(10);expect(row.trees).toBeGreaterThan(0);expect(row.grass).toBeGreaterThan(0);expect(row.quality).toBe(lighting);expect(row.aa).toBe(lighting==='dynamic'?'taa2':'fxaa');if(lighting==='dynamic')expect(row.shadows).toBeGreaterThan(0);}
 expect(errors).toEqual([]);
});
