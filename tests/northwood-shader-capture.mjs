// Capture Three r188's final GLSL (after onBeforeCompile, includes and defines).
// The GL proxy is not a GPU: pair with northwood-egl.py for actual ES3 compilation/link.
import * as T from 'three';
import fs from 'node:fs';
import {createForestTerrain} from '../forest-material.js';
import {buildForestModels} from '../forest-assets.js';
import {createForestEnvironment,setForestHeightFog} from '../forest-environment.js';
import {createGraphics} from '../graphics.js';
import {forestQuality} from '../forest-quality.js';
import {createForestAO} from '../forest-ao.js';
import assert from 'node:assert/strict';
globalThis.window={addEventListener(){}};
globalThis.innerWidth=320;globalThis.innerHeight=180;
const dir=process.argv[2]||'shader-capture';fs.mkdirSync(dir,{recursive:true});
const programs=[],enums=new Map();let serial=10000;
const canvas={width:320,height:180,style:{},addEventListener(){},removeEventListener(){},setAttribute(){},getContext(){return gl;}};
const methods={
 canvas,drawingBufferWidth:320,drawingBufferHeight:180,
 getContextAttributes:()=>({alpha:false,antialias:false,depth:true,stencil:false}),
 getSupportedExtensions:()=>['EXT_color_buffer_float'],getExtension:n=>n==='EXT_color_buffer_float'?{}:null,
 getShaderPrecisionFormat:()=>({precision:23,rangeMin:127,rangeMax:127}),
 getParameter(p){const n=[...enums].find(([,v])=>v===p)?.[0];if(n==='VERSION')return 'WebGL 2.0';if(n==='SHADING_LANGUAGE_VERSION')return 'WebGL GLSL ES 3.00';if(n==='SAMPLES')return 4;if(n==='SCISSOR_BOX'||n==='VIEWPORT')return [0,0,320,180];if(n==='ALIASED_LINE_WIDTH_RANGE'||n==='ALIASED_POINT_SIZE_RANGE')return [1,64];if(n==='COMPRESSED_TEXTURE_FORMATS')return [];return 16;},
 getInternalformatParameter:()=>[4],
 createShader:type=>({type}),shaderSource:(shader,source)=>shader.source=source,
 createProgram:()=>({shaders:[]}),attachShader:(p,s)=>p.shaders.push(s),
 linkProgram:p=>{programs.push(p);},
 getProgramParameter:(p,n)=>n===gl.LINK_STATUS?true:0,getShaderParameter:()=>true,getShaderInfoLog:()=>'',getProgramInfoLog:()=>'',getError:()=>0,
 getUniformLocation:()=>({}),getAttribLocation:()=>0,checkFramebufferStatus:()=>gl.FRAMEBUFFER_COMPLETE,
};
const gl=new Proxy(methods,{get(o,k){if(k in o)return o[k];if(typeof k!=='string')return undefined;if(/^[A-Z_0-9]+$/.test(k)){if(!enums.has(k))enums.set(k,serial++);return enums.get(k);}if(k.startsWith('create'))return ()=>({});return ()=>{};}});
const renderer=new T.WebGLRenderer({canvas,context:gl,antialias:false});
renderer.setSize(320,180,false);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,320/180,.1,850);
camera.position.set(0,5,12);camera.lookAt(0,1,0);camera.updateMatrixWorld();
const sun=new T.DirectionalLight(0xffe6bc,2.4);sun.position.set(-72,47,49);sun.castShadow=true;sun.shadow.mapSize.set(512,512);scene.add(sun,sun.target,new T.HemisphereLight(0xcbdde9,0x77705a,.8));scene.fog=new T.FogExp2(0xaebfc8,.002);
const tex={};for(const f of fs.readdirSync('assets/forest').filter(x=>x.endsWith('.webp'))){const t=new T.DataTexture(new Uint8Array([128,128,128,255]),1,1);t.needsUpdate=true;tex[f.slice(0,-5)]=t;}
const manifest=JSON.parse(fs.readFileSync('assets/forest/models.json')),bin=fs.readFileSync('assets/forest/models.bin'),bytes=bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength);
const models=buildForestModels({manifest,bytes,textures:tex},false);
const quality={detail:1,wetReflections:1,shadowStrength:1,ssrMask:1,clock:1};
const ground=createForestTerrain(tex,{cover:.6},false,false,quality);
const plane=new T.PlaneGeometry(60,60,8,8).rotateX(-Math.PI/2),n=plane.attributes.position.count;
plane.setAttribute('forestShade',new T.BufferAttribute(new Float32Array(n).fill(.8),1));plane.setAttribute('surfaceBlend',new T.BufferAttribute(new Float32Array(n*3).fill(.5),3));
const mesh=new T.Mesh(plane,ground);mesh.receiveShadow=true;scene.add(mesh);setForestHeightFog(ground,true);
const matrix=new T.Matrix4().makeScale(15,15,15);
for(const [i,p] of [...models.trees[0][0],...models.trees[0][3],...models.ferns[0],...models.rocks[0]].entries()){
 const o=new T.InstancedMesh(p.g,p.m,1);matrix.setPosition(i-4,0,0);o.setMatrixAt(0,matrix);o.receiveShadow=true;scene.add(o);setForestHeightFog(p.m,true);
}
const gfx=createGraphics(renderer,scene,camera,()=>{});gfx.setStyle(0);gfx.setAA('fxaa');gfx.setForestQuality(forestQuality('medium'));gfx.resize();
gfx.render(.016);
assert.equal(gfx.info.worldAO,'low');
scene.userData.forestSurface={wet:true,mask(v){quality.ssrMask=v?1:0;}};
gfx.setForestQuality(forestQuality('high',false,{aoAlgorithm:'ssao'}));gfx.render(.016);assert.equal(gfx.info.worldAOAlgorithm,'ssao');
gfx.setForestQuality(forestQuality('high'));gfx.render(.016);assert.equal(gfx.info.worldAOAlgorithm,'gtao');assert.equal(gfx.info.worldAO,'high');assert.equal(gfx.info.ssrActive,true);
gfx.setAA('msaa4');gfx.render(.016);assert.equal(gfx.info.aa,'msaa4');assert.equal(gfx.info.ssrActive,true);assert.equal(gfx.info.worldAOActive,true);
scene.userData.forestSurface.wet=false;gfx.render(.016);assert.equal(gfx.info.ssrActive,false);
gfx.setForestQuality(forestQuality('off'));gfx.render(.016);assert.equal(gfx.info.worldAO,'off');assert.equal(gfx.info.ssrRequested,false);
const initial=programs.length;gfx.setStyle(1);gfx.setLook(1);gfx.render(.016);assert.ok(programs.length>initial);
gfx.setStyle(0);assert.equal(gfx.info.clean,true);assert.equal(gfx.info.depth,false);
for(const [i,p] of programs.entries()){
 for(const shader of p.shaders)fs.writeFileSync(dir+'/'+i+(shader.type===gl.VERTEX_SHADER?'.vert':'.frag'),shader.source);
}
console.log('captured',programs.length,'final shader programs');
