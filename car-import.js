import * as T from 'three';
import {findPbrMaps} from './car-pbr-maps.js?v=cars2';
import {basename,makeTextureResolver,importedTextureRules} from './car-texture-rules.js?v=cars2';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';

export const wheelName=name=>/tire|tyre|(?:^|[_-])wheel/i.test(name)&&!/steer/i.test(name);

// The simulation drives along +Z. Choose the sign before baking any
// geometry so steering, damage, lights and wheel positions all agree.
export function modelYaw(obj,size){
 const axis=size.x>size.z?'x':'z',base=axis==='x'?Math.PI/2:0;
 const wheels=[[],[]],body=[[],[]],box=new T.Box3(),centre=new T.Vector3();
 obj.traverse(mesh=>{
  if(!mesh.isMesh)return;
  const name=mesh.name.toLowerCase(),wheel=wheelName(name);
  const front=wheel?/(?:^|[_-])(fl|fr|lf|rf|front)(?:[_-]|$)/.test(name):/head[_-]?lights?|bumper[_-]?front|front[_-]?bumper/.test(name);
  const rear=wheel?/(?:^|[_-])(rl|rr|lr|rear|back)(?:[_-]|$)/.test(name):/tail[_-]?lights?|bumper[_-]?rear|rear[_-]?bumper/.test(name);
  if(front===rear)return;
  box.setFromObject(mesh).getCenter(centre);
  (wheel?wheels:body)[front?0:1].push(centre[axis]);
 });
 const mean=values=>values.reduce((sum,v)=>sum+v,0)/values.length;
 for(const [front,rear] of [wheels,body]){
  if(!front.length||!rear.length)continue;
  const distance=mean(front)-mean(rear);
  if(Math.abs(distance)<size[axis]*.2)continue;
  return axis==='x'?(distance>0?-Math.PI/2:Math.PI/2):(distance>0?0:Math.PI);
 }
 return base;
}

const blank='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// A texture is usable only if the browser actually decoded it. The blank
// placeholder keeps the FBX loading manager alive, but is never rendered.
const usable=t=>!!t?.image&&(t.image.naturalWidth??t.image.width)>0&&t.image.src!==blank;
const sameSampler=(a,b)=>sameImage(a,b)&&a.repeat.equals(b.repeat)&&
 a.offset.equals(b.offset)&&a.center.equals(b.center)&&a.rotation===b.rotation&&
 a.wrapS===b.wrapS&&a.wrapT===b.wrapT&&a.channel===b.channel&&a.flipY===b.flipY;
