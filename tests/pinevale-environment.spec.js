import {test,expect} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
import {billboardMipmaps} from '../billboard-texture.js';

// Serve the checked-in browser game directly; no development server required.
const root=path.resolve('.');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
const hardwareAudit=!!process.env.VALE_HARDWARE_AUDIT;
test.use({viewport:hardwareAudit?{width:1920,height:1080}:{width:720,height:405},deviceScaleFactor:1,launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:hardwareAudit?['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-webgpu','--ignore-gpu-blocklist','--enable-features=Vulkan','--use-angle=vulkan','--disable-vulkan-surface']:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']}});
test.setTimeout(240000);
async function saveProbes(page,style,mode){
 if(!process.env.BAKE_VALE_PROBES)return;
 const result=await page.evaluate(()=>Array.from({length:3},(_,i)=>{const probe=nightshift.review.readValeProbe(i);if(!probe)throw Error('Missing reflection probe');const bytes=new Uint8Array(probe.data.buffer,probe.data.byteOffset,probe.data.byteLength);let encoded='';for(let j=0;j<bytes.length;j+=32768)encoded+=String.fromCharCode(...bytes.subarray(j,j+32768));return {size:probe.size,levels:probe.levels,data:btoa(encoded)};}));
 const header=Buffer.alloc(12);header.writeUInt32LE(result[0].size,0);header.writeUInt32LE(result[0].levels,4);header.writeUInt32LE(3,8);
 const packed=Buffer.concat([header,...result.map(p=>Buffer.from(p.data,'base64'))]);
 await writeFile(path.join(root,'assets/vale',style==='ponderosa'?'pines':'','probes-'+mode+'.bin'),gzipSync(packed));
}

async function setup(page,origin='http://game.test'){
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
 page.on('console',m=>{if(m.type()==='warning'&&/probe|HDR|readRenderTarget|WebGL/i.test(m.text()))console.log('WARN',m.text().slice(0,600));if((m.type()==='error'&&/shader|GL_INVALID|THREE|program/i.test(m.text()))||/INVALID_OPERATION|deleted buffer|INVALID_VALUE|THREE\.TSL:|GPUValidationError/i.test(m.text()))errors.push(m.text());});
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
  localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');
 });
 await page.route(origin+'/**',async route=>{
  const pathname=decodeURIComponent(new URL(route.request().url()).pathname),file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root+path.sep))return route.fulfill({status:403});
  try{await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});}
  catch{await route.fulfill({status:404});}
 });
 return errors;
}
async function open(page,query){
 const errors=await setup(page);
 await page.goto('http://game.test/index.html?review=1&mode=free&physics=single&renderer=webgl&map=vale&'+query,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(10);});
 return errors;
}

test('Billboard mipmaps preserve edge colour without filling transparent gaps',()=>{
 const data=new Uint8Array([255,128,32,255,0,0,0,0,0,0,0,0,0,0,0,0]);
 const [base,mip]=billboardMipmaps(data,2,2,.3);
 expect(Array.from(base.data.subarray(4,8))).toEqual([255,128,32,0]);
 expect(Array.from(mip.data.subarray(0,3))).toEqual([255,128,32]);
 expect(mip.data[3]).toBeGreaterThan(0);expect(mip.data[3]).toBeLessThan(255);
});

test('Cross Billboards keep four triangles per object and preserve cutout gaps',async({page})=>{
 const errors=await open(page,'lighting=standard&volumeQuality=off&trees=ponderosa&grass=natural&crossTrees=on&crossRocks=on&crossGrass=on&crossAlpha=on');
 await page.locator('#settings').click();
 await expect(page.getByRole('heading',{name:'Cross Billboard rendering'})).toBeInViewport();
 for(const id of ['crossTrees','crossRocks','crossGrass','crossAlpha','applyCrossBillboards'])await expect(page.locator('#'+id)).toBeVisible();
 await page.keyboard.press('Escape');
 const snapshot=await page.evaluate(()=>{
  const {district,car}=nightshift,meshes=[];
  car.root.parent.traverseVisible(o=>{
   if(o.isInstancedMesh&&o.material.userData.crossBillboard&&o.count>0)meshes.push({name:o.material.name,triangles:o.geometry.index.count/3,alpha:o.material.alphaTest});
  });
  const cards=district.reflectionTrees.map(levels=>levels[3][0]);
  const atlas=cards[0].m.map.image,{data}=atlas;
  let gaps=false;
  for(let y=0;y<atlas.height&&!gaps;y++){
   let state=0;
   for(let x=0;x<atlas.width/2;x++){
    const opaque=data[(y*atlas.width+x)*4+3]>192;
    if(opaque&&state===0)state=1;else if(!opaque&&state===1)state=2;else if(opaque&&state===2){gaps=true;break;}
   }
  }
  return {meshes,gaps,trees:district.treeStats,scenery:district.sceneryStats,cards:cards.map(p=>p.g.index.count/3),photos:cards.map(p=>p.m.map.userData.crossPhoto),mips:cards[0].m.map.mipmaps.length};
 });
 expect(snapshot.gaps).toBe(true);expect(snapshot.cards).toEqual([4,4,4,4,4]);
 expect(snapshot.photos.every(p=>p.resolution>=4096&&p.views===2)).toBe(true);expect(snapshot.mips).toBeGreaterThan(10);
 console.log('High quality Cross Billboard photos:',snapshot.photos);
 expect(snapshot.trees.lod3).toBeGreaterThan(0);expect(snapshot.trees.lod0+snapshot.trees.lod1+snapshot.trees.lod2).toBe(0);
 expect(snapshot.scenery.grassInstances).toBeGreaterThan(0);expect(snapshot.scenery.grassTriangles).toBe(snapshot.scenery.grassInstances*4);
 expect(snapshot.scenery.rockNearInstances).toBeGreaterThan(0);expect(snapshot.scenery.rockFarInstances).toBe(0);
 expect(snapshot.meshes.length).toBeGreaterThan(0);expect(snapshot.meshes.every(m=>m.triangles===4&&m.alpha>0)).toBe(true);
 expect(errors).toEqual([]);
});

