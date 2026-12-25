import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {aaOptions,SceneAA} from '../scene-aa.js';
import {jitterPattern} from '../temporal-aa.js';

function fakeGL(){
 return {
  RENDERBUFFER:1,SAMPLES:2,RGBA16F:3,RGBA8:4,DEPTH_COMPONENT24:5,
  getInternalformatParameter(_target,format){
   return new Int32Array(({3:[4,2],4:[8,4,2],5:[8,4]})[format]);
  }
 };
}
test('MSAA levels require the exact sample count for both color and depth',()=>{
 const supported=hdr=>aaOptions(fakeGL(),hdr).filter(o=>!o.disabled&&o.id.startsWith('msaa')).map(o=>o.id);
 assert.deepEqual(supported(true),['msaa4']);
 assert.deepEqual(supported(false),['msaa4','msaa8']);
});
test('every TAA sequence is centred and uses distinct subpixel locations',()=>{
 for(const n of [2,4,8,16]){
  const pattern=jitterPattern(n);
  assert.equal(new Set(pattern.map(v=>v.toArray().join(','))).size,n);
  assert.ok(pattern.every(v=>Math.max(Math.abs(v.x),Math.abs(v.y))<.51));
  assert.ok(pattern.reduce((sum,p)=>sum.add(p),new T.Vector2()).length()<1e-10);
 }
});
test('mixed AA keeps light sources shared and covers custom and rival car meshes',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera();
 const aa=new SceneAA({domElement:new EventTarget(),getContext:fakeGL},scene,camera,true,{enabled:false});
 const car=new T.Group(),rival=new T.Group(),wheel=new T.Mesh(),glass=new T.Mesh(),sun=new T.DirectionalLight();
 glass.material.transparent=true;car.add(wheel);rival.add(glass);
 const road=new T.Mesh(),dust=new T.Points();
 scene.add(car,rival,sun,road,dust);aa.classify([car,rival]);
 assert.equal(wheel.layers.mask,2);assert.equal(glass.layers.mask,2);
 assert.equal(road.layers.mask,1);assert.equal(sun.layers.mask,3);assert.equal(dust.layers.mask,4);
 assert.ok(aa.fast);
 aa.setModes('msaa4','msaa4');assert.ok(!aa.split&&!aa.fast);
 aa.setModes('taa8','msaa4');assert.ok(aa.split);
 assert.throws(()=>aa.setModes('msaa2','off'),RangeError);
 assert.equal(aa.cars,'taa8');assert.equal(aa.world,'msaa4');
 aa.setModes('off','off');assert.ok(aa.fast);
 aa.dispose();
});
