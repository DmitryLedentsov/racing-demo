// Match only maps belonging to the same diffuse family. Different extensions
// are OK; different families are not. Specular != roughness, alpha != normal.
import {stem} from './car-texture-rules.js';
const variants={
 normalMap:['_nrm','_normal','normal','_norm','_n'],
 roughnessMap:['_rough','_roughness'],
 metalnessMap:['_met','_metal','_metalness','_metallic'],
 bumpMap:['_height','_bump'],
 aoMap:['_ao','_ambientocclusion','_ambient_occlusion'],
 alphaMap:['_opacity','_alpha'],
 emissiveMap:['_emissive','_emission','_emiss','_emmision']
};
export function findPbrMaps(diffuse,files){
 const base=stem(diffuse).replace(/(?:[_-](?:d|dif|diff|diffuse|albedo|basecolor|base_color|color))$/,'');
 return Object.fromEntries(Object.entries(variants).map(([key,suffixes])=>[key,files.find(f=>suffixes.some(s=>stem(f.name)===base+s))||null]));
}