test('Cross Billboard controls work independently with opaque cards and original grass',async({page})=>{
 const origin='http://localhost',errors=await setup(page,origin);
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer=webgpu&map=vale&lighting=standard&volumeQuality=off&trees=original&grass=original&crossTrees=on&crossRocks=off&crossGrass=on&crossAlpha=off&crossPhotoResolution=2048');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(3);});
 const snapshot=await page.evaluate(()=>{
  const {district,car}=nightshift,meshes=[];
  car.root.parent.traverseVisible(o=>{
   if(o.isInstancedMesh&&o.material.userData.crossBillboard&&o.count>0)meshes.push({name:o.material.name,triangles:o.geometry.index.count/3,alpha:o.material.alphaTest});
  });
  return {api:nightshift.renderer.isWebGPURenderer?'webgpu':'webgl',meshes,trees:district.treeStats,scenery:district.sceneryStats};
 });
 expect(snapshot.trees.lod3).toBeGreaterThan(0);expect(snapshot.trees.lod0+snapshot.trees.lod1+snapshot.trees.lod2).toBe(0);
 expect(snapshot.scenery.grassInstances).toBeGreaterThan(0);expect(snapshot.scenery.grassTriangles).toBe(snapshot.scenery.grassInstances*4);
 expect(snapshot.meshes.some(m=>m.name.includes('tree-'))).toBe(true);expect(snapshot.meshes.some(m=>m.name.includes('grass-'))).toBe(true);
 expect(snapshot.meshes.every(m=>!m.name.includes('rock-')&&m.triangles===4&&m.alpha===0)).toBe(true);
 expect(snapshot.scenery.rockFarInstances+snapshot.scenery.rockNearInstances).toBeGreaterThan(0);
 console.log('Cross Billboard active renderer:',snapshot.api);
 await expect(page.locator('#crossRocks')).not.toBeChecked();await expect(page.locator('#crossAlpha')).not.toBeChecked();
 expect(errors).toEqual([]);
});

test('Cross Billboard alpha-aware mipmaps render on native WebGPU',async({page})=>{
 const origin='http://localhost',errors=await setup(page,origin);
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer=webgpu&map=vale&lighting=standard&volumeQuality=off&trees=ponderosa&grass=natural&crossTrees=on&crossRocks=off&crossGrass=on&crossAlpha=on&crossPhotoResolution=2048');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 test.skip(await page.evaluate(()=>!nightshift.renderer.isWebGPURenderer),'Native WebGPU unavailable');
 await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(3);});
 const result=await page.evaluate(()=>({trees:nightshift.district.treeStats,grass:nightshift.district.sceneryStats,cards:nightshift.district.reflectionTrees.map(levels=>({mips:levels[3][0].m.map.mipmaps.length,resolution:levels[3][0].m.map.userData.crossPhoto.resolution}))}));
 expect(result.trees.lod3).toBeGreaterThan(0);expect(result.cards.every(p=>p.resolution===2048&&p.mips>10)).toBe(true);
 expect(result.grass.grassInstances).toBeGreaterThan(0);expect(result.grass.grassTriangles).toBe(result.grass.grassInstances*4);
 expect(errors).toEqual([]);
});

test('Cross Billboard mode also renders Backroads foliage and rocks',async({page})=>{
 const errors=await setup(page);
 await page.goto('http://game.test/index.html?review=1&mode=free&physics=single&renderer=webgl&map=rural&grass=photo&crossTrees=on&crossRocks=on&crossGrass=on&crossAlpha=on');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(3);});
 const meshes=await page.evaluate(()=>{
  const result=[];nightshift.car.root.parent.traverseVisible(o=>{
   if(o.isInstancedMesh&&o.count>0&&o.material.userData.crossBillboard)result.push({name:o.material.name,triangles:o.geometry.index.count/3});
  });return result;
 });
 expect(meshes.some(m=>m.name.includes('tree-'))).toBe(true);
 expect(meshes.some(m=>m.name.includes('rock-'))).toBe(true);
 expect(meshes.some(m=>m.name.includes('grass'))).toBe(true);
 expect(meshes.every(m=>m.triangles===4)).toBe(true);
 expect(errors).toEqual([]);
});

