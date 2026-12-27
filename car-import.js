import * as T from 'three';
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
  const front=wheel?/(?:^|[_-])(fl|fr|lf|rf|front)(?:[_-]|$)/.test(name):/headlights?|bumper[_-]?front|front[_-]?bumper/.test(name);
  const rear=wheel?/(?:^|[_-])(rl|rr|lr|rear|back)(?:[_-]|$)/.test(name):/taillights?|bumper[_-]?rear|rear[_-]?bumper/.test(name);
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
 const name=f=>basename(f.name).replace(/\.[^.]+$/,'');
 const local=images.filter(f=>!f.url);
 const atlas=images.find(f=>name(f)===stem)||local.find(f=>!/emiss/i.test(f.name)&&local.filter(x=>!/emiss/i.test(x.name)).length===1);
 const glow=images.find(f=>[stem+'_emissive',stem+'_emiss'].includes(name(f)))||local.find(f=>/emiss/i.test(f.name));
 const blobs=new Set(),urls=new Map(),missing=new Set();
 function resolve(file){
  if(file.url)return file.url;
  if(!urls.has(file)){
   const url=URL.createObjectURL(file);
   urls.set(file,url);blobs.add(url);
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
  const file=named.get(key)||(/emiss/i.test(key)?glow:atlas);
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
  return {fbx,obj,tex,emit,missing:missing.size};
 }finally{for(const url of blobs)URL.revokeObjectURL(url);}
}

export function diffuseMap(old,atlas){
 const map=old?.map;
 if(!map?.image||map.image.src===blank)return atlas;
 return atlas&&map.image.src===atlas.image.src?atlas:map;
}

// Geometry is already baked into chassis coordinates (+Z forward).
export function importedLampPositions(body){
 const result={head:[null,null],tail:[null,null]};
 let hasBrakeMesh=false;body.traverse(m=>{if(m.isMesh&&/brakelights/i.test(m.name))hasBrakeMesh=true;});
 for(const [type,pattern,sign] of [['head',/headlights?/i,1],['tail',hasBrakeMesh?/brakelights/i:/taillights?/i,-1]]){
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
