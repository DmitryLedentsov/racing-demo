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

test('restores Toyama short suffix, Niva opacity and AO, Subaru emissive families',()=>{
 const toyama=findPbrMaps('Toyama_D.png',files('Toyama_MET.png','Toyama_N.png','Toyama_Shadow.png'));
 assert.equal(toyama.normalMap.name,'Toyama_N.png');assert.equal(toyama.metalnessMap.name,'Toyama_MET.png');
 const niva=findPbrMaps('niva_glass_albedo.jpg',files('niva_glass_opacity.jpg','niva_glass_AO.jpg','niva_interior_AO.jpg'));
 assert.equal(niva.alphaMap.name,'niva_glass_opacity.jpg');assert.equal(niva.aoMap.name,'niva_glass_AO.jpg');
 assert.equal(findPbrMaps('Subaru_Impreza_livery_BaseColor.jpg',files('Subaru_Impreza_livery_Emissive.jpg')).emissiveMap.name,'Subaru_Impreza_livery_Emissive.jpg');
});