const sameImage=(a,b)=>a?.image&&b?.image&&(a.image===b.image||a.image.src&&a.image.src===b.image.src);
function copySampler(to,from){
 if(!from){to.wrapS=to.wrapT=T.RepeatWrapping;return to;}
 to.wrapS=from.wrapS;to.wrapT=from.wrapT;to.offset.copy(from.offset);to.repeat.copy(from.repeat);
 to.center.copy(from.center);to.channel=from.channel;to.rotation=from.rotation;to.flipY=from.flipY;
 to.matrixAutoUpdate=from.matrixAutoUpdate;to.matrix.copy(from.matrix);return to;
}
// The supplied source textures stay untouched. A 4K RGBA texture alone takes
// ~85 MiB with mipmaps; keep imported 4K sets within the mobile GPU budget.
const imageCache=new WeakMap();
function limitImage(image){
 if(!image||Math.max(image.width,image.height)<=2048)return image;
 if(imageCache.has(image))return imageCache.get(image);
 const canvas=document.createElement('canvas'),scale=2048/Math.max(image.width,image.height);
 canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
 imageCache.set(image,canvas);return canvas;
}
export async function readCar(files){
 const fbx=files.find(f=>/\.fbx$/i.test(f.name));
 if(!fbx)throw Error('Choose an FBX model');
 const images=files.filter(f=>/\.(png|jpe?g|webp)$/i.test(f.name));
 const rules=importedTextureRules(fbx.name,images),find=makeTextureResolver(images,rules.aliases);
 const blobs=new Set(),urls=new Map(),sources=new Map(),missing=new Set(),pending=new Map();
 function resolve(file){
  if(file.url){sources.set(file.url,file);return file.url;}
  if(!urls.has(file)){
   const url=URL.createObjectURL(file);
   urls.set(file,url);sources.set(url,file);blobs.add(url);
  }
  return urls.get(file);
 }
 const manager=new T.LoadingManager();
 let loaded;
 const ready=new Promise(done=>{loaded=done;});
 manager.onLoad=loaded;
 manager.onError=path=>missing.add(basename(sources.get(path)?.name??path));
 manager.setURLModifier(path=>{
  if(path.startsWith('blob:')){blobs.add(path);return path;}
  if(path.startsWith('data:'))return path;
  const file=find(path);
  if(file)return resolve(file);
  missing.add(basename(path));return blank;
 });
 try{
  const data=await fbx.arrayBuffer();
  manager.itemStart('model');
  const obj=new FBXLoader(manager).parse(data,'');
  manager.itemEnd('model');
  await ready;
  obj.updateMatrixWorld(true);
  const materials=new Set();
  obj.traverse(mesh=>{if(mesh.isMesh)for(const m of [mesh.material].flat())materials.add(m);});
  const texture=async (file,sampler,colorSpace)=>{
   if(!file)return null;
   if(!pending.has(file))pending.set(file,new T.TextureLoader().loadAsync(resolve(file)).catch(()=>{
    missing.add(file.name);return null;
   }));
   const source=await pending.get(file);
   if(!source)return null;
   const result=copySampler(source.clone(),sampler);
   result.colorSpace=colorSpace;result.name=file.name;result.anisotropy=colorSpace===T.SRGBColorSpace?8:4;
   result.image=limitImage(source.image);result.needsUpdate=true;
   return result;
  };
  let tex=null,emit=null;
  for(const m of materials){
   const rule=rules.material(m.name),expected=rule.diffuse??(rule.family?rule.family+'_BaseColor.jpg':null),exact=expected?find(expected):null;
   // FBX-linked textures take precedence. Repair only absent links.
   let map=usable(m.map)?m.map:null;
   if(expected&&!exact&&(!map||rule.replaceEmbedded)){missing.add(expected);if(rule.replaceEmbedded)map=null;}
   const originalFile=sources.get(map?.image?.src),replaced=rule.replaceEmbedded&&!!exact,file=replaced?exact:originalFile??exact;
   if((!map||replaced)&&exact)map=await texture(exact,map,T.SRGBColorSpace);
   const pbr=file?findPbrMaps(file.name,images):{};
   const alphaWasDiffuse=usable(m.alphaMap)&&sameImage(m.alphaMap,map);
   const different=t=>usable(t)&&!sameImage(t,map)?t:null;
   let bump=rule.replaceEmbedded?null:different(m.bumpMap),normal=rule.replaceEmbedded?null:different(m.normalMap);
   const bumpName=sources.get(bump?.image?.src)?.name||'';
   // FBX Phong exporters put some tangent-space normals in the bump slot.
   if(bump&&(/(?:normal|_nrm|_norm|_nm)(?:[_.]|$)/i.test(bumpName)||
    /^quattro\.fbx$/i.test(fbx.name)&&/^(carbon_fiber|bump_stitching)$/.test(m.name)||
    /^FINAL_MODEL_R3\.fbx$/i.test(fbx.name)&&/^(mat01|mat03)$/.test(m.name))){
    normal=bump;bump=null;
   }
   m.normalMap=normal||await texture(pbr.normalMap,map,T.NoColorSpace);
   m.bumpMap=m.normalMap?null:bump||await texture(pbr.bumpMap,map,T.NoColorSpace);
   m.roughnessMap=await texture(pbr.roughnessMap,map,T.NoColorSpace);
   m.metalnessMap=await texture(pbr.metalnessMap,map,T.NoColorSpace);
   m.aoMap=(usable(m.aoMap)?m.aoMap:null)||await texture(pbr.aoMap,map,T.NoColorSpace);
   m.alphaMap=different(m.alphaMap)||await texture(pbr.alphaMap,map,T.NoColorSpace);
   const emissionFile=rule.emissive&&find(rule.emissive)||pbr.emissiveMap;
   m.emissiveMap=emissionFile?await texture(emissionFile,map,T.SRGBColorSpace):usable(m.emissiveMap)?m.emissiveMap:null;
   m.userData.assetGlass=rule.glass===true;
   m.userData.assetTint=rule.tint===true;
   // Alpha in diffuse PNG and a separate opacity texture are distinct.
   // Preserve the diffuse's alpha instead of reading its green channel as alpha.
   m.userData.alphaCutout=!!(rule.cutout||(!rule.glass&&(alphaWasDiffuse||m.alphaMap)));
   m.userData.repairedDiffuse=!!exact&&(!originalFile||replaced);
   if(emissionFile){m.emissive?.set(0xffffff);m.emissiveIntensity=.25;}
   m.map=map;
   if(map&&rules.atlas&&file&&basename(file.name)===basename(rules.atlas)){
    if(!tex)tex=map;
    if(sameSampler(tex,map))m.map=map=tex;
   }
   if(m.emissiveMap&&rules.atlas&&!emit)emit=m.emissiveMap;
   for(const [slot,space] of [['map',T.SRGBColorSpace],['normalMap',T.NoColorSpace],['bumpMap',T.NoColorSpace],['alphaMap',T.NoColorSpace],['aoMap',T.NoColorSpace],['emissiveMap',T.SRGBColorSpace]]){
    const t=m[slot];if(!t)continue;
    t.colorSpace=space;t.anisotropy=space===T.SRGBColorSpace?8:4;
    t.image=limitImage(t.image);t.needsUpdate=true;
   }
  }
  return {fbx,obj,tex,emit,missing:missing.size,missingFiles:[...missing].sort()};
 }finally{for(const url of blobs)URL.revokeObjectURL(url);}
}