test('Ponderosa, natural grass, road relief and baked world render together',async({page})=>{
 const errors=await open(page,'lighting=standard&trees=ponderosa&grass=natural');
 const result=await page.evaluate(()=>{
  const {track,district,graphics}=nightshift,diagnostic=nightshift.northwoodDiagnostics();
  const r=track.profile(15),heights=[];
  for(let i=0;i<30;i++){const x=r.center+(i-15)*.15/r.invMain;heights.push(district.groundHeight(x,15)-track.height(x,15));}
  return {map:nightshift.mapId,styles:[track.treeStyle,track.grassStyle],trees:district.treeStats,scenery:district.sceneryStats,bake:diagnostic.bake,ao:graphics.info.worldAO,ssr:graphics.info.ssrActive,relief:Math.max(...heights)-Math.min(...heights),maps:[...document.querySelector('#mapSelect').options].map(o=>o.value)};
 });
 console.log(JSON.stringify(result));
 expect(result.map).toBe('vale');expect(result.styles).toEqual(['ponderosa','natural']);
 expect(result.maps).toEqual(['rural','vale']);expect(result.trees.visibleTrees).toBeGreaterThan(0);
 expect(result.trees.triangles).toBeLessThanOrEqual(result.trees.budget);
 expect(result.scenery.grassInstances).toBeGreaterThan(0);expect(result.scenery.grassInstances).toBeLessThan(result.scenery.grassCandidates);
 const liveGrass=await page.evaluate(()=>{let count=0;nightshift.car.root.parent.traverseVisible(o=>{if(o.isInstancedMesh&&o.geometry.hasAttribute('forestGrassRank'))count+=o.count;});return count;});
 expect(liveGrass).toBe(result.scenery.grassInstances);
 expect(result.bake.treeStyle).toBe('ponderosa');expect(result.ao).toBe('off');expect(result.ssr).toBe(false);expect(result.relief).toBeGreaterThan(.004);expect(result.relief).toBeLessThan(.055);
 expect(errors).toEqual([]);
 expect(result.bake.reflections).toBe('offline');expect(result.bake.probes).toBe(3);
 const volume=await page.evaluate(()=>{
  const n=nightshift,v=n.car.root.parent.userData.volumePreview;
  if(!v)return null;
  const version=v.map.version,bytes=v.map.image.data;
  n.review.reset(170);n.review.advance(4);
  const p=n.camera.position,lit=v.sunAt(p.x,p.y+70,p.z);
  return {worker:v.stats.worker,active:v.stats.active,stable:v.map.version===version&&v.map.image.data===bytes,lit};
 });
 expect(volume).toMatchObject({worker:true,active:true,stable:true});expect(volume.lit).toBeGreaterThan(.9);
 const adaptation=await page.evaluate(async()=>{
  const {updateVolume}=await import('./volumetric-preview.js?v=volume-depth1'),n=nightshift,v=n.car.root.parent.userData.volumePreview,camera=n.camera.clone();
  camera.position.y+=70;const u={volStrength:{value:0},volExposure:{value:1},volWorld:{value:camera.matrixWorld.clone()},volInv:{value:camera.projectionMatrixInverse.clone()}};
  const old=v.exposure;
  camera.lookAt(camera.position.clone().add({x:67,y:66,z:-34}));camera.updateMatrixWorld();
  for(let i=0;i<12;i++)updateVolume(v,camera,u,.1);const toward=v.exposure;
  camera.lookAt(camera.position.clone().add({x:-67,y:-66,z:34}));camera.updateMatrixWorld();
  for(let i=0;i<24;i++)updateVolume(v,camera,u,.1);const away=v.exposure;v.exposure=old;
  return {toward,away};
 });
 expect(adaptation.toward).toBeLessThan(.7);expect(adaptation.away).toBeGreaterThan(.95);
 const rut=await page.evaluate(()=>{const n=nightshift,z=15,x=n.track.center(z),before=n.district.groundHeight(x,z);n.track.stampVisualRut(x,z-1,x,z+1,.065);let maximum=0,directed=false;n.car.root.parent.traverse(o=>{const attr=o.geometry?.attributes.valeDeformation,info=o.geometry?.attributes.valeRutInfo;if(attr)for(let i=0;i<attr.count;i++){maximum=Math.max(maximum,attr.getX(i));if(attr.getX(i)>.015&&info&&Math.abs(info.getY(i))>.8)directed=true;}});const depth=before-n.district.groundHeight(x,z),cells=n.district.streaming.visualRuts;n.track.clearVisualRuts();return {depth,maximum,directed,cells,cleared:n.district.streaming.visualRuts};});
 expect(rut.depth).toBeGreaterThan(.015);expect(rut.maximum).toBeGreaterThan(.015);expect(rut.directed).toBe(true);expect(rut.cells).toBeGreaterThan(0);expect(rut.cleared).toBe(0);
 await page.evaluate(()=>{nightshift.review.setSpeed(35);nightshift.review.raceAdvance(40,{gas:.5});});
 expect(await page.evaluate(()=>nightshift.district.streaming.visualRuts)).toBeGreaterThan(0);
 await page.evaluate(()=>{nightshift.review.reset(130);nightshift.review.advance(10);});
 await page.screenshot({path:'/tmp/pinevale-environment-baked.png'});
 const close=await page.evaluate(()=>{
  const n=nightshift;n.review.reset(130);n.review.cameraMode(4);n.review.advance(120);
  const idle=n.camera.fov,distance=n.camera.position.distanceTo(n.car.root.position);
  n.review.setSpeed(100);n.review.advance(48,{gas:1});
  return {idle,fast:n.camera.fov,distance};
 });
 expect(close.distance).toBeGreaterThan(4);expect(close.distance).toBeLessThan(8);expect(close.fast).toBeGreaterThan(close.idle+.3);
 expect(errors).toEqual([]);
});

test('Original vegetation remains selectable with dynamic lighting',async({page})=>{
 const errors=await open(page,'lighting=dynamic&trees=original&grass=original');
 const result=await page.evaluate(()=>({styles:[nightshift.track.treeStyle,nightshift.track.grassStyle],trees:nightshift.district.treeStats,scenery:nightshift.district.sceneryStats,diagnostic:nightshift.northwoodDiagnostics()}));
 console.log(JSON.stringify(result));expect(result.styles).toEqual(['original','original']);expect(result.trees.visibleTrees).toBeGreaterThan(0);expect(result.diagnostic.lighting).toBe('dynamic');expect(errors).toEqual([]);
 await page.evaluate(()=>{nightshift.review.reset(130);nightshift.review.advance(10);});
 await page.screenshot({path:'/tmp/pinevale-environment-dynamic.png'});
 await page.locator('#settings').click();await page.locator('#treeStyle').selectOption('ponderosa');
 await page.waitForFunction(()=>window.nightshift?.track.treeStyle==='ponderosa'&&document.getElementById('loading').hidden,null,{timeout:180000});
 await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(10);});
 const extra=await page.evaluate(()=>nightshift.northwoodDiagnostics());expect(extra.lighting).toBe('dynamic');expect(extra.shadow.triangles).toBeGreaterThan(0);expect(extra.beautyTrees.triangles).toBeLessThanOrEqual(extra.beautyTrees.budget);expect(errors).toEqual([]);
});


test('Baked High loads the finished cubemaps and the previous photo grass',async({page})=>{
 const errors=await open(page,'lighting=high&trees=ponderosa&grass=photo');
 const d=await page.evaluate(()=>({diagnostic:nightshift.northwoodDiagnostics(),grass:nightshift.track.grassStyle,texture:nightshift.sceneHDR.texture.isPMREMTexture}));
 expect(d.grass).toBe('photo');expect(d.texture).toBe(true);expect(d.diagnostic.bake.reflections).toBe('offline');expect(d.diagnostic.bake.probes).toBe(3);expect(d.diagnostic.bake.sun).toEqual([1024,2048,82]);expect(d.diagnostic.worldAO).toBe('off');expect(d.diagnostic.ssrActive).toBe(false);expect(errors).toEqual([]);
});


