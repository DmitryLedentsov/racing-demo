// Match only maps belonging to the same diffuse texture family. Never use
// a specular map as roughness or an alpha mask as a normal map.
const stem=name=>name.toLowerCase().replace(/\.[^.]+$/,'');
export function findPbrMaps(diffuse,files){
 const base=stem(diffuse).replace(/(?:[_-](?:dif|diff|diffuse|albedo|basecolor|base_color|color))$/,'');
 const names={normalMap:['_nrm','_normal','normal','_norm'],roughnessMap:['_rough','_roughness'],metalnessMap:['_met','_metal','_metalness','_metallic'],bumpMap:['_height','_bump']};
 return Object.fromEntries(Object.entries(names).map(([key,suffixes])=>[key,files.find(f=>suffixes.some(s=>stem(f.name)===base+s))||null]));
}
