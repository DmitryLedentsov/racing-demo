// Audit actual Three renderer dispatch with a GL proxy; not a GPU benchmark.
import * as T from 'three';
import fs from 'node:fs';
import {buildDistrict,makeTrack} from '../road.js';
import {createVehicleLighting} from '../vehicle-lighting.js';
import {forestQuality} from '../forest-quality.js';
import {createGraphics} from '../graphics.js';
import {R} from '../physics-dependencies.js';
import assert from 'node:assert/strict';
globalThis.window={addEventListener(){}};
globalThis.innerWidth=1704;globalThis.innerHeight=919;

const programs=[],enums=new Map();let serial=10000;
const canvas={width:1704,height:919,style:{},addEventListener(){},removeEventListener(){},setAttribute(){},getContext(){return gl;}};
const methods={
 canvas,drawingBufferWidth:1704,drawingBufferHeight:919,
 getContextAttributes:()=>({alpha:false,antialias:false,depth:true,stencil:false}),
 getSupportedExtensions:()=>['EXT_color_buffer_float'],getExtension:n=>n==='EXT_color_buffer_float'?{}:null,
 getShaderPrecisionFormat:()=>({precision:23,rangeMin:127,rangeMax:127}),
 getParameter(p){const n=[...enums].find(([,v])=>v===p)?.[0];if(n==='VERSION')return 'WebGL 2.0';if(n==='SHADING_LANGUAGE_VERSION')return 'WebGL GLSL ES 3.00';if(n==='MAX_TEXTURE_SIZE'||n==='MAX_CUBE_MAP_TEXTURE_SIZE')return 4096;if(n==='SAMPLES')return 4;if(n==='SCISSOR_BOX'||n==='VIEWPORT')return [0,0,1704,919];if(n==='ALIASED_LINE_WIDTH_RANGE'||n==='ALIASED_POINT_SIZE_RANGE')return [1,64];if(n==='COMPRESSED_TEXTURE_FORMATS')return [];return 16;},
 getInternalformatParameter:()=>[4],
 createShader:type=>({type}),shaderSource:(shader,source)=>shader.source=source,
 createProgram:()=>({shaders:[]}),attachShader:(p,s)=>p.shaders.push(s),
 linkProgram:p=>{programs.push(p);},
 getProgramParameter:(p,n)=>n===gl.LINK_STATUS?true:0,getShaderParameter:()=>true,getShaderInfoLog:()=>'',getProgramInfoLog:()=>'',getError:()=>0,
 getUniformLocation:()=>({}),getAttribLocation:()=>0,checkFramebufferStatus:()=>gl.FRAMEBUFFER_COMPLETE,
};
const gl=new Proxy(methods,{get(o,k){if(k in o)return o[k];if(typeof k!=='string')return undefined;if(/^[A-Z_0-9]+$/.test(k)){if(!enums.has(k))enums.set(k,serial++);return enums.get(k);}if(k.startsWith('create'))return ()=>({});return ()=>{};}});
const renderer=new T.WebGLRenderer({canvas,context:gl,antialias:false});
renderer.setSize(1704,919,false);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;

await R.init();
const world=new R.World({x:0,y:-9.81,z:0}), scene=new T.Scene(),camera=new T.PerspectiveCamera(63,1704/919,.1,850);
const tex={};for(const f of fs.readdirSync('assets/forest').filter(x=>x.endsWith('.webp'))){const t=new T.DataTexture(new Uint8Array([128,128,128,255]),1,1);t.needsUpdate=true;tex[f.slice(0,-5)]=t;}
const manifest=JSON.parse(fs.readFileSync('assets/forest/models.json')),bin=fs.readFileSync('assets/forest/models.bin'),bytes=bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength);
const track=makeTrack('forest');track.weather.cover=0;
const district=buildDistrict(scene,world,track,tex,false,{manifest,bytes,textures:tex,mobile:false});
const quality=forestQuality('high'),environment=district.setForestQuality(quality,'clear');
const root=new T.Group();scene.add(root);const car=new T.Mesh(new T.BoxGeometry(1.8,1.3,4.5),new T.MeshStandardMaterial());car.castShadow=true;car.receiveShadow=true;root.add(car);car.layers.set(1);
const lighting=createVehicleLighting(renderer,scene,district.keyLight,environment);
lighting.setMode('shadows');lighting.setVehicles([root]);lighting.setWorldShadow('high');
const gfx=createGraphics(renderer,scene,camera,()=>{});gfx.setStyle(0);gfx.setAA('msaa4');gfx.setForestQuality(quality);
gfx.resize();district.setTrees({mode:'adaptive',distance:110,lod:80});district.setGrassDistance(25);
let stats,active=false;
const draw=renderer.renderBufferDirect.bind(renderer);
renderer.renderBufferDirect=(cam,sc,g,material,o,group)=>{
 if(active){
  const available=g.index?.count??g.attributes.position.count,start=Math.max(g.drawRange.start,group?.start??0),end=Math.min(available,g.drawRange.start+g.drawRange.count,group?group.start+group.count:available);
  const count=Math.max(0,end-start)/3*(o.isInstancedMesh?o.count:1);
  const pass=cam===district.keyLight.shadow.camera?'shadow':cam===camera?'beauty':'other';
  const type=o.userData.forestShadowProxy?'treeProxy':o.userData.forestRockShadow?'rockProxy':o.userData.treeBatch?'tree':o===car?'car':o.material?.name?.includes('terrain')?'terrain':o.isInstancedMesh?'scenery':'misc';
  const key=pass+'/'+type;
  stats[key]??={tri:0,draws:0};stats[key].tri+=count;stats[key].draws++;
 }
 return draw(cam,sc,g,material,o,group);
};
const results=[];
for(const z of [4,80,164,220]){
 const x=track.center(z),y=district.groundHeight(x,z);
 district.stream(z,x);root.position.set(x,y+.9,z);camera.position.set(x,y+3.4,z-6.5);camera.lookAt(x,y+1,z+16);camera.updateMatrixWorld();scene.updateMatrixWorld();
 district.beginRenderFrame();district.updateForestFrame(root.position,.016,camera);lighting.update();scene.updateMatrixWorld();stats={};active=true;gfx.render(.016);active=false;
 const s={z,stats,trees:district.treeStats,worldAO:gfx.info.worldAO,aa:gfx.info.aa,shadowMap:district.keyLight.shadow.mapSize.x};results.push(s);console.log(JSON.stringify(s));
}
world.free();
if(process.env.AUDIT_FILE)fs.writeFileSync(process.env.AUDIT_FILE,JSON.stringify(results,null,2));
