// Run against the normal game server. Synchronous readback is test-only.
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:360,height:240}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(new URL('?review=1&graphics=enhanced',process.env.RACING_URL||'http://127.0.0.1:8000/').href);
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
  lighting.setMode('shadows');capture('shadows');
  lighting.setMode('original');g.setHDR('off');g.setResolution(.5);capture('ldr');
  if(msaa&&g.aaOptions.some(o=>o.id===msaa&&!o.disabled)){g.setAA(msaa);capture('ldr-msaa');}
  return frames;
 });
 console.table(frames);
 for(const frame of frames)assert.equal(frame.direct,['shared','restored','ldr-msaa'].includes(frame.label),frame.label);
 const byName=Object.fromEntries(frames.map(f=>[f.label,f]));
 assert.equal(byName.bloom.draws-byName.base.draws,5);
 assert.equal(byName.ldr.w,byName.base.w/2);
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
