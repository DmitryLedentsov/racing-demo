// Geometry audit. Run from the game root with the dependencies from npm ci.
// Use the in-game benchmark for frame time, including postprocessing and cars.
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import * as T from 'three';
import R from 'rapier';
import {makeTrack,buildDistrict} from '../road.js';
import {forestQuality} from '../forest-quality.js';
import {loadValeLight} from '../vale-light.js';

const read=file=>readFileSync(new URL('../assets/'+file,import.meta.url));
const unpack=file=>gunzipSync(read('vale/'+file));
const data={survey:unpack('survey.bin').buffer,index:JSON.parse(read('vale/stage.json')),scenery:unpack('scenery.bin').buffer};
const track=makeTrack('vale',data),scene=new T.Scene();
const manifest=JSON.parse(read('forest/models.json')),bytes=read('forest/models.bin').buffer;
const textures=Object.fromEntries(readdirSync(new URL('../assets/forest/',import.meta.url)).filter(s=>s.endsWith('.webp')).map(s=>[s.slice(0,-5),new T.Texture()]));
await R.init();
const world=new R.World({x:0,y:-9.81,z:0}),old=globalThis.fetch;
try{
 globalThis.fetch=async url=>new Response(readFileSync(url));
 track.bake=await loadValeLight(track,'standard');
 const d=buildDistrict(scene,world,track,textures,false,{manifest,bytes,textures,mobile:false});
 d.setForestQuality(forestQuality('medium'));
 const camera=new T.PerspectiveCamera(63,1.6,.1,850);
 let frames=0,total=0;
 const sums={};
 for(const start of [32,1870,3480,6080]){
  d.stream(start,track.center(start));world.step();
  for(let j=0;j<90;j++){
   const z=start+j*.22,y=track.height(track.center(z),z);
   camera.position.set(track.center(z-6),y+2,z-6);
   camera.lookAt(track.center(z+10),y+1,z+10);camera.updateMatrixWorld();
   d.updateLights(camera.position,false);d.beginRenderFrame();d.updateForestFrame(camera.position,.016,camera);
   scene.onBeforeRender({},scene,camera);
   if(j<18)continue;
   frames++;
   scene.traverseVisible(o=>{
    if(!o.isMesh||!camera.layers.test(o.layers))return;
    const g=o.geometry,tri=Math.min(g.index?.count??g.attributes.position.count,g.drawRange.count)/3;
    const key=o.userData.treeBatch?'trees':g.attributes.surfaceBlend?'terrain':o.isInstancedMesh?'otherInstances':'other';
    const v=tri*(o.count??1);total+=v;sums[key]=(sums[key]??0)+v;
   });
  }
 }
 console.log({frames,meanTriangles:Math.round(total/frames),byGroup:Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,Math.round(v/frames)]))});
}finally{world.free();globalThis.fetch=old;}
