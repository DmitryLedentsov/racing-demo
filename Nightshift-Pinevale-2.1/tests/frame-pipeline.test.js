import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createVehicleAO} from '../vehicle-ao.js';
import {SceneAA} from '../scene-aa.js';
import {pixelMaterial,setClean} from '../world-shaders.js';

function setup(){
 const canvas=new EventTarget();
 const gl={getInternalformatParameter:()=>[4],checkFramebufferStatus:()=>1,
  FRAMEBUFFER_COMPLETE:1,getParameter:()=>4};
 const draws=[];
 const renderer={domElement:canvas,getContext:()=>gl,getClearAlpha:()=>1,
  setClearAlpha(){},setRenderTarget(t){this.target=t;},autoClear:false,
  render(scene,camera){draws.push({scene,mask:camera.layers.mask,target:this.target});}};
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),optics={enabled:false,beauty:{}};
 const aa=new SceneAA(renderer,scene,camera,true,optics);
 aa.setSize(320,180);aa.setModes('msaa4','msaa4');
 return {aa,gl,canvas,scene,draws,renderer,camera,optics,render:()=>aa.render(renderer,null,{})};
}
test('shared MSAA renders once and exposes color with transient depth',()=>{
 const {aa,scene,draws,renderer,camera,render,canvas}=setup();
 const target=render();
 assert.deepEqual(draws,[{scene,mask:7,target}]);
 assert.equal(target.samples,4);
 assert.equal(target.texture.type,T.HalfFloatType);
 assert.equal(target.depthBuffer,true);
 assert.equal(target.depthTexture,null);
 assert.equal(target.resolveDepthBuffer,false);
 assert.equal(target.storeMultisampledDepthBuffer,false);
 assert.equal(camera.layers.mask,1);
 assert.equal(renderer.autoClear,false);
 assert.equal(render(),target);
 aa.setSize(160,90);
 const smaller=render();
 assert.notEqual(smaller,target);
 assert.equal(smaller.width,160);
 canvas.dispatchEvent(new Event('webglcontextrestored'));
 assert.notEqual(render(),smaller);
 aa.dispose();
});
test('optics and split layers retain resolved depth across live mode switches',()=>{
 const {aa,optics,render,draws}=setup();
 const first=render();
 optics.enabled=true;
 const optical=render();
 assert.equal(draws.length,2);
 assert.equal(optical.texture.magFilter,T.NearestFilter);
 assert.ok(aa.environment.target.depthTexture);
 assert.ok(aa.environment.target.resolveDepthBuffer);
 assert.equal(draws.at(-1).target,optical);
 optics.enabled=false;
 assert.notEqual(render(),first);
 aa.setModes('off','msaa4');render();
 assert.ok(aa.environment.target.depthTexture&&aa.vehicle.target.depthTexture);
 assert.equal(draws.at(-1).mask,4);
 aa.dispose();
});
test('unsupported MSAA restores state and allows the FXAA fallback',()=>{
 const {aa,gl,render,camera,draws,renderer}=setup();
 gl.getParameter=()=>2;
 assert.throws(render,/Unsupported AA framebuffer/);
 assert.equal(camera.layers.mask,1);
 assert.equal(renderer.autoClear,false);
 aa.setModes('fxaa','fxaa');render();
 assert.equal(aa.environment,null);
 assert.equal(draws.length,1);
 aa.dispose();
});
function compile(m,lib){
 const shader={...lib,uniforms:{}};
 m.onBeforeCompile(shader);
 return shader.fragmentShader;
}
test('Clean 3D removes both retro lighting terms but keeps cutout texture reuse',()=>{
 const map=new T.Texture();
 const m=pixelMaterial(new T.MeshLambertMaterial({map,emissiveMap:map}),.17);
 const retro=compile(m,T.ShaderLib.lambert);
 assert.match(retro,/nsB4/);
 assert.match(retro,/\.0064\/max/);
 setClean(m,true);
 const clean=compile(m,T.ShaderLib.lambert);
 assert.doesNotMatch(clean,/nsB4|\.0064\/max/);
 assert.match(clean,/totalEmissiveRadiance \*= sampledDiffuseColor/);
 const version=m.version;
 setClean(m,true);
 assert.equal(m.version,version);
 setClean(m,false);
 assert.equal(compile(m,T.ShaderLib.lambert),retro);
});
test('Lambert and PBR skip dark and out-of-range lights before falloff',()=>{
 for(const [m,lib] of [[new T.MeshLambertMaterial(),T.ShaderLib.lambert],
                       [new T.MeshStandardMaterial(),T.ShaderLib.standard]]){
  const source=compile(pixelMaterial(m),lib);
  for(const name of ['pointLight','spotLight']){
   const start=source.indexOf('vec3 lVector = '+name+'.position');
   assert.ok(start>0);
   const end=source.indexOf('inversesqrt(nsD2)',start);
   assert.ok(end>start);
   const guard=source.slice(start,end);
   assert.ok(guard.includes(name+'.distance > 0.0'));
   assert.ok(guard.includes(name+'.color == vec3(0.0)'));
   assert.match(guard,/dot\(lVector,lVector\)/);
   assert.match(guard,/light.visible=false/);
   if(name==='spotLight')assert.match(guard,/along\*along<spotLight.coneCos/);
   assert.ok(source.includes('nsAttenuation(nsD2,'+name+'.distance,'+name+'.decay)'));
  }
  assert.match(source,/if\(!directLight.visible\)return/);
  assert.match(source,/dot\(geometryClearcoatNormal,directLight.direction\)/);
 }
});

