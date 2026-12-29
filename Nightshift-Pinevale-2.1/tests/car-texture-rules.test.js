import test from 'node:test';
import assert from 'node:assert/strict';
import {makeTextureResolver,importedTextureRules} from '../car-texture-rules.js';
const files=(...names)=>names.map(name=>({name}));
test('exact filename wins over extension fallback and no colour atlas is guessed',()=>{
 const resolve=makeTextureResolver(files('GT.jpg','GT.jpeg','Civil.webp','normal.png'));
 assert.equal(resolve('C:\\maps\\GT.jpeg').name,'GT.jpeg');
 assert.equal(resolve('GT.png'),null);
 assert.equal(resolve('Civil.png').name,'Civil.webp');
 assert.equal(resolve('missing.jpg'),null);
 assert.equal(resolve('missing_normal.png'),null);
});
test('only known retro paths are aliased to the intended texture',()=>{
 const images=files('Car-red.webp','Car-emissive.png','internal_ground_ao_texture.jpeg'),rules=importedTextureRules('Car.fbx',images);
 const resolve=makeTextureResolver(images,rules.aliases);
 assert.equal(resolve('5Car 1_Car 1 mat_Diffuse.png').name,'Car-red.webp');
 assert.equal(resolve('Emissive.png').name,'Car-emissive.png');
 assert.equal(resolve('unknown.jpg'),null);
});
test('broken links use the material texture family, not a random sidecar',()=>{
 const niva=importedTextureRules('model.fbx',[]),subaru=importedTextureRules('Subaru Impreza Free.fbx',[]);
 assert.equal(niva.material('niva_glass').diffuse,'niva_glass_albedo.jpg');
 assert.equal(niva.material('niva_glass').glass,true);
 assert.equal(subaru.material('window frame').family,'Subaru_Impreza_window_frame');
 assert.equal(subaru.material('headlights').emissive,'headlights_emmision.jpeg');
 assert.deepEqual(subaru.material('interior'),{});
 const lada=importedTextureRules('Lada_2107-1.fbx',[]);
 assert.equal(lada.material('NG.001').diffuse,'NG_BaseColor.png');
 assert.equal(lada.material('NG.001').replaceEmbedded,true);
 assert.equal(importedTextureRules('Toyama.fbx',[]).material('Body_Paint').tint,true);
});
