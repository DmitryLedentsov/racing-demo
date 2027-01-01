import {loadGroundLayers} from './forest-ground-layers.js?v=gpu2';
import {loadValeRoadLayers} from './vale-road-material.js';
import {parseForestETC2,textureMemoryEstimate} from './forest-textures.js';
import * as T from 'three';
import {MeshBasicNodeMaterial,MeshLambertNodeMaterial,MeshStandardNodeMaterial} from 'three/webgpu';
import {vegetationState,decorateVegetation} from './forest-vegetation.js?v=gpu2';
const root=new URL('./assets/forest/',import.meta.url);
const colorMaps=['gravel','mud','ground','verge','rocks','pine_bark','fir_bark','pine_foliage','fir_foliage','fern'];
const pineRoot=new URL('./assets/vale/pines/',import.meta.url);
function pineURL(name){const url=new URL(name,pineRoot);url.searchParams.set('v',name.startsWith('models.')?'geometry1':'repair4');return url;}
const dataMaps=['gravel_nr','mud_nr','ground_nr','verge_nr','rocks_normal','pine_bark_normal','fir_bark_normal','terrain_height'];
async function get(name,format){const url=new URL(name,root);if(name.startsWith('models.'))url.searchParams.set('v','geometry1');const r=await fetch(url);if(!r.ok)throw Error('Forest asset unavailable: '+name);return r[format]();}
export async function loadForestAssets(mobile=false,renderer=null,compression='auto',materialResolution='auto',treeStyle='original',crossBillboards={}){
 const [manifest,bytes]=await Promise.all([get('models.json','json'),get('models.bin','arrayBuffer')]);
 const pines=treeStyle==='ponderosa'?await Promise.all(['models.json','models.bin'].map(async(name)=>{const r=await fetch(pineURL(name));if(!r.ok)throw Error('Missing pine asset '+name);return name.endsWith('.json')?r.json():r.arrayBuffer();})):null;
 const treeManifest=pines?pines[0]:manifest,treeBytes=pines?pines[1]:bytes;
 const billboards=treeManifest.trees.map(t=>t.name+'_billboard');
 const textures={},textureLoads=[];
 // Desktop compression is explicit. The archive contains only mobile-sized
 // ETC2 gravel/mud, so retain their original full-size desktop textures.
 const etcNames=new Set(['ground','verge','rocks','pine_bark','fir_bark',...(mobile?['gravel','mud']:[])]);
 const canETC=compression!=='off'&&(mobile||compression==='etc2')&&renderer&&(renderer.isWebGPURenderer?renderer.hasFeature('texture-compression-etc2'):renderer.extensions.has('WEBGL_compressed_texture_etc'));
 const loader=new T.TextureLoader();
 const names=[...colorMaps,...dataMaps].filter(name=>!pines||!name.startsWith('pine_')&&!name.startsWith('fir_'));
 if(pines)names.push('ponderosa_bark','ponderosa_bark_normal','ponderosa_foliage');
 await Promise.all([...names,...billboards].map(async name=>{
  const start=performance.now();
  const pine=pines&&(name.startsWith('ponderosa_')||billboards.includes(name));
  const photograph=crossBillboards.rocks&&name.startsWith('rocks')||crossBillboards.trees&&name.includes('_bark');
  const filename=!photograph&&!pine&&mobile&&(['gravel','mud'].includes(name)||dataMaps.includes(name))?name+'_mobile':name;
  let tex=null;
  if(canETC&&etcNames.has(name)&&!photograph)try{tex=parseForestETC2(await get(filename+'.etc2.ktx','arrayBuffer'));}catch(e){console.warn('Forest ETC2 fallback:',filename,e.message);}
  tex??=await loader.loadAsync((pine?pineURL(filename+'.webp'):new URL(filename+'.webp',root)).href);
  tex.name='forest/'+name;tex.colorSpace=(dataMaps.includes(name)||name.endsWith('_normal'))?T.NoColorSpace:T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=['gravel','mud','ground','verge','terrain_height','gravel_nr','mud_nr','ground_nr','verge_nr'].includes(name)||name.includes('_bark')?T.RepeatWrapping:T.ClampToEdgeWrapping;
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.anisotropy=mobile?4:8;
  textures[name]=tex;
  textureLoads.push({name,ms:performance.now()-start});
 }));
 const groundStart=performance.now();
 const [groundLayers,roadLayers]=await Promise.all([loadGroundLayers(root,mobile||materialResolution==='1k',mobile&&materialResolution==='auto'),loadValeRoadLayers(mobile||materialResolution==='1k')]);
 Object.assign(textures,groundLayers,roadLayers);
 textureLoads.push({name:'ground layers',ms:performance.now()-groundStart});
 textureLoads.sort((a,b)=>b.ms-a.ms);
 return {manifest,bytes,treeManifest,treeBytes,textures,mobile,textureLoads,compression:{mode:canETC?'ETC2 / WebP':'WebP',count:Object.values(textures).filter(t=>t.isCompressedTexture).length,estimatedBytes:Object.values(textures).reduce((n,t)=>n+textureMemoryEstimate(t),0)}};
}
export function buildForestModels(asset,nodeMaterials,fullRocks=false){
 const {manifest,bytes,treeManifest=manifest,treeBytes=bytes,textures:tex}=asset,materials=new Map(),unlitMaterials=new Map(),state=vegetationState();
 const Basic=nodeMaterials?MeshBasicNodeMaterial:T.MeshBasicMaterial;
 const Lambert=nodeMaterials?MeshLambertNodeMaterial:T.MeshLambertMaterial,Standard=nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial;
 function material(key){
  if(materials.has(key))return materials.get(key);
  const isBillboard=key.endsWith('_billboard'),cutout=isBillboard||key.endsWith('_foliage')||key==='fern';
  // Ponderosa's branch shells have open boundaries at all geometry LODs.
  // Retain their reverse faces along with the alpha-tested leaf cards.
  const options={map:tex[key==='rock'?'rocks':key],color:0xffffff,side:cutout||key==='ponderosa_bark'?T.DoubleSide:T.FrontSide,alphaTest:cutout?(isBillboard?.34:key==='ponderosa_foliage'?.38:.43):0};
  let m;
  if(isBillboard){
   // The author's billboard atlas is an already shaded diffuse impostor.
   // Keep its brightness independent of billboard face orientation.
   m=key.startsWith('Ponderosa_')?new Lambert({...options,color:0xc2ceb5}):new Basic({...options,color:0x9dab9e});
  }else if(key.endsWith('_bark')||key==='rock'){
   const normal=tex[key==='rock'?'rocks_normal':key+'_normal'];
   m=new Standard({...options,normalMap:normal,normalScale:new T.Vector2(.75,.75),roughness:.96,metalness:0,envMapIntensity:.22});
  }else m=new Lambert({...options,color:key==='ponderosa_foliage'?0xf0f1e4:0xffffff});
  if(key!=='rock')decorateVegetation(m,state,nodeMaterials,{leaf:cutout&&!isBillboard,grass:key==='fern',fern:key==='fern',billboard:isBillboard,tree:key!=='fern'});
  else if(!nodeMaterials)m.userData.depthPrepass='solid';
  m.name='Forest: '+key;materials.set(key,m);
  const basic=new Basic({...options,color:0xb8c9bc});unlitMaterials.set(key,basic);
  return m;
 }
 function part(p,source=bytes){
  const g=new T.BufferGeometry(),interleaved=new T.InterleavedBuffer(new Float32Array(source,p.vOffset,p.vertices*8),8);
  g.setAttribute('position',new T.InterleavedBufferAttribute(interleaved,3,0));
  g.setAttribute('normal',new T.InterleavedBufferAttribute(interleaved,3,3));
  g.setAttribute('uv',new T.InterleavedBufferAttribute(interleaved,2,6));
  const indices=new Uint32Array(source,p.iOffset,p.indices);
  g.setIndex(new T.BufferAttribute(p.vertices<65536?Uint16Array.from(indices):indices,1));
  // The real beauty batch overrides this attribute per instance. Shadow
  // depth materials ignore it; standalone mesh previews remain fully visible.
  if(p.material==='fern'){g.setAttribute('forestRoadDistance',new T.BufferAttribute(new Float32Array(p.vertices),1));g.setAttribute('forestGrassRank',new T.BufferAttribute(new Float32Array(p.vertices).fill(-1),1));}
  if(p.material.endsWith('_bark')||p.material.endsWith('_foliage')||p.material.endsWith('_billboard'))
   g.setAttribute('forestLodMix',new T.BufferAttribute(new Float32Array(p.vertices*2),2));
  g.computeBoundingSphere();g.computeBoundingBox();
  return {g,m:material(p.material),unlit:unlitMaterials.get(p.material),crown:p.material.endsWith('_foliage')||p.material.endsWith('_billboard'),sourceTriangles:(p.sourceIndices??p.indices)/3};
 }
 const rocks=(asset.mobile&&!fullRocks&&manifest.rocksMobile?manifest.rocksMobile:manifest.rocks).map(l=>l.map(p=>part(p)));
 const rockProxies=asset.mobile?rocks:(manifest.rocksMobile??manifest.rocks).map(l=>l.map(p=>part(p)));
 return {state,trees:treeManifest.trees.map(t=>t.levels.map(l=>l.map(p=>part(p,treeBytes)))),rocks,rockProxies,ferns:manifest.fern.map(l=>l.map(p=>part(p))),materials:[...materials.values()]};
}
