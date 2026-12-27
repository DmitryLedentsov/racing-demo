import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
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
 render();
 assert.ok(aa.environment.target.depthTexture);
 assert.ok(aa.environment.target.resolveDepthBuffer);
 assert.equal(draws.at(-1).target,optics.beauty);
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
   const start=source.indexOf(name+'.color == vec3(0.0)');
   assert.ok(start>0);
   const end=source.indexOf('normalize( lVector )',start);
   assert.ok(end>start);
   const guard=source.slice(start,end);
   assert.ok(guard.includes(name+'.distance > 0.0'));
   assert.match(guard,/dot\(lVector,lVector\)/);
   assert.match(guard,/light.visible=false/);
  }
  assert.match(source,/if\(!directLight.visible\)return/);
 }
});