test('WebGL rotates the original five PCF taps and skips zero-weight coat lighting',()=>{
 const source=compile(pixelMaterial(new T.MeshPhysicalMaterial()),T.ShaderLib.physical);
 const taps=[...source.matchAll(/nsDisk\*vec2\(([^,]+),([^)]+)\)/g)];
 assert.equal(taps.length,5);
 for(const [i,[,x,y]] of taps.entries()){
  const phi=.69,angle=i*2.399963229728653+phi,r=Math.sqrt((i+.5)/5);
  assert.ok(Math.abs(x*Math.cos(phi)-y*Math.sin(phi)-r*Math.cos(angle))<1e-8);
  assert.ok(Math.abs(x*Math.sin(phi)+y*Math.cos(phi)-r*Math.sin(angle))<1e-8);
 }
 for(const term of ['clearcoatRadiance','clearcoatSpecularDirect','clearcoatSpecularIndirect'])
  assert.ok(source.includes('if(material.clearcoat>0.0)'+term));
 assert.ok(!T.ShaderChunk.lights_pars_begin.includes('nsAttenuation'));
});

test('AO receives the resolved MSAA depth only while it needs it',()=>{
 const {aa,renderer,draws}=setup();
 const render=enabled=>aa.render(renderer,null,{},0,enabled);
 const first=render(true);
 assert.ok(first.depthTexture?.isDepthTexture);
 assert.equal(first.resolveDepthBuffer,true);
 assert.equal(first.storeMultisampledDepthBuffer,false);
 assert.equal(first.storeMultisampledColorBuffer,false);
 assert.equal(render(true),first);
 const transient=render(false);
 assert.equal(transient.depthTexture,null);
 assert.equal(transient.resolveDepthBuffer,false);
 assert.notEqual(render(true),first);
 assert.equal(draws.length,4);
 aa.dispose();
});

test('split AA draws the background once and restores state on an effect failure',()=>{
 const {aa,scene,renderer,render,camera}=setup();
 const background=scene.background=new T.Color(0x806060);
 aa.setModes('taa4','off');
 const projection=camera.projectionMatrix.clone();
 const masks=[];
 renderer.render=(s,c)=>{
  if(s!==scene)return;
  masks.push(c.layers.mask);
  assert.equal(s.background,c.layers.mask===1?background:null);
  if(c.layers.mask===4)throw Error('effects failed');
 };
 assert.throws(render,/effects failed/);
 assert.deepEqual(masks,[1,2,2,4]);
 assert.equal(scene.background,background);
 assert.equal(camera.layers.mask,1);
 assert.ok(camera.projectionMatrix.equals(projection));
 assert.equal(renderer.autoClear,false);
 assert.equal(scene.overrideMaterial,null);
 aa.dispose();
});

