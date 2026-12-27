import test from 'node:test';
import assert from 'node:assert/strict';
import {findPbrMaps} from '../car-pbr-maps.js';
const files=(...names)=>names.map(name=>({name}));
test('matches Delta maps by diffuse family, ignoring case and extension',()=>{
 const maps=findPbrMaps('UCB_BOTTOM_DIF.png',files('UCB_BOTTOM_met.png','UCB_BOTTOM_nrm.png','UCB_BOTTOM_rough.png','RB1c_Tire_1k_Rough.jpg'));
 assert.equal(maps.normalMap.name,'UCB_BOTTOM_nrm.png');assert.equal(maps.roughnessMap.name,'UCB_BOTTOM_rough.png');assert.equal(maps.metalnessMap.name,'UCB_BOTTOM_met.png');assert.equal(maps.bumpMap,null);
});
test('matches Quattro carbon normal without treating alpha or specular as PBR',()=>{
 const maps=findPbrMaps('carbonFiber.png',files('carbonFiberNormal.png','carbonFiber_a.png','carbonFiber_Spec.png'));
 assert.equal(maps.normalMap.name,'carbonFiberNormal.png');assert.equal(maps.roughnessMap,null);assert.equal(maps.metalnessMap,null);
});
test('matches tire height and does not borrow maps from other materials',()=>{
 const maps=findPbrMaps('RB1c_Tire_1k_Dif.jpg',files('RB1c_Tire_1k_Height.jpg','UCB_BOTTOM_nrm.png'));
 assert.equal(maps.bumpMap.name,'RB1c_Tire_1k_Height.jpg');assert.equal(maps.normalMap,null);
});
