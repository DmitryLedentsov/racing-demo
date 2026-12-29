import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import fs from 'node:fs';
import {forestQuality,forestFog,SETTINGS,SHADOW_LEVELS} from '../forest-quality.js';
import {createForestTreeBatches} from '../forest-lod.js';
import {buildForestModels} from '../forest-assets.js';
import {parseForestETC2,textureMemoryEstimate} from '../forest-textures.js';
import {buildDistrict,makeTrack} from '../road.js';
import {R} from '../physics-dependencies.js';
const root=new URL('../assets/forest/',import.meta.url),file=n=>fs.readFileSync(new URL(n,root));
const manifest=JSON.parse(file('models.json')),bin=file('models.bin'),bytes=bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength);
const textures=Object.fromEntries(fs.readdirSync(root).filter(x=>x.endsWith('.webp')).map(x=>[x.slice(0,-5),new T.Texture()]));
const asset={manifest,bytes,textures,mobile:true};
test('Northwood presets are complete, independent and mobile-aware',()=>{
 for(const level of ['off','low','medium','high','auto'])for(const [k,v] of Object.entries(forestQuality(level)))assert.ok(SETTINGS[k].includes(v));
 assert.ok(Object.values(forestQuality('off')).every(x=>x==='off'));
 assert.equal(forestQuality('auto',true).shadows,'low');assert.equal(forestQuality('auto',false).shadows,'medium');
 assert.equal(forestQuality('high',false,{ao:'off',sky:'bogus'}).ao,'off');assert.equal(forestQuality('high',false,{sky:'bogus'}).sky,'high');
 assert.ok(forestFog('clear')<forestFog('rain'));assert.equal(forestFog('rain','off'),0);
 assert.ok(SHADOW_LEVELS.high.size>SHADOW_LEVELS.low.size);
});
test('shadow batches are isolated from beauty, update only as needed, and disappear when retired',()=>{
 const scene=new T.Scene(),models=buildForestModels(asset,false),batch=createForestTreeBatches(scene,models.trees,true);
 const camera=new T.PerspectiveCamera(),centre=new T.Vector3(),worldFrustum={intersectsBox:()=>true,intersectsSphere:()=>true};
 const m=new T.Matrix4().makeScale(16,16,16);m.setPosition(5,0,5);
 const remove=batch.add(0,Float32Array.from(m.elements));batch.setQuality('medium',true);batch.updateShadows(centre);
 const proxies=()=>scene.children.filter(m=>m.visible&&m.userData.forestShadowProxy),p=proxies();
 assert.ok(p.length);assert.ok(p.every(m=>m.castShadow&&!m.layers.test(camera.layers)&&m.count===1));
 const version=p[0].instanceMatrix.version;batch.updateShadows(new T.Vector3(1,0,0));assert.equal(p[0].instanceMatrix.version,version);
 batch.update(camera,worldFrustum);assert.ok(scene.children.filter(m=>m.visible&&m.userData.treeBatch).every(m=>!m.castShadow&&m.receiveShadow));
 batch.setTrees({mode:'noTrees'});batch.updateShadows(centre);assert.equal(proxies().length,0);
 batch.setTrees({mode:'adaptive'});batch.updateShadows(centre);assert.ok(proxies().length);
 remove();batch.updateShadows(centre);assert.equal(proxies().length,0);
 batch.setQuality('off',false);assert.equal(proxies().length,0);
});
test('all seven active native ETC2 textures contain complete mip chains and reject malformed KTX',()=>{
 const names=fs.readdirSync(root).filter(x=>x.endsWith('.etc2.ktx')&&x!=='forest_floor.etc2.ktx');assert.equal(names.length,7);
 let encoded=0,raw=0;
 for(const n of names){const b=file(n),buffer=b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),t=parseForestETC2(buffer);
  assert.ok(t.isCompressedTexture&&!t.generateMipmaps);assert.equal(t.mipmaps.at(-1).width,1);assert.equal(t.mipmaps.at(-1).height,1);
  encoded+=textureMemoryEstimate(t);raw+=t.mipmaps.reduce((n,m)=>n+m.width*m.height*4,0);
  assert.throws(()=>parseForestETC2(buffer.slice(0,-1)));t.dispose();
 }
 assert.ok(encoded/raw<.13);
});
test('real Northwood district streams with no rural texture loads; settings can be changed at runtime',async()=>{
 await R.init();const scene=new T.Scene(),world=new R.World({x:0,y:-9.81,z:0}),track=makeTrack('forest');
 const district=buildDistrict(scene,world,track,textures,false,asset);
 const q=forestQuality('high');const probe=district.setForestQuality(q,'clear');assert.ok(probe?.isDataTexture);assert.equal(scene.environment,probe);
 const cam=new T.PerspectiveCamera(63,16/9,.1,850);cam.position.set(track.spawn.x,10,track.spawn.z+6);cam.lookAt(track.spawn.x,3,track.spawn.z-15);cam.updateMatrixWorld();
 district.setTrees({mode:'adaptive',distance:145,lod:25});district.setGrassDistance(50);district.beginRenderFrame();scene.onBeforeRender({info:{render:{frame:1}}},scene,cam);
 district.updateForestFrame(cam.position,.016);assert.ok(district.chunkCount()>0);
 const proxyCount=scene.children.filter(o=>o.userData.forestShadowProxy&&o.visible).length;assert.ok(proxyCount>0);
 const prev=district.treeStats;const shadowCam=district.keyLight.shadow.camera;shadowCam.layers.mask=17;scene.onBeforeRender({info:{render:{frame:1}}},scene,shadowCam);assert.deepEqual(district.treeStats,prev);
 district.setForestQuality(forestQuality('off'),'clear');assert.equal(scene.environment,null);assert.equal(scene.fog.density,0);
 assert.equal(scene.children.filter(o=>o.userData.forestShadowProxy&&o.visible).length,0);
 world.free();
});
test('road-first canopy ranking distinguishes foreground/open views from overlapping crowns',async()=>{
 const {rankForestView}=await import('../forest-visibility.js');
 const camera=new T.PerspectiveCamera(63,16/9,.1,850);camera.updateMatrixWorld();
 const item=(id,x,z,roadDistance)=>({e:{id,roadDistance,crown:new T.Vector3(x,0,z),crownWidth:3,crownHeight:4,sphere:new T.Sphere(new T.Vector3(x,0,z),5)},d:-z,level:0});
 const near=item(1,0,-12,2),behind=item(2,0,-24,24),open=item(3,14,-24,2);
 rankForestView([near,behind,open],camera);
 assert.ok(near.coverage<behind.coverage,JSON.stringify([near.coverage,behind.coverage]));
 assert.ok(behind.priority>open.priority);assert.ok(open.priority<behind.priority*.60);
});
test('road-density thinning retains roadside trees, reduces far forest, and preserves collider agreement',async()=>{
 const {tileData}=await import('../rural-data.js'),track=makeTrack('forest');
 const done=g=>{let r;do{r=g.next()}while(!r.done);return r.value;};
 const near=done(tileData(track,0,0,5,7)),far=done(tileData(track,5,0,5,7));
 const count=x=>x.treeLists.reduce((n,list)=>n+list.length/16,0);
 assert.ok(count(near)>count(far));assert.ok(count(far)<55,'deep forest density');
 assert.ok(near.pebbles.length>0&&near.pebbles.every(x=>x[3]<.36));
 assert.deepEqual(near.props,done(tileData(track,0,0,5,7,{physicsOnly:true})).props);
});
test('LOD transfer uses complementary per-instance masks for .24s and consolidates to one level',()=>{
 const scene=new T.Scene(),models=buildForestModels({...asset,mobile:false},false);
 const track={roadInfo(){return {distance:0};}},batch=createForestTreeBatches(scene,models.trees,false,track);
 const m=new T.Matrix4().makeScale(16,16,16);m.setPosition(0,0,0);batch.add(0,Float32Array.from(m.elements));
 batch.setRoadFocus(false);batch.setQuality('high',true);batch.setTrees({lod:35,distance:150});
 const camera=new T.PerspectiveCamera(),frustum={intersectsBox:()=>true,intersectsSphere:()=>true};
 const update=d=>{camera.position.set(0,3,-d);camera.lookAt(0,5,0);camera.updateMatrixWorld();batch.advance(.04);batch.update(camera,frustum);return scene.children.filter(o=>o.visible&&o.userData.treeBatch);};
 let transfer=false;
 for(let d=5;d<=39;d+=2){
  const visible=update(d);
  if(batch.treeStats.transitions){
   const roles=new Set(visible.map(o=>o.geometry.attributes.forestLodMix.array[1]));
   assert.ok(roles.has(1)&&roles.has(2));assert.equal(batch.treeStats.visibleTrees,1);transfer=true;
  }
 }
 assert.ok(transfer,'must observe a live LOD crossfade');
 for(let i=0;i<20;i++)update(39);
 assert.equal(batch.treeStats.transitions,0);
 assert.equal(new Set(update(39).map(o=>o.userData.forestLOD)).size,1);
});
test('shadow LOD slider upgrades caster geometry without making proxies visible in beauty',()=>{
 const scene=new T.Scene(),models=buildForestModels({...asset,mobile:false},false);
 const batch=createForestTreeBatches(scene,models.trees,false);
 for(const d of [5,15,28,40,58]){const m=new T.Matrix4().makeScale(16,16,16);m.setPosition(d,0,0);batch.add(0,Float32Array.from(m.elements));}
 batch.setQuality('high',true);batch.setShadowLodDistance(15);batch.updateShadows(new T.Vector3());
 const lo=batch.shadowStats;batch.setShadowLodDistance(70);batch.updateShadows(new T.Vector3());
 const hi=batch.shadowStats;assert.equal(hi.lodDistance,70);assert.ok(hi.triangles>lo.triangles&&hi.near>lo.near);
 assert.ok(scene.children.filter(o=>o.visible&&o.userData.forestShadowProxy).every(o=>!o.layers.isEnabled(0)&&o.layers.isEnabled(4)));
});

test('World AO and terrain palette options remain independent, with array mip memory accounted',()=>{
 const q=forestQuality('high',false,{ao:'high',aoAlgorithm:'ssao'});
 assert.equal(q.aoAlgorithm,'ssao');assert.equal(q.ao,'high');
 assert.equal(forestQuality('high').aoAlgorithm,'gtao');
 assert.equal(forestQuality('auto',false).aoAlgorithm,'ssao');
 assert.equal(forestQuality('off',false,{ao:'high'}).aoAlgorithm,'ssao');
 const a=new T.DataArrayTexture(new Uint8Array(4*4*7*4),4,4,7);a.generateMipmaps=true;
 assert.equal(textureMemoryEstimate(a),(16+4+1)*4*7);
 for(let i=0;i<7;i++)for(const type of ['color','data'])for(const suffix of ['','_mobile'])
  assert.ok(fs.statSync(new URL('nw_layer_'+i+'_'+type+suffix+'.webp',root)).size>5000);
});