test('Production worker streams the fixed Pinevale archive with new trees',async({page})=>{
 const errors=await setup(page);
 await page.goto('http://game.test/index.html?map=vale&mode=free&physics=worker&renderer=webgl&lighting=standard&trees=ponderosa&grass=natural',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.nightshift?.profile&&document.getElementById('loading').hidden,null,{timeout:180000});
 const initial=await page.evaluate(()=>({status:nightshift.profile.status(),stream:nightshift.district.streaming}));
 expect(initial.status.mode).toBe('worker');expect(initial.stream.remote).toBe(true);expect(initial.stream.collisionWorker).toBe(true);
 await page.evaluate(()=>nightshift.diagnosticCapture.start({noRender:true,noAudio:true,noEffects:false}));
 await page.keyboard.down('w');
 await page.waitForFunction(t=>nightshift.profile.status().tick>t+60,initial.status.tick,{timeout:30000});
 await page.keyboard.up('w');
 await page.evaluate(()=>nightshift.diagnosticCapture.stop());
 expect(errors).toEqual([]);
});


test('Driving through tile boundaries keeps vegetation buffers valid and stamps rival ruts',async({page})=>{
 const errors=await open(page,'lighting=dynamic&trees=ponderosa&grass=natural');
 const result=await page.evaluate(async()=>{
  const n=nightshift,scene=n.car.root.parent;
  const mesh=scene.children.find(o=>o.userData.treeBatch&&o.visible);
  const near=()=>{let count=0;for(const m of scene.children){if(!m.userData.treeBatch||!m.visible)continue;const a=m.instanceMatrix.array;for(let i=0;i<m.count;i++)if(Math.hypot(a[16*i+12]-n.camera.position.x,a[16*i+14]-n.camera.position.z)<28)count++;}return count;};
  const frames=[];
  for(const z of [65,71,73,78,142,145,151]){
   n.review.reset(z);n.review.advance(10);n.review.setSpeed(32);n.review.raceAdvance(8,{gas:.4});
   frames.push({z,near:near(),trees:n.district.treeStats.visibleTrees,grass:n.district.sceneryStats.grassInstances,tiles:n.district.streaming.loaded});
  }
  // Advance the actual incremental streaming queue with a pack focus far
  // behind the player's camera. The currently viewed terrain must stay ready.
  const incremental=[];
  for(let z=153;z<=249;z+=8){
   const x=n.track.center(z),y=n.track.height(x,z),player={x,y,z};
   n.district.updateStreaming({x:n.track.center(25),y,z:25},{x:0,z:40},player);
   for(let j=0;j<12;j++)n.district.pump(1.5);
   if(z===153||z===225||z===249){
    n.camera.position.set(x,y+3,z-6);n.camera.lookAt(n.track.center(z+10),n.track.height(n.track.center(z+10),z+10),z+10);n.camera.updateMatrixWorld();n.review.render();
    const tile=scene.children.some(group=>group.children?.some(o=>{const p=o.geometry?.attributes.position;return !!o.geometry?.attributes.surfaceBlend&&Math.floor(p.getX(0)/72)===Math.floor(x/72)&&Math.floor(p.getZ(0)/72)===Math.floor(z/72);}));
    incremental.push({z,tile,near:near(),pending:n.district.streaming.pending});
   }
  }
  const initialWorkerTiles=n.district.streaming.workerTiles;
  n.district.plan(500,n.track.center(500));
  for(let i=0;i<90&&n.district.streaming.workerTiles===initialWorkerTiles;i++){
   n.district.pump(1.5);await new Promise(requestAnimationFrame);
  }
  const workerTiles=n.district.streaming.workerTiles-initialWorkerTiles;
  n.review.reset(151);n.review.advance(10);
  const {retireBorrowedGeometry}=await import('./render-retirement.js');
  const T=await import('three');const source=new T.BoxGeometry(),borrowed=new T.BufferGeometry();borrowed.setIndex(source.index);borrowed.setAttribute('position',source.attributes.position);borrowed.setAttribute('instanceFade',new T.InstancedBufferAttribute(new Float32Array(4),1));
  let safe=false;borrowed.addEventListener('dispose',()=>{safe=borrowed.index===null&&borrowed.attributes.position===undefined&&!!borrowed.attributes.instanceFade;});retireBorrowedGeometry(borrowed,source);
  const p=n.track.spawnAt(151),fake={speed:22,position:new T.Vector3(p.x,0,p.z),velocity:new T.Vector3(0,0,6),wheels:[{contact:true,detached:false,point:new T.Vector3(p.x+.7,0,p.z),rutDepth:.045}]};
  const before=n.district.streaming.visualRuts;n.tireFX.update(.02,[fake],n.vehicle);fake.wheels[0].point.z+=1.3;n.tireFX.update(.02,[fake],n.vehicle);const after=n.district.streaming.visualRuts;
  return {frames,incremental,workerTiles,safe,sourceIntact:!!source.index&&!!source.attributes.position,rivalAdded:after>before,initialMesh:!!mesh};
 });
 console.log('Streaming repair',JSON.stringify(result));expect(result.safe&&result.sourceIntact&&result.rivalAdded&&result.initialMesh).toBe(true);expect(result.workerTiles).toBeGreaterThan(0);
 for(const frame of result.incremental){expect(frame.tile).toBe(true);expect(frame.near).toBeGreaterThan(0);}
 for(const frame of result.frames){expect(frame.near).toBeGreaterThan(0);expect(frame.trees).toBeGreaterThan(0);expect(frame.grass).toBeGreaterThan(0);}
 expect(errors).toEqual([]);await page.screenshot({path:'/tmp/pinevale-repair-dynamic.png'});
 await page.setViewportSize({width:1280,height:720});
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await page.evaluate(()=>{const n=nightshift,z=147,x=n.track.center(z)+1.2,y=n.district.groundHeight(x,z);n.graphics.resize();n.camera.position.set(x,y+2.15,z);n.camera.lookAt(n.track.center(z+9),n.track.height(n.track.center(z+9),z+9),z+9);n.camera.updateMatrixWorld();n.review.render();});
 await page.screenshot({path:'/tmp/pinevale-repair-road.png'});expect(errors).toEqual([]);
});

if(process.env.BAKE_VALE_PROBES)for(const style of ['ponderosa','original'])for(const mode of ['standard','high'])test('offline reflection '+style+' '+mode,async({page})=>{
 const errors=await open(page,`lighting=${mode}&trees=${style}&grass=natural&captureProbes=1`);
 expect(errors).toEqual([]);
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().bake.probes)).toBe(3);
 await saveProbes(page,style,mode);
});

