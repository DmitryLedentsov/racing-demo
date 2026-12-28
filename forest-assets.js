import * as T from 'three';
import {MeshLambertNodeMaterial,MeshStandardNodeMaterial} from 'three/webgpu';
const root=new URL('./assets/forest/',import.meta.url);
const colorMaps=['gravel','mud','ground','verge','rocks','pine_bark','fir_bark','pine_foliage','fir_foliage','fern'];
const dataMaps=['gravel_nr','mud_nr','ground_nr','verge_nr','rocks_normal','pine_bark_normal','fir_bark_normal'];
async function get(name,format){const r=await fetch(new URL(name,root));if(!r.ok)throw Error('Forest asset unavailable: '+name);return r[format]();}
export async function loadForestAssets(mobile=false){
 const [manifest,bytes]=await Promise.all([get('models.json','json'),get('models.bin','arrayBuffer')]);
 const billboards=manifest.trees.map(t=>t.name+'_billboard');
 const textures={};
 const loader=new T.TextureLoader();
 await Promise.all([...colorMaps,...dataMaps,...billboards].map(async name=>{
  const filename=mobile&&(['gravel','mud'].includes(name)||dataMaps.includes(name))?name+'_mobile':name;
  const tex=await loader.loadAsync(new URL(filename+'.webp',root).href);
  tex.name='forest/'+name;tex.colorSpace=dataMaps.includes(name)?T.NoColorSpace:T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=['gravel','mud','ground','verge','gravel_nr','mud_nr','ground_nr','verge_nr'].includes(name)||name.includes('_bark')?T.RepeatWrapping:T.ClampToEdgeWrapping;
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.anisotropy=mobile?4:8;
  textures[name]=tex;
 }));
 return {manifest,bytes,textures,mobile};
}
export function buildForestModels(asset,nodeMaterials){
 const {manifest,bytes,textures:tex}=asset,materials=new Map(),unlitMaterials=new Map();
 const Lambert=nodeMaterials?MeshLambertNodeMaterial:T.MeshLambertMaterial,Standard=nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial;
 function material(key){
  if(materials.has(key))return materials.get(key);
  const isBillboard=key.endsWith('_billboard'),cutout=isBillboard||key.endsWith('_foliage')||key==='fern';
  const options={map:tex[key==='rock'?'rocks':key],color:0xffffff,side:cutout?T.DoubleSide:T.FrontSide,alphaTest:cutout?(isBillboard?.37:.43):0};
  let m;
  if(isBillboard){
   // The author's billboard atlas is an already shaded diffuse impostor.
   // Keep its brightness independent of billboard face orientation.
   m=new T.MeshBasicMaterial({...options,color:0xb9c9bf});
  }else if(key.endsWith('_bark')||key==='rock'){
   const normal=tex[key==='rock'?'rocks_normal':key+'_normal'];
   m=new Standard({...options,normalMap:normal,normalScale:new T.Vector2(.75,.75),roughness:.88,metalness:0});
  }else m=new Lambert({...options,emissive:0xffffff,emissiveMap:options.map,emissiveIntensity:.045});
  m.name='Forest: '+key;materials.set(key,m);
  const basic=new T.MeshBasicMaterial({...options,color:0xb8c9bc});unlitMaterials.set(key,basic);
  return m;
 }
 function part(p){
  const g=new T.BufferGeometry(),interleaved=new T.InterleavedBuffer(new Float32Array(bytes,p.vOffset,p.vertices*8),8);
  g.setAttribute('position',new T.InterleavedBufferAttribute(interleaved,3,0));
  g.setAttribute('normal',new T.InterleavedBufferAttribute(interleaved,3,3));
  g.setAttribute('uv',new T.InterleavedBufferAttribute(interleaved,2,6));
  const indices=new Uint32Array(bytes,p.iOffset,p.indices);
  g.setIndex(new T.BufferAttribute(p.vertices<65536?Uint16Array.from(indices):indices,1));
  g.computeBoundingSphere();g.computeBoundingBox();
  return {g,m:material(p.material),unlit:unlitMaterials.get(p.material),crown:p.material.endsWith('_foliage')||p.material.endsWith('_billboard')};
 }
 return {trees:manifest.trees.map(t=>t.levels.map(l=>l.map(part))),rocks:(asset.mobile&&manifest.rocksMobile?manifest.rocksMobile:manifest.rocks).map(l=>l.map(part)),ferns:manifest.fern.map(l=>l.map(part)),materials:[...materials.values()]};
}
