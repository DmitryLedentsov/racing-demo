// Reproduce the geometry-only portion of car.js import, in a worker. No
// textures, renderer or legacy simulation. Run `node tests/mt-geometry-fixture.mjs`
// to inspect the supplied FBX axle layout (does not overwrite test fixtures).
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {wheelName,modelYaw,splitAxles} from '../car-import.js';
import {impalaFbx} from '../assets/impala-fbx-v1.js';
import {retroCarFiles} from '../assets/retro-car-bundle-v3.js';
import {profileFor,vehicleSpecs} from '../vehicle-specs.js';
const V=()=>new T.Vector3();
function geometryFor(obj,filename,files=[]){
 obj.updateMatrixWorld(true);
 const aabb=new T.Box3().setFromObject(obj,true),size=aabb.getSize(V()),center=aabb.getCenter(V());
 const profile=profileFor(filename,files),spec=vehicleSpecs[profile],length=spec?.length??4.2,scale=length/Math.max(size.x,size.z),width=spec?.width??Math.min(size.x,size.z)*scale;
 const turn=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),modelYaw(obj,size));
 let wheels=[];obj.traverse(o=>{if(o.isMesh&&wheelName(o.name)){
  const g=o.geometry.clone().applyMatrix4(o.matrixWorld).translate(-center.x,-aabb.min.y,-center.z).scale(scale,scale,scale).applyQuaternion(turn).translate(0,-.69,0);
  g.computeBoundingBox();wheels.push(new T.Mesh(g));
 }});
 if(wheels.length===2)wheels=splitAxles(wheels);
 if(wheels.length!==4)return {unsupported:true,wheelMeshes:wheels.length};
 if(spec){const sx=width/(Math.min(size.x,size.z)*scale),centers=wheels.map(m=>m.geometry.boundingBox.getCenter(V())),middle=centers.reduce((sum,c)=>sum+c.z,0)/4;
  wheels.forEach(({geometry:g},i)=>{const c=centers[i],k=2*spec.radius/g.boundingBox.getSize(V()).y;g.translate(-c.x,-c.y,-c.z).scale(sx,k,k).translate(c.x*sx,spec.radius-.69,middle+Math.sign(c.z-middle)*spec.wheelbase*.5);g.computeBoundingBox();});
 }
 const radius=wheels.reduce((sum,m)=>sum+m.geometry.boundingBox.getSize(V()).y*.5,0)/4;
 const sorted=wheels.map(m=>m.geometry.boundingBox.getCenter(V())).sort((a,b)=>b.z-a.z),ordered=[...sorted.slice(0,2).sort((a,b)=>a.x-b.x),...sorted.slice(2).sort((a,b)=>a.x-b.x)];
 return {profile,width,length,radius,rest:.48,wheels:ordered.map(c=>({x:c.x,y:.08,z:c.z}))};
}
if(isMainThread){const w=new Worker(new URL(import.meta.url));w.on('message',rows=>console.log(JSON.stringify(rows,null,2)));w.on('error',e=>{console.error(e);process.exitCode=1;});}
else{
 globalThis.window={innerWidth:100,innerHeight:100};
 // FBXLoader needs TextureLoader for materials; a dummy texture is enough
 // for geometry. Never read or render the maps in this fixture.
 T.TextureLoader.prototype.load=function(){return new T.Texture();};
 const disk=path=>new File([readFileSync(new URL('../assets/cars/'+path,import.meta.url))],path.split('/').at(-1));
 const all=JSON.parse(readFileSync(new URL('../assets/cars/catalog.json',import.meta.url)));
 const retro=retroCarFiles(),models=[{id:'impala',filename:'1979 Chevrolet Impala.fbx',file:impalaFbx()},
  {id:'retro',filename:'Car.fbx',file:retro.find(f=>/\.fbx$/i.test(f.name)),files:retro},
  ...all.filter(p=>/\.fbx$/i.test(p)).map(path=>({id:path,filename:path,file:disk(path)}))];
 const rows={};for(const {id,filename,file,files} of models)rows[id]=geometryFor(new FBXLoader().parse(await file.arrayBuffer(),''),filename,files);
 parentPort.postMessage(rows);
}
