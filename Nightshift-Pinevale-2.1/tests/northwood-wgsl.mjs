// Offline WGSL generation via Three's actual NodeBuilder (no WebGPU device).
import * as T from 'three';
import {WebGPURenderer,WGSLNodeBuilder,MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {lights} from 'three/tsl';
import {buildForestModels} from '../forest-assets.js';
import {createForestTerrain} from '../forest-material.js';
import {createForestEnvironment} from '../forest-environment.js';
import {outputNodeMaterial,displayNodeMaterial} from '../postprocess-materials.js';
import {createForestAO} from '../forest-ao.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
globalThis.window={addEventListener(){}};
const canvas={width:320,height:180,style:{},addEventListener(){},removeEventListener(){},getContext(){return {};}};
const renderer=new WebGPURenderer({canvas});renderer.hasFeature=()=>false;renderer.hasCompatibility=()=>true;
renderer._initialized=true;renderer._bindings={getSharedBindGroup:b=>b};
const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,16/9,.1,850);
camera.coordinateSystem=T.WebGPUCoordinateSystem;camera.updateProjectionMatrix();camera.updateMatrixWorld();
const sun=new T.DirectionalLight(0xffe6bc,2.4),hemi=new T.HemisphereLight(0xcbdde9,0x77705a,.8),dome=new T.Mesh();
sun.position.set(-72,47,49);scene.add(sun,sun.target,hemi,dome);scene.fog=new T.FogExp2(0xaebfc8,.002);
const env=createForestEnvironment(scene,sun,hemi,dome,true);env.set({sky:'off',atmosphere:'high'},'clear');
const tex={};for(const f of fs.readdirSync('assets/forest').filter(x=>x.endsWith('.webp'))){const t=new T.DataTexture(new Uint8Array([128,128,128,255]),1,1);t.needsUpdate=true;tex[f.slice(0,-5)]=t;}
const manifest=JSON.parse(fs.readFileSync('assets/forest/models.json')),bin=fs.readFileSync('assets/forest/models.bin'),bytes=bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength);
const models=buildForestModels({manifest,bytes,textures:tex},true);
const ground=createForestTerrain(tex,{cover:.6},true,false);
const plane=new T.PlaneGeometry(60,60,8,8).rotateX(-Math.PI/2),n=plane.attributes.position.count;
plane.setAttribute('forestShade',new T.BufferAttribute(new Float32Array(n).fill(.8),1));plane.setAttribute('surfaceBlend',new T.BufferAttribute(new Float32Array(n*3).fill(.5),3));
const geom=new T.PlaneGeometry(2,2);
let count=0;const folder=process.argv[2];if(folder)fs.mkdirSync(folder,{recursive:true});
function build(mesh,label,fog=true){
 const builder=new WGSLNodeBuilder(mesh,renderer);builder.scene=scene;builder.camera=camera;builder.lightsNode=lights([sun,hemi]);builder.fogNode=fog?scene.fogNode:null;builder.build();
 assert.ok(builder.vertexShader.includes('@vertex'));assert.ok(builder.fragmentShader.includes('@fragment'));
 if(folder){fs.writeFileSync(folder+'/'+label+'.vert.wgsl',builder.vertexShader);fs.writeFileSync(folder+'/'+label+'.frag.wgsl',builder.fragmentShader);}
 count++;console.log(label,'WGSL generated',builder.fragmentShader.length);
 return builder;
}
build(new T.Mesh(plane,ground),'ground');
for(const [i,p] of [...models.trees[0][0],...models.trees[0][3],...models.ferns[0],...models.rocks[0]].entries()){
 const o=new T.InstancedMesh(p.g,p.m,1);o.setMatrixAt(0,new T.Matrix4());build(o,'vegetation-'+i);
}
const beauty=new T.RenderTarget(320,180,{depthTexture:new T.DepthTexture(320,180)});
const output=outputNodeMaterial(beauty.texture,1.13,beauty.texture,beauty.texture,true),display=displayNodeMaterial(beauty.texture,beauty.texture,true);
const a=build(new T.Mesh(geom,output),'clean-output',false);assert.ok(!a.fragmentShader.includes('43758.5453'),'no palette hash in clean output');
build(new T.Mesh(geom,display),'clean-display',false);
// Hook QuadMesh rendering to capture the real AO node material.
const oldRender=QuadMesh.prototype.render;QuadMesh.prototype.render=function(){build(new T.Mesh(geom,this.material),'world-ao',false);};
const ao=createForestAO(renderer,camera);renderer.setRenderTarget=()=>{};ao.setLevel('high');ao.setSize(320,180);ao.render(beauty.depthTexture);QuadMesh.prototype.render=oldRender;
console.log(count,'WGSL shader pairs generated; native GPU compilation not performed.');