export function diffuseMap(old){
 return usable(old?.map)?old.map:null;
}

// Geometry is already baked into chassis coordinates (+Z forward).
export function importedLampPositions(body){
 const result={head:[null,null],tail:[null,null]};
 const has=re=>body.children.some(m=>re.test(m.name));
 const front=has(/glass[LR]HL_glass_/i)?/glass[LR]HL_glass_/i:/head[_-]?lights?/i;
 const rear=has(/brakelights/i)?/brakelights/i:has(/_tail_light_lod0_/i)?/_tail_light_lod0_/i:/tail[_-]?lights?/i;
 for(const [type,pattern,sign] of [['head',front,1],['tail',rear,-1]]){
  const boxes=[new T.Box3(),new T.Box3()];
  body.traverse(mesh=>{
   if(!mesh.isMesh||!pattern.test(mesh.name))return;
   const pos=mesh.geometry.attributes.position;
   for(let i=0;i<pos.count;i++){
    const v=new T.Vector3().fromBufferAttribute(pos,i);
    boxes[v.x<0?0:1].expandByPoint(v);
   }
  });
  result[type]=boxes.map(box=>{
   if(box.isEmpty())return null;
   const p=box.getCenter(new T.Vector3());p.z=sign>0?box.max.z:box.min.z;return p;
  });
 }
 return result;
}

// Some FBXs (including Quattro) store two disjoint wheels per axle.
// Only split if no triangle crosses the chassis centre. Keep material groups,
// UV seams and per-corner normals by partitioning indices, not positions.
export function splitAxles(axles){
 const result=[];
 for(const mesh of axles){
  const g=mesh.geometry,p=g.attributes.position;
  const groups=g.groups.length?g.groups:[{start:0,count:g.index?.count??p.count,materialIndex:0}];
  const sides=[[],[]],ranges=[[],[]];
  for(const {start,count,materialIndex} of groups){
   const offsets=sides.map(a=>a.length);
   for(let i=start;i<start+count;i+=3){
    const tri=g.index?[g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2)]:[i,i+1,i+2];
    const side=p.getX(tri[0])<0?0:1;
    if(tri.some(j=>Math.abs(p.getX(j))<.01||(p.getX(j)<0?0:1)!==side))return axles;
    sides[side].push(...tri);
   }
   for(const [side,offset] of offsets.entries()){
    const n=sides[side].length-offset;
    if(n)ranges[side].push([offset,n,materialIndex]);
   }
  }
  if(sides.some(a=>!a.length))return axles;
  for(const [side,indices] of sides.entries()){
   const part=mesh.clone(),geometry=new T.BufferGeometry();
   for(const [name,attr] of Object.entries(g.attributes)){
    const k=attr.itemSize,data=new attr.array.constructor(indices.length*k);
    for(let i=0;i<indices.length;i++)for(let j=0;j<k;j++)data[i*k+j]=attr.array[indices[i]*k+j];
    geometry.setAttribute(name,new T.BufferAttribute(data,k,attr.normalized));
   }
   for(const range of ranges[side])geometry.addGroup(...range);
   geometry.computeBoundingBox();part.geometry=geometry;
   result.push(part);
  }
 }
 return result;
}