if(process.env.VALE_GEOMETRY_CAPTURE)for(const [trees,grass] of [['ponderosa','natural'],['original','original']])test('vegetation geometry capture '+trees,async({page})=>{
 const errors=await open(page,`lighting=dynamic&trees=${trees}&grass=${grass}`);
 await page.setViewportSize({width:1280,height:720});
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const frames=[];
 for(const z of [14,147]){
  const result=await page.evaluate(z=>{
   const n=nightshift;n.review.reset(z);n.review.advance(10);n.graphics.resize();
   const x=n.track.center(z)+.8,y=n.district.groundHeight(x,z);
   n.camera.position.set(x,y+2.35,z);n.camera.lookAt(n.track.center(z+15),n.track.height(n.track.center(z+15),z+15)+1.2,z+15);n.camera.updateMatrixWorld();n.review.render();
   const groups={};n.car.root.parent.traverseVisible(o=>{if(!o.isInstancedMesh||!o.layers.test(n.camera.layers))return;const name=o.userData.treeBatch?'trees':o.material.name||'other';const group=groups[name]??={instances:0,triangles:0};group.instances+=o.count;group.triangles+=o.count*(o.geometry.index?.count??o.geometry.attributes.position.count)/3;});
   return {z,trees:n.district.treeStats,grass:n.district.sceneryStats,groups,shadows:n.district.shadowStats,render:n.renderer.info.render};
  },z);
  frames.push(result);await page.screenshot({path:`/tmp/vale-geometry-${process.env.VALE_GEOMETRY_CAPTURE}-${trees}-${z}.png`});
 }
 console.log('Geometry capture',trees,JSON.stringify(frames));expect(errors).toEqual([]);
});


test('Graphics API selection and WebGPU fallback preserve baked lighting',async({page})=>{
 const errors=await setup(page);
 await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}));
 await page.goto('http://game.test/index.html?review=1&mode=free&physics=single&renderer=webgl&map=vale&lighting=standard&trees=ponderosa&grass=natural');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 await page.locator('#settings').click();
 await page.locator('#rendererAPI').selectOption('webgpu');
 await page.waitForURL(/renderer=webgpu/);
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 expect(await page.evaluate(()=>localStorage.getItem('nightshift-renderer'))).toBe('webgpu');
 await page.keyboard.press('F3');
 await expect(page.locator('#perfAPI')).toHaveText('WebGL 2');
 await expect(page.locator('#rendererStatus')).toContainText('WebGPU unavailable');
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().lighting)).toBe('standard');
 expect(errors).toEqual([]);
});

test('Native WebGPU renders Pinevale baked lighting and reports the active API',async({page})=>{
 const origin='http://localhost';
 const errors=await setup(page,origin);
 await page.addInitScript(()=>{
  if(!globalThis.GPUDevice)return;
  window.terrainShaderValidation=[];
  const create=GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule=function(descriptor){
   if(descriptor.label?.includes('fragment_Pinevale terrain PBR'))window.terrainShaderValidation.push(!/smoothstep\(\s*2\.0,\s*13\.0,\s*0\.0\s*\)/.test(descriptor.code));
   return create.call(this,descriptor);
  };
 });
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer=webgpu&map=vale&lighting=standard&trees=ponderosa&grass=natural');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 test.skip(await page.evaluate(()=>!nightshift.renderer.isWebGPURenderer),'Native WebGPU unavailable in this browser');
 await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(2);});
 await page.keyboard.press('F3');
 await expect(page.locator('#perfAPI')).toHaveText('WebGPU');
 const d=await page.evaluate(()=>nightshift.northwoodDiagnostics());
 expect(d.lighting).toBe('standard');expect(d.bake.probes).toBe(3);expect(d.worldAO).toBe('off');expect(d.volume).toMatchObject({worker:true,active:true});
 expect(d.beautyTrees.triangles).toBeGreaterThan(0);
 const validated=await page.evaluate(()=>window.terrainShaderValidation);expect(validated.length).toBeGreaterThan(0);expect(validated.every(Boolean)).toBe(true);
 // Stable terrain/grass buffers must not be reuploaded for each render pass.
 const steadyUpload=await page.evaluate(async()=>{
  const n=nightshift,queue=n.renderer.backend.device.queue;
  n.review.render();n.review.render();await queue.onSubmittedWorkDone();
  let bytes=0;const write=queue.writeBuffer;
  queue.writeBuffer=function(buffer,offset,data,start=0,size){
   bytes+=(size??((data.length??data.byteLength)-start))*(data.BYTES_PER_ELEMENT??1);
   return write.apply(this,arguments);
  };
  try{for(let i=0;i<3;i++)n.review.render();await queue.onSubmittedWorkDone();}
  finally{queue.writeBuffer=write;}
  return bytes/3;
 });
 expect(steadyUpload).toBeLessThan(256*1024);
 const frame=await readGPUFrame(page,'/tmp/pinevale-webgpu-baked.png');console.log('ROAD PIXELS',JSON.stringify(frame));expect(frame.roadColors).toBeGreaterThan(15);expect(frame.roadWarm).toBeGreaterThan(.5);
 expect(frame.colors).toBeGreaterThan(100);expect(frame.opaque).toBe(1);
 await page.locator('#settings').click();await page.locator('#tab-northwood').click();
 await page.locator('#stageLight').selectOption('high');
 await page.waitForURL(/lighting=high/);
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 const high=await page.evaluate(()=>{nightshift.review.pause();return nightshift.northwoodDiagnostics();});
 expect(high.renderer).toBe('WebGPU');expect(high.bake.sun).toEqual([1024,2048,82]);expect(high.bake.probes).toBe(3);
 expect((await readGPUFrame(page)).colors).toBeGreaterThan(100);
 expect(errors).toEqual([]);
});


