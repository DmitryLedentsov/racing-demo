import {readVale,valeSurvey} from './vale-stage.js?v=vale2';
import {volumeLayout,SUN_X,SUN_Z} from './vale-volume-field.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
async function modelData(style,quality){
 const forest=new URL('./assets/forest/',import.meta.url),root=style==='ponderosa'?new URL('./assets/vale/pines/',import.meta.url):forest;
 async function get(base,name){const response=await fetch(new URL(name,base));if(!response.ok)throw Error('Missing volume caster '+name);return response;}
 async function archive(base){return Promise.all([(await get(base,'models.json')).json(),(await get(base,'models.bin')).arrayBuffer()]);}
 const [manifest,buffer]=await archive(root),[rocksManifest,rocksBuffer]=root===forest?[manifest,buffer]:await archive(forest);
 const alphaCache=new Map();
 function alphaFor(material){
  if(!material.endsWith('_foliage')&&!material.endsWith('_billboard'))return null;
  if(!alphaCache.has(material))alphaCache.set(material,(async()=>{
   const image=await createImageBitmap(await (await get(root,material+'.webp')).blob());
   const size=material.endsWith('_billboard')?128:256,canvas=new OffscreenCanvas(size,size),ctx=canvas.getContext('2d');
   ctx.drawImage(image,0,0,size,size);image.close();return {size,data:ctx.getImageData(0,0,size,size).data};
  })());
  return alphaCache.get(material);
 }
 const part=async(p,source)=>({vertices:new Float32Array(source,p.vOffset,p.vertices*8),indices:new Uint32Array(source,p.iOffset,p.indices),alpha:await alphaFor(p.material)});
 const first=quality==='low'?3:quality==='high'?2:1;
 const trees=await Promise.all(manifest.trees.map(tree=>Promise.all(tree.levels.map((level,i)=>i<first?null:Promise.all(level.map(p=>part(p,buffer)))))));
 const rocks=await Promise.all((rocksManifest.rocksMobile??rocksManifest.rocks).map(level=>Promise.all(level.map(p=>part(p,rocksBuffer)))));
 return {trees,rocks};
}
async function bake(quality,style){
 const l=volumeLayout(quality),{pitch,minX,minZ,nx,nz,cols,band,width,height}=l;
 const [survey,index,scenery,models]=await Promise.all([readVale('survey.bin'),readVale('stage.json'),readVale('scenery.bin'),modelData(style,quality)]);
 const track=valeSurvey({survey,index,scenery}),depth=new Float32Array(nx*nz);depth.fill(-128);
 const project=(x,y,z,u=0,v=0)=>[(x-SUN_X*y-minX)/pitch-.5,(z-SUN_Z*y-minZ)/pitch-.5,y,u,v];
 function raster(a,b,c,alpha){
  const dx=b[0]-a[0],dz=b[1]-a[1],ex=c[0]-a[0],ez=c[1]-a[1],det=dx*ez-dz*ex;
  if(Math.abs(det)<1e-7)return;
  const x0=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))),x1=Math.min(nx-1,Math.floor(Math.max(a[0],b[0],c[0])));
  const z0=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))),z1=Math.min(nz-1,Math.floor(Math.max(a[1],b[1],c[1])));
  for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
   const u=((i-a[0])*ez-(j-a[1])*ex)/det,v=(dx*(j-a[1])-dz*(i-a[0]))/det,w=1-u-v;
   if(u<0||v<0||w<0)continue;
   const h=a[2]*w+b[2]*u+c[2]*v,k=j*nx+i;
   if(h<=depth[k])continue;
   if(alpha){const size=alpha.size,tx=clamp(Math.floor((a[3]*w+b[3]*u+c[3]*v)*size),0,size-1),ty=clamp(Math.floor((1-a[4]*w-b[4]*u-c[4]*v)*size),0,size-1);if(alpha.data[(ty*size+tx)*4+3]<110)continue;}
   depth[k]=h;
  }
 }
 // Rasterize the stored terrain triangles in the sun's orthographic space.
 const terrainRow=z=>Array.from({length:385},(_,i)=>{const x=-216+i*1.125;return project(x,track.height(x,z),z);});
 let previous=terrainRow(-216);
 for(let j=1;j<=7296;j++){
  const row=terrainRow(-216+j*1.125);
  for(let i=0;i<384;i++){raster(previous[i],row[i],previous[i+1]);raster(previous[i+1],row[i],row[i+1]);}
  previous=row;
 }
 function draw(parts,x,y,z,m00,m02,sy,m20,m22){
  for(const {vertices,indices,alpha} of parts){
   const points=[];
   for(let k=0;k<vertices.length;k+=8){
    const vx=vertices[k],vy=vertices[k+1],vz=vertices[k+2];
    points.push(project(m00*vx+m20*vz+x,sy*vy+y,m02*vx+m22*vz+z,vertices[k+6],vertices[k+7]));
   }
   for(let k=0;k<indices.length;k+=3)raster(points[indices[k]],points[indices[k+1]],points[indices[k+2]],alpha);
  }
 }
 // Author-level mesh triangles and alpha cutouts near the racing corridor.
 // Distant casters use the authored silhouettes to limit the one-time bake.
 for(const spec of Object.values(index.tiles)){
  let offset=spec[0]+65*65*7+1;
  for(let type=0;type<index.trees;type++){
   const list=new Float32Array(scenery,offset,spec[type+1]);offset+=list.byteLength;
   for(let i=0;i<list.length;i+=16){
    const x=list[i+12],y=list[i+13],z=list[i+14],distance=track.roadInfo(x,z).distance;
    const level=quality==='low'?3:quality==='high'?(distance<35?2:3):distance<15?1:distance<70?2:3;
    draw(models.trees[type][level],x,y,z,list[i],list[i+2],list[i+5],list[i+8],list[i+10]);
   }
  }
  for(let type=index.trees;type<spec.length-4;type++)offset+=spec[type+1]*4;
  const rocks=new Float32Array(scenery,offset,spec.at(-3)*7);
  for(let i=0;i<rocks.length;i+=7){
   const x=rocks[i],y=rocks[i+1],z=rocks[i+2];if(track.roadInfo(x,z).distance>45)continue;
   const sx=rocks[i+3],sy=rocks[i+4],sz=rocks[i+5],c=Math.cos(rocks[i+6]),s=Math.sin(rocks[i+6]);
   draw(models.rocks[(i/7)%models.rocks.length],x,y,z,c*sx,-s*sx,sy,s*sz,c*sz);
  }
 }
 const bytes=new Uint8Array(width*height*4),encode=y=>Math.round(clamp((y+128)/256,0,1)*65535);
 for(let slab=0;slab<Math.ceil(nz/band);slab++)for(let j=-1;j<=band;j++){
  const zIndex=clamp(slab*band+j,0,nz-1),z=minZ+(zIndex+.5)*pitch;
  let k=((Math.floor(slab/cols)*(band+2)+j+1)*width+slab%cols*nx)*4;
  for(let i=0;i<nx;i++,k+=4){const ground=encode(track.height(minX+(i+.5)*pitch,z)),blocker=encode(depth[zIndex*nx+i]);bytes[k]=ground>>8;bytes[k+1]=ground&255;bytes[k+2]=blocker>>8;bytes[k+3]=blocker&255;}
 }
 return bytes.buffer;
}
// The cache is optional (private browsing and storage quotas must not prevent startup).
function cacheDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open('pinevale-volume',1);request.onupgradeneeded=()=>request.result.createObjectStore('fields');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
async function cached(key,producer,size){
 let db;
 try{db=await cacheDB();const data=await new Promise((resolve,reject)=>{const r=db.transaction('fields').objectStore('fields').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});if(data?.byteLength===size)return {buffer:data,cached:true};}catch{}
 const buffer=await producer();
 if(db)try{await new Promise((resolve,reject)=>{const t=db.transaction('fields','readwrite');t.objectStore('fields').put(buffer,key);t.oncomplete=resolve;t.onabort=t.onerror=reject;});}catch{}
 return {buffer,cached:false};
}
self.onmessage=async({data:{quality,style}})=>{
 try{const l=volumeLayout(quality),start=performance.now(),result=await cached('light-depth-geometry1-repair4-v2:'+style+':'+quality,()=>bake(quality,style),l.width*l.height*4);self.postMessage({...result,ms:performance.now()-start},[result.buffer]);}
 catch(error){self.postMessage({error:String(error?.message??error)});}
};
