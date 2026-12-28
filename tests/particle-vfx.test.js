import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TIRE_ATLAS_SIDE,TIRE_TILE,tireSprite,tireSpriteScale,tireSpriteOpacity,lensSprite,lensTileOrigin,LENS_TILE} from '../particle-vfx-layout.js';
import {createWeatherEffects} from '../weather-effects.js';
test('four surface classes choose only their own padded atlas cells',()=>{
 for(const [kind,row] of [['dust',0],['smoke',0],['mud',1],['snow',2],['water',3]]){
  assert.deepEqual([0,.25,.5,.75,.99999].map(r=>tireSprite(kind,true,false,()=>r)),[0,1,2,3,3].map(i=>row*4+i));
 }
 assert.equal(TIRE_TILE*4,TIRE_ATLAS_SIDE);
 assert.ok(tireSpriteScale(12)>tireSpriteScale(14),'mist expands more than individual spray');
 assert.ok(tireSpriteOpacity(12)<tireSpriteOpacity(14),'mist is less opaque than spray');
 assert.equal(tireSprite(null,false,false,()=>.5),2);
});
test('baked texture files have required dimensions and RGBA channels',()=>{
 for(const [name,w,h] of [['tire-atlas.png',2048,2048],['lens-overlay.png',512,256],['lens-normal.png',512,256]]){
  const b=readFileSync(new URL('../assets/vfx/'+name,import.meta.url));
  assert.equal(b.subarray(1,4).toString(),'PNG');assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),h);assert.equal(b[25],6);
 }
 assert.equal(lensSprite(()=>.999),7);assert.deepEqual(lensTileOrigin(7),[3*LENS_TILE,LENS_TILE]);
});
test('weather respects lens toggle, ground cover, capped maps and reset',()=>{
 const list=[],events=[];
 const fakeCanvas=()=>{const draws=[],ctx={draws,clearRect(){draws.length=0;},drawImage(...args){draws.push(args);},beginPath(){},moveTo(){},lineTo(){},stroke(){}};const c={width:300,height:150,style:{},setAttribute(){},getContext:()=>ctx,ctx};list.push(c);return c;};
 const oldDocument=globalThis.document,oldImage=globalThis.Image;
 globalThis.document={createElement:fakeCanvas};
 globalThis.Image=class {complete=true;naturalWidth=512;};
 try{
  const stage={clientWidth:1920,clientHeight:1080,append(){}},weather={};
  const fx=createWeatherEffects(stage,weather,(canvas,on)=>events.push({canvas,on}));
  fx.set('rain',1,false,true,true,true);fx.update(.016,60);
  assert.equal(weather.cover,1);assert.equal(list[0].width,960);assert.equal(list[0].height,540);assert.equal(list[1].width,960);assert.equal(list[1].height,540);
  assert.equal(list[0].ctx.draws.length,0);assert.equal(list[1].ctx.draws.length,48);assert.equal(list[0].style.display,'none');assert.equal(events.at(-1).on,true);
  const uploads=events.length;fx.update(.016,60);assert.equal(events.length,uploads);
  fx.update(.020,60);assert.equal(events.length,uploads+1);
  fx.set('rain',1,true,true,true,true,4);fx.update(.016,60);assert.equal(fx.count,192);assert.equal(list[1].ctx.draws.length,192);
  fx.set('rain',1,true,true,true,true,0);fx.update(.016,60);assert.equal(fx.count,0);assert.equal(events.at(-1).on,false);
  fx.set('snow',.5,false,true,true,false);fx.update(.016,60);
  assert.equal(weather.cover,-.5);assert.equal(list[0].ctx.draws.length,9);assert.equal(list[1].ctx.draws.length,0);assert.equal(events.at(-1).on,false);
  fx.set('off',1,false,true,true,true);fx.update(.1,60);assert.equal(weather.cover,0);assert.equal(list[0].style.display,'none');assert.equal(events.at(-1).on,false);
 }finally{globalThis.document=oldDocument;globalThis.Image=oldImage;}
});