test('Native WebGPU supports dynamic terrain, wet SSR and shadow diagnostics',async({page})=>{
 const origin='http://localhost',errors=await setup(page,origin);
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer=webgpu&map=vale&lighting=dynamic&trees=ponderosa&grass=natural');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 test.skip(await page.evaluate(()=>!nightshift.renderer.isWebGPURenderer),'Native WebGPU unavailable in this browser');
 await page.evaluate(()=>nightshift.review.pause());
 await page.locator('#settings').click();await page.locator('#tab-northwood').click();
 await page.locator('#nw-reflections').selectOption('high');await page.locator('#nw-ssr').selectOption('on');
 await page.locator('#nw-debug').selectOption('shadow');
 await page.evaluate(()=>{const n=nightshift;n.track.weather.cover=.8;n.graphics.setAA('off');n.review.advance(2);});
 expect(await page.evaluate(()=>nightshift.graphics.info.ssrActive)).toBe(true);
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().beautyTrees.terrainCulled)).toBeGreaterThan(0);
 await page.locator('#nw-debug').selectOption('normal');
 await page.evaluate(async()=>{nightshift.review.advance(2);await nightshift.renderer.backend.device.queue.onSubmittedWorkDone();});
 const frame=await readGPUFrame(page,'/tmp/pinevale-webgpu-dynamic.png');
 expect(frame.colors).toBeGreaterThan(100);expect(frame.opaque).toBe(1);
 await page.evaluate(()=>{nightshift.graphics.setAA('msaa4');nightshift.review.render();});
 expect(await page.evaluate(()=>nightshift.graphics.info.ssrActive)).toBe(true);
 expect((await readGPUFrame(page)).colors).toBeGreaterThan(100);
 await page.locator('#nw-ao').selectOption('high');await page.locator('#nw-aoAlgorithm').selectOption('gtao');
 await page.evaluate(()=>{const n=nightshift;n.race.setMode('race');n.graphics.setAA('taa4','fxaa');n.review.raceAdvance(8);});
 const race=await page.evaluate(()=>({cars:nightshift.race.entries.length,ao:nightshift.graphics.info.worldAOActive,ssr:nightshift.graphics.info.ssrActive}));
 expect(race).toEqual({cars:6,ao:true,ssr:false});
 expect((await readGPUFrame(page)).colors).toBeGreaterThan(100);
 await page.locator('#tab-graphics').click();await page.locator('#dynamicShadowResolution').selectOption('512');
 await page.evaluate(()=>nightshift.review.render());
 let lod=await page.evaluate(()=>nightshift.northwoodDiagnostics());expect(lod.shadowMap).toBe(512);expect(lod.shadowEnabled).toBe(true);
 expect(lod.shadow.lodDistance).toBeLessThan(26);
 const guard=await page.evaluate(()=>{
  const n=nightshift,scene=n.car.root.parent,camera=n.camera;
  const state=()=>scene.children.filter(o=>o.userData.forestShadowProxy&&o.visible).map(o=>[o.id,o.count,...o.instanceMatrix.array.subarray(0,o.count*16)]);
  const rotation=camera.quaternion.clone(),before=state();camera.rotateY(Math.PI);camera.updateMatrixWorld();n.review.render();
  const after=state();camera.quaternion.copy(rotation);camera.updateMatrixWorld();n.review.render();
  return {count:before.length,stable:JSON.stringify(before)===JSON.stringify(after)};
 });
 expect(guard.count).toBeGreaterThan(0);expect(guard.stable).toBe(true);
 await page.evaluate(()=>{const n=nightshift;n.camera.position.z-=85;n.camera.updateMatrixWorld();n.review.render();});
 lod=await page.evaluate(()=>nightshift.northwoodDiagnostics());expect(lod.vehicleLOD.some(v=>v.id>0&&v.body==='far')).toBe(true);
 expect(lod.scenery.rockFarInstances).toBeGreaterThan(0);
 await page.locator('#dynamicShadowResolution').selectOption('off');
 await page.evaluate(()=>nightshift.review.render());
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().shadowEnabled)).toBe(false);
 expect(errors).toEqual([]);
});



test('Native WebGPU captures replacement baked probes with the original vegetation',async({page})=>{
 const origin='http://localhost',errors=await setup(page,origin);
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer=webgpu&map=vale&lighting=standard&trees=original&grass=original&captureProbes=1');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 test.skip(await page.evaluate(()=>!nightshift.renderer.isWebGPURenderer),'Native WebGPU unavailable in this browser');
 const d=await page.evaluate(()=>{nightshift.review.pause();return nightshift.northwoodDiagnostics();});
 expect(d.bake.treeStyle).toBe('original');expect(d.bake.reflections).toBe('startup');expect(d.bake.probes).toBe(3);
 expect(await page.evaluate(()=>nightshift.review.readValeProbe(0).data.length)).toBeGreaterThan(0);
 expect((await readGPUFrame(page)).colors).toBeGreaterThan(100);
 expect(errors).toEqual([]);
});

// Read back the final post-process pass on native WebGPU. This also works
// on headless Vulkan drivers that cannot composite a GPU canvas into a screenshot.
async function readGPUFrame(page,screenshot){
 const result=await page.evaluate(async show=>{
  const T=await import('three'),n=nightshift,r=n.renderer;
  const {renderWidth:w,renderHeight:h}=n.graphics.info;
  const target=new T.RenderTarget(w,h,{depthBuffer:false});
  const render=r.render;
  r.render=function(scene,camera){
   if(this.getRenderTarget())return render.call(this,scene,camera);
   this.setRenderTarget(target);try{return render.call(this,scene,camera);}finally{this.setRenderTarget(null);}
  };
  try{n.review.render();}finally{r.render=render;}
  const data=await r.readRenderTargetPixelsAsync(target,0,0,w,h);target.dispose();
  const colors=new Set();let opaque=0;
  for(let i=0;i<data.length;i+=4){colors.add(data[i]*65536+data[i+1]*256+data[i+2]);if(data[i+3]>240)opaque++;}
  if(show){const canvas=document.createElement('canvas');canvas.id='gpuReadback';canvas.width=w;canvas.height=h;canvas.style.cssText='position:fixed;inset:0;z-index:10000';canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data),w,h),0,0);document.body.append(canvas);}
  const road=[];
  for(const z of [n.car.root.position.z+10,n.car.root.position.z+14,n.car.root.position.z+18]){
   const x=n.track.center(z)+1.4,y=n.district.groundHeight(x,z)+.02,p=new T.Vector3(x,y,z).project(n.camera);
   const px=Math.floor((p.x*.5+.5)*w),py=Math.floor((.5-p.y*.5)*h);
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(px+dx>=0&&px+dx<w&&py+dy>=0&&py+dy<h){const at=((py+dy)*w+px+dx)*4;road.push([data[at],data[at+1],data[at+2]]);}
  }
  return {colors:colors.size,opaque:opaque/(data.length/4),roadColors:new Set(road.map(c=>c.join(','))).size,roadWarm:road.filter(c=>c[0]>c[2]+3).length/Math.max(1,road.length)};
 },!!screenshot);
 if(screenshot){await page.locator('#gpuReadback').screenshot({path:screenshot});await page.locator('#gpuReadback').evaluate(o=>o.remove());}
 return result;
}