test('AO reuses scene depth, limits receivers and restores layers even on failure',()=>{
 const {aa,scene,camera,renderer}=setup();
 const car=new T.Group(),body=new T.Mesh(),glass=new T.Mesh(),other=new T.Mesh();
 glass.material.transparent=true;
 car.add(body,glass);scene.add(car,other);aa.classify([car,other]);
 const ao=createVehicleAO(renderer,scene,camera);
 ao.setVehicles([car,other]);ao.setSize(480,300);
 const shared=new T.DepthTexture(480,300);
 renderer.getRenderTarget=()=>renderer.target;
 renderer.autoClearColor=true;
 const masks=[];
 renderer.render=(s,c)=>{
  assert.equal(s,scene,'AO must not draw a fullscreen quad');
  masks.push(c.layers.mask);
  if(c.layers.mask===8){
   assert.equal(renderer.autoClearColor,true);
   assert.equal(s.background.getHex(),0xffffff);
   assert.equal(renderer.target.width,120);
   assert.equal(renderer.target.height,75);
   assert.equal(renderer.target.depthBuffer,true);
   const m=s.overrideMaterial;
   assert.equal(m.uniforms.depthMap.value,shared);
   assert.equal(m.uniforms.spiral.value.length,32);
   assert.equal(m.uniforms.directions.value.length,8);
   assert.ok(m.fragmentShader.includes('gl_FragCoord.z'));
   assert.ok(m.vertexShader.includes('#include <project_vertex>'));
   assert.ok(body.layers.test(c.layers));
   assert.ok(!glass.layers.test(c.layers)&&!other.layers.test(c.layers));
  }
 };
 assert.equal(ao.render(shared).format,T.RedFormat);
 assert.deepEqual(masks,[8]);
 renderer.render=(s,c)=>{
  masks.push(c.layers.mask);
  if(c.layers.mask===8)throw Error('receiver failure');
  assert.equal(renderer.autoClearColor,false);
  assert.equal(s.overrideMaterial.colorWrite,false);
  assert.ok(!glass.layers.test(c.layers));
 };
 assert.throws(()=>ao.render(),/receiver failure/);
 assert.deepEqual(masks,[8,3,8]);
 assert.equal(scene.background,null);
 assert.ok([body,other,glass].every(o=>o.layers.mask===2));
 assert.equal(scene.overrideMaterial,null);
 assert.equal(renderer.autoClearColor,true);
 assert.equal(renderer.autoClear,false);
 assert.equal(camera.layers.mask,1);
 ao.setMode('gtao','off');
 assert.equal(ao.enabled,false);
 assert.equal(ao.render(),null);
 aa.dispose();
});

test('WebGPU changes depth bindings with each AA layout and reuses them between frames',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),optics={enabled:false,beauty:new T.RenderTarget()};
 const renderer={
  isWebGPURenderer:true,coordinateSystem:T.WebGPUCoordinateSystem,domElement:new EventTarget(),
  getClearAlpha:()=>1,setClearAlpha(){},setRenderTarget(){},render(){}
 };
 const aa=new SceneAA(renderer,scene,camera,true,optics);
 aa.setSize(320,180);
 const output=new T.RenderTarget(320,180);
 const render=()=>aa.render(renderer,null,output);
 aa.setModes('msaa4','msaa4');
 assert.equal(render().samples,4);
 assert.equal(aa.combine.material,null);
 optics.enabled=true;
 assert.equal(render(),optics.beauty);
 const resolved=aa.combine.material;
 assert.ok(resolved.depthNode);
 optics.enabled=false;
 aa.setModes('fxaa','msaa4');
 render();
 const seed=aa.seed.material,combine=aa.combine.material;
 assert.notEqual(combine,resolved);
 assert.ok(seed.depthNode&&combine.depthNode);
 render();
 assert.equal(aa.seed.material,seed);
 assert.equal(aa.combine.material,combine);
 let retired=0;
 for(const m of [seed,combine])m.addEventListener('dispose',()=>retired++);
 aa.setModes('msaa4','off');
 render();
 assert.equal(retired,2);
 assert.notEqual(aa.seed.material,seed);
 assert.notEqual(aa.combine.material,combine);
 aa.dispose();output.dispose();optics.beauty.dispose();
});

test('WebGPU AO switches depth sample counts and updates the algorithm without stale bindings',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),body=new T.Mesh();
 const receivers=[];
 let target=null;
 const renderer={
  isWebGPURenderer:true,autoClear:false,autoClearColor:true,
  getRenderTarget:()=>target,setRenderTarget:t=>{target=t;},
  render(s,c){
   if(c.layers.mask!==8)return;
   assert.equal(target.texture.format,T.RedFormat);
   assert.equal(s.overrideMaterial.blending,T.NoBlending);
   assert.ok(s.overrideMaterial.fragmentNode);
   receivers.push(s.overrideMaterial);
  }
 };
 const ao=createVehicleAO(renderer,scene,camera);
 scene.add(body);ao.setVehicles([body]);ao.setSize(360,240);
 const msaa=new T.RenderTarget(360,240,{samples:4,depthTexture:new T.DepthTexture(360,240)});
 ao.render(msaa.depthTexture);
 assert.equal(receivers[0].uniforms.gtao.value,true);
 ao.setMode('ssao','all');ao.render();
 assert.notEqual(receivers[0],receivers[1]);
 assert.equal(receivers[1].uniforms.gtao.value,false);
 const shared=new T.DepthTexture(360,240);
 ao.render(shared);ao.render(msaa.depthTexture);
 assert.equal(receivers[2],receivers[1]);
 assert.equal(receivers[2].uniforms.depthMap.value,shared);
 assert.equal(receivers[3],receivers[0]);
 assert.equal(receivers[3].uniforms.gtao.value,false);
 assert.equal(target,null);
 assert.equal(camera.layers.mask,1);
 assert.equal(body.layers.mask,1);
 msaa.dispose();shared.dispose();
});
