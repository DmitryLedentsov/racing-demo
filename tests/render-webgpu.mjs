// Run on a WebGPU-capable browser at localhost or HTTPS. Readback is test-only.
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:360,height:240}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'||/THREE.TSL:|GPUValidationError/.test(m.text()))errors.push(m.text());});
 // Exercise shader compilation with AO off, then enable it without a reload.
 await page.addInitScript(()=>localStorage.setItem('nightshift-ao-settings','["gtao","off"]'));
 await page.goto(new URL('?review=1&renderer=webgpu&gpuDebug=1',process.env.RACING_URL||'http://127.0.0.1:8000/').href);
 await page.waitForFunction(()=>window.nightshift?.profile&&document.querySelector('#loading').hidden,null,{timeout:150000});
 await page.evaluate(()=>{
  const {graphics:g,renderer,review,race,car}=window.nightshift;
  if(!renderer.backend.isWebGPUBackend||!g.supportsVehicleAO)throw Error('Missing native WebGPU or AO');
  review.pause();race.setMode('race');review.cameraMode(0);review.raceAdvance(8);
  const panes=body=>body.children.filter(m=>m.userData.generatedGlass).length;
  if(panes(car.parts.body)!==6)throw Error('Missing player glass');
  if(race.entries.length!==6||race.entries.slice(1).some(e=>panes(e.view.parts.body)!==1))
   throw Error('Expected five stock rivals');
  for(const key of ['indexed','frontFirst'])document.querySelector('input[value="'+key+'"]').click();
  g.setResolution(1,'native');g.setStyle(0);renderer.info.autoReset=false;
 });
 const frames=[];
 for(const config of [
  ['off','player'],['off','all'],['off','all','ssao'],['off','off'],
  ['msaa4','player'],['msaa4','all','gtao',1],['fxaa','player','gtao',0,'msaa4'],
  ['taa4','all'],['history','all'],['fxaa','off'],['off','player'],['packed','player'],['ldr','player'],['restored','player']
 ]){
  const frame=await page.evaluate(async ([mode,scope,algorithm='gtao',look=0,world=mode])=>{
   const {graphics:g,renderer:r,review}=window.nightshift;
   if(mode==='packed'){
    const state=g.setBuffers({packed:true});
    if(state.packedActive!==state.packedSupported)throw Error('Packed HDR routing failed');
   }else if(mode==='ldr'){
    g.setHDR('off');
    if(g.bufferInfo.packedActive)throw Error('LDR uses packed HDR');
   }else if(mode==='restored'){
    g.setBuffers({packed:false});g.setHDR('auto');
   }else if(mode!=='history'){
    g.setAA(mode,world);g.setLook(look);g.setVehicleAO(algorithm,scope);
    g.setStyle(mode==='fxaa'?1:0);
   }
   let target=null,glow=null;
   const render=r.render;
   r.render=function(scene,...args){
    if(scene.overrideMaterial?.uniforms?.gtao)target=this.getRenderTarget();
    if(scene.material?.uniforms?.wideBlur)glow=this.getRenderTarget();
    return render.call(this,scene,...args);
   };
   r.webgpuDebug.frames=0;r.info.reset();
   try{review.render();}finally{r.render=render;}
   await r.backend.device.queue.onSubmittedWorkDone();
   const frame={mode,scope,algorithm,draws:r.info.render.drawCalls,history:g.info.history};
   if(mode==='off'&&scope==='player'){
    // A valid pipeline can still return black if HDR highlights are clipped.
    const blur=await r.readRenderTargetPixelsAsync(glow,0,0,glow.width,glow.height);
    if(!blur.some((value,i)=>i%4!==3&&value>0))throw Error('Empty bloom on the starting grid');
   }
   if(!!target!==(scope!=='off'))throw Error('Incorrect AO routing');
   if(target){
    const data=await r.readRenderTargetPixelsAsync(target,0,0,target.width,target.height);
    frame.pixels=data.filter(x=>x<255).length;
    frame.sum=data.reduce((a,b)=>a+b,0);
    if(!frame.pixels||frame.pixels===data.length||data.some(x=>x<88))throw Error('Invalid AO mask '+JSON.stringify(frame));
   }
   return frame;
  },config);
  frames.push(frame);
 }
 assert.ok(frames.every(f=>f.draws>0));
 assert.ok(frames[1].pixels>frames[0].pixels);
 assert.notEqual(frames[1].sum,frames[2].sum);
 assert.equal(frames[8].history.cars,2);
 assert.equal(frames[8].history.world,2);
 for(const i of [10,11,12,13])assert.equal(frames[0].sum,frames[i].sum);
 const free=await page.evaluate(async ()=>{
  const {graphics:g,renderer,review,race,car,renderProbe}=window.nightshift;
  race.setMode('free');review.reset(4);review.advance(40);
  g.setStyle(1);g.setAA('off');g.setVehicleAO('gtao','player');
  renderProbe.start('baseline');
  review.render();
  await renderer.backend.device.queue.onSubmittedWorkDone();
  const report=renderProbe.stop();
  return {glows:car.root.parent.getObjectByName('Rival glows').visible,
   inline:g.bufferInfo.inlineActive,ao:!!report.passes['AO receivers']};
 });
 assert.deepEqual(free,{glows:false,inline:true,ao:true});
 assert.deepEqual(errors,[]);
 console.table(frames);
}finally{await browser.close();}