if(process.env.VALE_RUNTIME_AUDIT)test('Pinevale runtime audit',async({page})=>{
 const errors=await open(page,'lighting=standard&trees=ponderosa&grass=natural');
 const result=await page.evaluate(()=>{
  const n=nightshift,r=n.renderer,gl=r.getContext(),scene=n.car.root.parent,results=[];
  n.review.pause();n.race.setMode('race');n.review.advance(10);
  r.info.autoReset=false;
  let cull=0,shadowCPU=0,shadowTriangles=0,upload=0;
  const before=scene.onBeforeRender;
  scene.onBeforeRender=function(...a){const t=performance.now();try{return before.apply(this,a);}finally{cull+=performance.now()-t;}};
  const shadow=r.shadowMap.render;
  r.shadowMap.render=function(...a){const t=performance.now(),tris=r.info.render.triangles;try{return shadow.apply(this,a);}finally{shadowCPU+=performance.now()-t;shadowTriangles+=r.info.render.triangles-tris;}};
  const buffer=gl.bufferSubData;
  gl.bufferSubData=function(target,offset,data,start=0,length=data.length-start){upload+=length*data.BYTES_PER_ELEMENT;return buffer.apply(this,arguments);};
  function measure(label,draw,enabled){
   const frames=[];
   for(let i=0;i<14;i++){
    r.shadowMap.enabled=enabled;cull=shadowCPU=shadowTriangles=upload=0;r.info.reset();gl.finish();const t=performance.now();draw();const submit=performance.now()-t;gl.finish();
    if(i>2)frames.push({total:performance.now()-t,submit,cull,shadowCPU,shadowTriangles,upload,triangles:r.info.render.triangles,draws:r.info.render.calls,grass:n.district.sceneryStats.grassTriangles,trees:n.district.treeStats.triangles,rutUpload:n.district.streaming.rutUploadBytes??0,terrainUpload:n.district.streaming.terrainUploadBytes??0,grassUpload:n.district.sceneryStats.grassUploadBytes??0});
   }
   results.push({label,...Object.fromEntries(Object.keys(frames[0]).map(k=>[k,Math.round(frames.reduce((sum,f)=>sum+f[k],0)/frames.length*100)/100]))});
  }
  try{
   measure('stationary shadows',()=>n.review.render(),true);measure('stationary no shadows',()=>n.review.render(),false);
   n.race.start();n.review.raceAdvance(390,{gas:.8});n.review.setSpeed(55);
   measure('moving shadows',()=>n.review.raceAdvance(4,{gas:.7}),true);measure('moving no shadows',()=>n.review.raceAdvance(4,{gas:.7}),false);
  }finally{scene.onBeforeRender=before;r.shadowMap.render=shadow;gl.bufferSubData=buffer;r.shadowMap.enabled=true;r.info.autoReset=true;}
  return results;
 });console.log('VALE_RUNTIME_AUDIT',JSON.stringify(result));expect(errors).toEqual([]);
});


test('Ultra mode handles an absent offline bake and dynamic shadow resolution is independent',async({page})=>{
 const errors=await setup(page);
 await page.route('**/ultra/manifest.json*',route=>route.fulfill({status:404}));
 await page.goto('http://game.test/index.html?review=1&mode=free&physics=single&renderer=webgl&map=vale&lighting=ultra&trees=ponderosa&grass=natural');
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().lighting)).toBe('high');
 await expect(page.locator('#stageInfo')).toContainText('Ultra bake unavailable');
 await page.locator('#settings').click();await page.locator('#dynamicShadowResolution').selectOption('512');
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().shadowMap)).toBe(512);
 await page.locator('#dynamicShadowResolution').selectOption('off');
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().shadowEnabled)).toBe(false);
 expect(await page.evaluate(()=>nightshift.northwoodDiagnostics().bake.mode)).toBe('high');
 expect(errors).toEqual([]);
});

// Synthetic sectors validate the production Ultra loader and shader without
// running a multi-hour bake or modifying any of the authored stage assets.
for(const renderer of ['webgl','webgpu'])test('Ultra residency and shaders render with '+renderer,async({page})=>{
 const origin='http://localhost',errors=await setup(page,origin);
 const config={version:2,width:4096,height:2048,span:192,sectorLength:96,layers:82,ambientWidth:512,ambientHeight:256,coverWidth:512,coverHeight:256,range:150,softness:.12,resident:5,probeSize:256,treeStyle:'ponderosa'};
 const sector=Buffer.alloc(config.width*config.height+config.ambientWidth*config.ambientHeight*2,220),packed=gzipSync(sector);const cover=gzipSync(Buffer.alloc(config.coverWidth*config.coverHeight*config.layers*3,220));
 await page.route('**/ultra/**',route=>{
  const name=new URL(route.request().url()).pathname.split('/').at(-1);
  return route.fulfill(name==='manifest.json'?{json:config}:{body:name==='cover.bin'?cover:packed,contentType:'application/octet-stream'});
 });
 await page.goto(origin+'/index.html?review=1&mode=free&physics=single&renderer='+renderer+'&map=vale&lighting=ultra&trees=ponderosa&grass=natural&volumeQuality=ultra&volumeRendering='+(renderer==='webgpu'?'full':'hybrid'));
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 if(renderer==='webgpu')test.skip(await page.evaluate(()=>!nightshift.renderer.isWebGPURenderer),'Native WebGPU unavailable');
 const d=await page.evaluate(()=>{nightshift.review.pause();nightshift.review.advance(2);return nightshift.northwoodDiagnostics();});
 expect(d.lighting).toBe('ultra');expect(d.volume).toMatchObject({quality:'ultra',active:true,worker:true});expect(d.bake.sun).toEqual([4096,2048,82]);expect(d.bake.range).toBe(150);expect(d.bake.residentReady).toBeGreaterThanOrEqual(3);
 if(renderer==='webgpu'){const frame=await readGPUFrame(page);console.log('Ultra frame',frame,'errors',errors.slice(0,3));expect(frame.roadWarm).toBeGreaterThan(.5);}
 await page.evaluate(async()=>{nightshift.review.reset(500);await nightshift.track.bake.update(500);nightshift.review.advance(4);});
 expect(await page.evaluate(()=>nightshift.track.bake.stats.residentReady)).toBe(5);
 expect(await page.evaluate(()=>nightshift.track.bake.stats.streaming.maxUploadBytes)).toBeLessThan(1024*1024);
 expect(errors).toEqual([]);
});

