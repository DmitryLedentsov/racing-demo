import test from 'node:test';
import assert from 'node:assert/strict';
import {makeTrack,tileData} from '../rural-data.js';
function finish(it){let r;do{r=it.next();}while(!r.done);return r.value;}
test('physics-only tiles preserve exact terrain and collider descriptors',()=>{
 const track=makeTrack();
 for(const [x,z] of [[0,0],[-1,-1],[1,2],[-2,5],[0,12]]){
  const visual=finish(tileData(track,x,z,4,11));
  const physics=finish(tileData(track,x,z,4,11,{physicsOnly:true}));
  assert.deepEqual(physics.grid,visual.grid);
  assert.deepEqual(physics.props,visual.props);
  assert.deepEqual(Object.keys(physics),['grid','props']);
 }
});
