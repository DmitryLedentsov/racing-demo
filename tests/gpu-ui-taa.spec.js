import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve('.');
const origin='http://game.test';
test.use({viewport:{width:720,height:405},launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--ignore-gpu-blocklist']}});
async function serve(page){
 await page.route(origin+'/**',async route=>{
  const pathname=decodeURIComponent(new URL(route.request().url()).pathname),file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root+path.sep))return route.fulfill({status:403});
  if(pathname==='/fixture.html')return route.fulfill({contentType:'text/html',body:`<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script><body></body>`});
  try{await route.fulfill({body:await readFile(file),contentType:{'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp'}[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}
 });
 await page.goto(origin+'/fixture.html');
}

test('WebGPU temporal resolve preserves a static nonuniform image across its history',async({page})=>{
 await serve(page);
 const result=await page.evaluate(async()=>{
  const T=await import('three'),{WebGPURenderer,MeshBasicNodeMaterial,QuadMesh}=await import('three/webgpu'),{uv,vec4,float}=await import('three/tsl');
  const {NodeTemporalAA,nodeColorDepthTarget}=await import('/temporal-aa-node.js');
  const renderer=new WebGPURenderer({antialias:false});await renderer.init();
  if(!renderer.backend.isWebGPUBackend)return null;
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  const size=16,scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,20),input=nodeColorDepthTarget(size,size,T.UnsignedByteType),aa=new NodeTemporalAA(size,size,T.UnsignedByteType,8,false);
  const material=new MeshBasicNodeMaterial({toneMapped:false,blending:T.NoBlending});
  material.fragmentNode=vec4(uv().x.mul(.5).add(.1),uv().y.mul(.5).add(.1),float(.3),1);
  const quad=new QuadMesh(material),vp=new T.Matrix4();
  renderer.setRenderTarget(input);quad.render(renderer);
  const reference=await renderer.readRenderTargetPixelsAsync(input,0,0,size,size);
  const deltas=[];
  for(let i=0;i<10;i++){
   aa.accumulate(renderer,scene,camera,vp,input);
   const pixels=await renderer.readRenderTargetPixelsAsync(aa.front,0,0,size,size);
   deltas.push(Math.max(...pixels.map((x,j)=>Math.abs(x-reference[j]))));
  }
  return deltas;
 });
 test.skip(result===null,'Native WebGPU unavailable');
 expect(Math.max(...result)).toBeLessThanOrEqual(1);
});