if(hardwareAudit)for(const api of ['webgl','webgpu'])test('Hardware throughput '+api,async({page})=>{
 if(api==='webgl'){
  const adapter=await page.evaluate(()=>{const gl=document.createElement('canvas').getContext('webgl2');if(!gl)return null;const ext=gl.getExtension('WEBGL_debug_renderer_info');const name=gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);gl.getExtension('WEBGL_lose_context')?.loseContext();return name;});
  console.log('Hardware adapter',adapter);test.skip(!adapter||/SwiftShader|llvmpipe|software/i.test(adapter),'No hardware WebGL2 adapter');
 }
 const errors=await setup(page,'http://localhost');
 await page.goto('http://localhost/index.html?review=1&mode=race&physics=single&renderer='+api+'&map=vale&lighting='+(process.env.VALE_AUDIT_LIGHTING??'standard')+'&trees=ponderosa&grass=natural&volumeQuality='+(process.env.VALE_AUDIT_VOLUME??'high')+'&volumeRendering='+(process.env.VALE_AUDIT_VOLUME_MODE??'baked'));
 await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:180000});
 const result=await page.evaluate(async api=>{
  const n=nightshift,r=n.renderer; n.review.pause();
  if(api==='webgpu'&&!r.isWebGPURenderer)return {fallback:true};
  const gl=api==='webgl'?r.getContext():null,device=r.backend?.device;
  const extension=gl?.getExtension('WEBGL_debug_renderer_info');
  const adapter=device?{vendor:device.adapterInfo?.vendor,architecture:device.adapterInfo?.architecture,description:device.adapterInfo?.description,device:device.adapterInfo?.device}:gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
  const sync=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
  const counters={submits:0,writes:0,bytes:0,createdBuffers:0,destroyedBuffers:0,createdTextures:0,destroyedTextures:0};
  const writesByLabel={};
  const validation=[];device?.addEventListener('uncapturederror',e=>validation.push(e.error.message));
  if(device){
   const instrument=(object,name,callback)=>{const original=object[name];object[name]=function(...args){callback(...args);return original.apply(this,args);};};
   instrument(GPUQueue.prototype,'submit',()=>counters.submits++);
   instrument(GPUQueue.prototype,'writeBuffer',(buffer,offset,data,start=0,size)=>{counters.writes++;const bytes=(size??((data.length??data.byteLength)-start))*(data.BYTES_PER_ELEMENT??1);counters.bytes+=bytes;const key=(buffer.label||'unlabelled')+':'+buffer.size;const group=writesByLabel[key]??={bytes:0,calls:0};group.bytes+=bytes;group.calls++;});
   instrument(GPUDevice.prototype,'createBuffer',()=>counters.createdBuffers++);
   instrument(GPUBuffer.prototype,'destroy',()=>counters.destroyedBuffers++);
   instrument(GPUDevice.prototype,'createTexture',()=>counters.createdTextures++);
   instrument(GPUTexture.prototype,'destroy',()=>counters.destroyedTextures++);
  }
  const measure=async(label,draw)=>{
   for(let i=0;i<5;i++){draw();await sync();}
   for(const k of Object.keys(counters))counters[k]=0;for(const k of Object.keys(writesByLabel))delete writesByLabel[k];
   const times=[],intervals=[];let last,draws=0,tris=0;
   const old=r.info.autoReset;r.info.autoReset=false;
   for(let i=0;i<45;i++){const stamp=await new Promise(requestAnimationFrame);const start=performance.now();r.info.reset();draw();times.push(performance.now()-start);if(last!==undefined)intervals.push(stamp-last);last=stamp;draws+=r.info.render.drawCalls??r.info.render.calls;tris+=r.info.render.triangles;}
   await sync();r.info.autoReset=old;
   const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
   const paced={fps:1000/mean(intervals),cpu:mean(times),p95:intervals.sort((a,b)=>a-b)[Math.floor(intervals.length*.95)],draws:draws/45,triangles:tris/45,...counters,largestWrites:Object.entries(writesByLabel).sort((a,b)=>b[1].bytes-a[1].bytes).slice(0,12).map(([label,stats])=>[label,{...stats}])};
   const start=performance.now();for(let i=0;i<15;i++)draw();await sync();
   return {label,paced,throughputFPS:15000/(performance.now()-start),memory:{...r.info.memory}};
  };
  n.review.advance(10);
  const rows=[await measure('stationary',()=>n.review.render())];
  n.race.start();n.review.raceAdvance(390,{gas:.8});n.review.setSpeed(55);
  rows.push(await measure('moving',()=>n.review.raceAdvance(4,{gas:.7})));
  const shadowSetting=document.getElementById('dynamicShadowResolution');shadowSetting.value='off';shadowSetting.dispatchEvent(new Event('change'));rows.push(await measure('moving no shadows',()=>n.review.raceAdvance(4,{gas:.7})));
  const streaming=[];
  for(let pass=0;pass<2;pass++){
   for(const z of [150,350,650,950,1300]){n.review.reset(z);n.review.advance(10);await sync();}
   streaming.push({tiles:n.district.streaming.loaded,memory:{...r.info.memory}});
  }
  return {adapter,api:n.northwoodDiagnostics().renderer,graphics:n.graphics.info,rows,streaming,validation};
 },api);
 console.log('HARDWARE AUDIT',api,JSON.stringify(result));expect(result.fallback).not.toBe(true);expect(result.validation).toEqual([]);expect(errors).toEqual([]);
});
