import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGraphics} from '../graphics.js';
import {forestQuality} from '../forest-quality.js';

// Exercise the real resize and render paths. Only the WebGL driver is stubbed.
for(const mode of ['standard','high','ultra','dynamic']){
 test('Pinevale '+mode+' initializes, draws and resizes',t=>{
  for(const name of ['innerWidth','innerHeight']){
   const old=Object.getOwnPropertyDescriptor(globalThis,name);
   t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name];});
  }
  globalThis.innerWidth=1280;globalThis.innerHeight=720;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),baked=mode!=='dynamic';
  scene.userData.forestMap=true;
  if(baked)scene.userData.valeBake={mode};
  let target=null,canvas,frames=0;
  const renderer={
   extensions:{has:()=>true},domElement:{style:{},addEventListener(){}},
   getContext:()=>({getInternalformatParameter:()=>[4]}),
   getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,getClearAlpha:()=>1,
   getRenderTarget:()=>target,setRenderTarget:v=>{target=v;},
   setSize:(w,h)=>{canvas=[w,h];},
   render(object){if(object===scene){frames++;assert.deepEqual([target.width,target.height],canvas);}}
  };
  const g=createGraphics(renderer,scene,camera);
  g.setForestQuality({...forestQuality('high'),ao:baked?'off':'high',ssr:baked?'off':'on'});
  g.setVehicleAO('ssao','off');
  g.resize();
  assert.deepEqual(canvas,[1280,720]);
  g.setVehicles([]);g.setAA('fxaa');g.setStyle(0);g.setBloom('on');
  g.render(1/60);
  assert.deepEqual(g.info.worldAODimensions,baked?[0,0]:[640,360]);
  globalThis.innerWidth=1600;globalThis.innerHeight=900;
  g.resize();
  assert.deepEqual(canvas,[1600,900]);
  assert.deepEqual(g.info.worldAODimensions,baked?[0,0]:[800,450]);
  g.setResolution(.8,'fixed');
  assert.deepEqual(canvas,[1280,720]);
  g.render(1/60);
  assert.equal(g.info.worldAOActive,!baked);
  assert.equal(frames,2);
  assert.equal(target,null);
 });
}
