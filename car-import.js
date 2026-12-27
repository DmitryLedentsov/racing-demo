import * as T from 'three';
import {findPbrMaps} from './car-pbr-maps.js';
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
const basename=path=>path.split(/[\\/]/).pop().toLowerCase();
export async function readCar(files){
 const fbx=files.find(f=>/\.fbx$/i.test(f.name));
 if(!fbx)throw Error('Choose an FBX model');
 const stem=fbx.name.slice(0,-4).toLowerCase();
 const images=files.filter(f=>/\.(png|jpe?g|webp)$/i.test(f.name));
 const named=new Map(images.map(f=>[basename(f.name),f]));
 const stemOf=path=>basename(path).replace(/\.[^.]+$/,'');
 const name=f=>stemOf(f.name);
 const byStem=new Map(),sources=new Map();
 for(const file of images){
  const key=name(file);
  byStem.set(key,byStem.has(key)?null:file);
 }
 const local=images.filter(f=>!f.url);
 const atlas=images.find(f=>name(f)===stem)||local.find(f=>!/emiss/i.test(f.name)&&local.filter(x=>!/emiss/i.test(x.name)).length===1);
 const glow=images.find(f=>[stem+'_emissive',stem+'_emiss'].includes(name(f)))||local.find(f=>/emiss/i.test(f.name));
 const blobs=new Set(),urls=new Map(),missing=new Set();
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
 manager.onError=path=>missing.add(path);
 manager.setURLModifier(path=>{
  if(path.startsWith('blob:')){blobs.add(path);return path;}
  if(path.startsWith('data:'))return path;
  const key=basename(path);
  // Civil.png ships as WebP, UCB_BOTTOM_DIF.jpg as PNG. Match a
  // unique stem, never substitute a colour atlas for missing data.
  const file=named.get(key)||byStem.get(stemOf(key))||
   (/emiss/i.test(key)?glow:/normal|nrm|bump|height|rough|metal|spec|alpha|env/i.test(key)?null:atlas);
  if(file)return resolve(file);
  missing.add(key);return blank;
 });
 try{
  const data=await fbx.arrayBuffer();
  // Hold the loading manager open even for FBX files with no texture requests.
  manager.itemStart('model');
  const obj=new FBXLoader(manager).parse(data,'');
  manager.itemEnd('model');
  obj.updateMatrixWorld(true);
  const texture=async file=>{
   if(!file)return null;
   const tex=await new T.TextureLoader().loadAsync(resolve(file));
   tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;
   return tex;
  };
  const [tex,emit]=await Promise.all([texture(atlas),texture(glow),ready]);
  const materials=new Set(),pending=new Map();
  obj.traverse(mesh=>{if(mesh.isMesh)for(const m of [mesh.material].flat())materials.add(m);});
  // Load each optional linear data image once. Separate sampler transforms
  // can share the image even when an FBX reuses it at different UV scales.
  async function dataMap(file,map){
   if(!file)return null;
   if(!pending.has(file)){
    pending.set(file,new T.TextureLoader().loadAsync(resolve(file)).catch(()=>{
     missing.add(file.name);return null;
    }));
   }
   const source=await pending.get(file);
   if(!source)return null;
   const result=source.clone();
   result.wrapS=map.wrapS;result.wrapT=map.wrapT;
   result.offset.copy(map.offset);result.repeat.copy(map.repeat);result.center.copy(map.center);
   result.channel=map.channel;result.rotation=map.rotation;result.flipY=map.flipY;
   result.name=file.name;result.colorSpace=T.NoColorSpace;result.anisotropy=4;
   result.needsUpdate=true;
   return result;
  }
  await Promise.all([...materials].map(async m=>{
   const map=diffuseMap(m,tex),file=sources.get(map?.image?.src);
   const family=file?findPbrMaps(file.name,images):{};
   const valid=t=>t?.image&&t.image.src!==blank&&t.image.src!==map?.image?.src?t:null;
   // Some exporters put a tangent-space normal image in the Phong bump slot.
   let bump=valid(m.bumpMap);
   const bumpName=sources.get(bump?.image?.src)?.name||'';
   if(/(?:normal|_nrm|_norm)\./i.test(bumpName)||
      (bump&&/^quattro\.fbx$/i.test(fbx.name)&&/^(carbon_fiber|bump_stitching)$/.test(m.name))){m.normalMap=bump;bump=null;}
   m.normalMap=valid(m.normalMap)||await dataMap(family.normalMap,map);
   m.bumpMap=m.normalMap?null:bump||await dataMap(family.bumpMap,map);
   m.roughnessMap=await dataMap(family.roughnessMap,map);
   m.metalnessMap=await dataMap(family.metalnessMap,map);
   m.alphaMap=valid(m.alphaMap);
   for(const t of [m.normalMap,m.bumpMap,m.alphaMap])if(t)t.colorSpace=T.NoColorSpace;
  }));
  return {fbx,obj,tex,emit,missing:missing.size};
 }finally{for(const url of blobs)URL.revokeObjectURL(url);}
}

export function diffuseMap(old,atlas){
 const map=old?.map;
 if(!map?.image||map.image.src===blank)return atlas;
 if(atlas&&map.image.src===atlas.image.src&&map.repeat.equals(atlas.repeat)&&
    map.offset.equals(atlas.offset)&&map.rotation===atlas.rotation&&map.channel===atlas.channel)return atlas;
 return map;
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
