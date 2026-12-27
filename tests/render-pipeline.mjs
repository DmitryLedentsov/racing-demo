// Run against the normal game server. Synchronous readback is test-only.
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:360,height:240}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(new URL('?review=1',process.env.RACING_URL||'http://127.0.0.1:8000/').href);
 await page.waitForFunction(()=>window.nightshift?.profile&&document.querySelector('#loading').hidden,null,{timeout:90000});
 const frames=await page.evaluate(()=>{
  const {graphics:g,review,renderer,lighting,physicsMode}=window.nightshift;
  if(physicsMode()!=='single')throw Error('Review must stay deterministic');
  review.pause();review.reset(4);review.advance(40);
  const gl=renderer.getContext(),frames=[];
  renderer.info.autoReset=false;
  function capture(label){
   renderer.info.reset();
   review.render();
   const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(w*h*4);
   gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
   let min=255,max=0;
   for(let i=0;i<data.length;i+=4){min=Math.min(min,data[i]);max=Math.max(max,data[i]);}
   if(gl.getError()!==gl.NO_ERROR||max-min<15)throw Error('Invalid frame: '+label);
   frames.push({label,direct:g.info.directMSAA,draws:renderer.info.render.calls,w,h});
  }
  const msaa=g.aaOptions.find(o=>o.id==='msaa4'&&!o.disabled)?.id;
  if(msaa){
   g.setAA(msaa);capture('shared');
   g.setLook(1);capture('optics');
   g.setLook(0);capture('restored');
   g.setAA('fxaa',msaa);capture('split');
  }
  g.setAA('taa4','taa4');capture('temporal');capture('history');
  g.setAA('fxaa');g.setStyle(1);capture('retro');
  g.setStyle(0);capture('clean');
  g.setAA('off');g.setBloom('off');capture('base');
  g.setBloom('on');capture('bloom');
  g.setStyle(1);capture('inline');
  g.setStyle(0);
  lighting.setMode('shadows');capture('shadows');
  lighting.setMode('original');g.setHDR('off');g.setResolution(.5);capture('ldr');
  if(msaa&&g.aaOptions.some(o=>o.id===msaa&&!o.disabled)){g.setAA(msaa);capture('ldr-msaa');}
  const {car,race}=window.nightshift;
  g.setHDR('auto');g.setResolution(1,'native');g.setAA('off');lighting.setMode('shadows');
  for(const key of ['indexed','frontFirst']){
   const toggle=document.querySelector('#renderOptions [value='+key+']');
   if(!toggle.checked)toggle.click();
  }
  g.setVehicleAO('gtao','player');capture('native-free');
  race.setMode('race');review.cameraMode(0);review.raceAdvance(8);capture('native-grid');
  g.setVehicleAO('ssao','all');capture('native-all');
  g.setVehicleAO('gtao','all');g.setAA('fxaa');
  review.cameraMode(3);review.raceAdvance(8);
  const panes=body=>body.children.filter(m=>m.userData.generatedGlass);
  if(panes(car.parts.body).length!==6)throw Error('Player glass changed');
  const rivals=race.entries.slice(1).map(e=>e.view);
  if(rivals.length!==5||rivals.some(v=>!v.root.visible||panes(v.parts.body).length!==1))
   throw Error('Expected five optimized stock rivals');
  const glows=car.root.parent.getObjectByName('Rival glows');
  if(!glows.visible||glows.geometry.drawRange.count!==5*4*6)throw Error('Missing lamps');
  capture('grid');
  g.setAA('taa4','taa4');capture('grid-temporal');
  race.setMode('free');capture('free');
  if(glows.visible)throw Error('Stale rival glows');
  return frames;
 });
 console.table(frames);
 for(const frame of frames)assert.equal(frame.direct,['shared','optics','restored','ldr-msaa'].includes(frame.label),frame.label);
 const byName=Object.fromEntries(frames.map(f=>[f.label,f]));
 assert.equal(byName.bloom.draws-byName.base.draws,5);
 assert.equal(byName.inline.draws,byName.bloom.draws);
 if(byName.shared){
  assert.equal(byName.optics.draws,byName.shared.draws+1);
  assert.equal(byName.restored.draws,byName.shared.draws);
 }
 assert.equal(byName.ldr.w,byName.base.w/2);
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
