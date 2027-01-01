import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve('.'),origin='http://volume.test';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.json':'application/json','.ogg':'audio/ogg','.wav':'audio/wav'};
test.use({viewport:{width:960,height:540},deviceScaleFactor:1,launchOptions:{executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/google-chrome')?'/usr/bin/google-chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu']}});
test.setTimeout(180000);
async function setup(page){const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/THREE|shader|INVALID|program|GPUValidation/i.test(m.text())||/THREE\.TSL:|GPUValidationError/i.test(m.text()))errors.push(m.text());});await page.route(origin+'/**',async route=>{const p=decodeURIComponent(new URL(route.request().url()).pathname);if(p==='/fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/webgpu":"/vendor/three/build/three.webgpu.js","three/tsl":"/vendor/three/build/three.tsl.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>'});if(p==='/assets/cars/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Cars</title>'});const file=path.resolve(root,'.'+p);if(!file.startsWith(root+path.sep))return route.fulfill({status:403});try{await route.fulfill({body:await readFile(file),contentType:types[path.extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404});}});return errors;}

test('Pinevale sun-facing volume on and off',async({page})=>{
 const errors=await setup(page);await page.addInitScript(()=>{localStorage.setItem('nightshift-northwood-quality-v3-pc-ground-resolution','1k');localStorage.setItem('nightshift-graphics-v1-pc-forest-v3',JSON.stringify({name:'custom',values:{skyQuality:'low',skyResolution:'2k',aaWorld:'fxaa',aaCars:'fxaa'}}));});
 await page.goto(origin+'/index.html?map=vale&review=1&lighting=standard&volumeQuality=high&volumeRendering=baked&mode=free&physics=single&renderer=webgl',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.nightshift?.review&&document.getElementById('loading').hidden,null,{timeout:150000});
 await page.evaluate(()=>{const n=nightshift;n.review.pause();n.review.reset(680);n.review.advance(4);const p=n.car.root.position;n.camera.position.set(p.x-5.5,p.y+2,p.z+2.8);n.camera.lookAt(p.x+5,p.y+.3,p.z-2.5);n.camera.updateMatrixWorld(true);n.review.render();});
 const screenshot=await page.screenshot({path:'/tmp/pinevale-volume-sun-on.png'});
 const defects=await page.evaluate(async encoded=>{
  const image=new Image();image.src='data:image/png;base64,'+encoded;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const bytes=ctx.getImageData(0,0,image.width,image.height).data;
  const lum=(x,y)=>{const i=(y*image.width+x)*4;return bytes[i]*.2126+bytes[i+1]*.7152+bytes[i+2]*.0722;};let dark=0;
  for(let y=107;y<258;y++)for(let x=252;x<713;x++){const neighbours=[];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)neighbours.push(lum(x+dx,y+dy));neighbours.sort((a,b)=>a-b);const median=neighbours[12];if(median>150&&median-lum(x,y)>45)dark++;}
  return dark;
 },screenshot.toString('base64'));
 console.log('Isolated dark pixels in the bright forest:',defects);expect(defects).toBeLessThan(8);
 await page.evaluate(()=>{const n=nightshift,v=n.car.root.parent.userData.volumePreview;v.enabled=false;n.review.render();});await page.screenshot({path:'/tmp/pinevale-volume-sun-off.png'});expect(errors).toEqual([]);
});

for(const api of ['webgl','webgpu'])test(`${api} depth-exact rays repair isolated silhouettes and stay smooth on foreground`,async({page})=>{
 const errors=await setup(page);await page.goto(origin+'/fixture.html');
 const result=await page.evaluate(async api=>{
  const T=await import('three'),N=await import('three/webgpu'),{FullScreenQuad}=await import('three/addons/postprocessing/Pass.js'),{Fn,vec3,vec4,texture,uniform,uniformTexture}=await import('three/tsl');
  const {createVolumeRenderer,volumeCompositeGLSL,compositeVolumeNode}=await import('/volume-render.js');
  const node=api==='webgpu',renderer=node?new N.WebGPURenderer({forceWebGL:true}):new T.WebGLRenderer();if(node)await renderer.init();renderer.setSize(96,64,false);renderer.toneMapping=T.NoToneMapping;
  const w=96,h=64,camera=new T.PerspectiveCamera(58,w/h,.1,850);if(node)camera.coordinateSystem=renderer.coordinateSystem;camera.updateProjectionMatrix();camera.position.set(0,2,0);camera.lookAt(67,18,-34);camera.updateMatrixWorld(true);
  const encode=height=>{const n=Math.round((height+128)/256*65535);return [n>>8,n&255];};
  const data=new Uint8Array(2*4*4);for(let i=0;i<data.length;i+=4)data.set([...encode(0),...encode(3)],i);
  const map=new T.DataTexture(data,2,4,T.RGBAFormat);map.minFilter=map.magFilter=T.LinearFilter;map.needsUpdate=true;
  const volume={map,layout:{minX:-1000,minZ:-1000,pitch:1000,nx:2,nz:2,band:2,cols:1,width:2,height:4},steps:12,rendering:'baked',enabled:true,strength:.35,exposure:1,sunAt:()=>1,stats:{}};
  const raw=z=>{const ndc=new T.Vector3(0,0,-z).applyMatrix4(camera.projectionMatrix).z;return camera.coordinateSystem===T.WebGLCoordinateSystem?ndc*.5+.5:ndc;};
  const depthData=new Float32Array(w*h);depthData.fill(raw(70));
  for(let y=10;y<54;y++)for(let x=10;x<30;x++)depthData[y*w+x]=raw(7);
  for(let y=22;y<42;y++)for(let x=34;x<42;x++)depthData[y*w+x]=raw(25);
  // These single pixels are deliberately missed by the half-resolution ray pass.
  for(const y of [30,32])depthData[y*w+44]=raw(25);
  const depth=new T.DataTexture(depthData,w,h,T.RedFormat,T.FloatType);depth.minFilter=depth.magFilter=T.NearestFilter;depth.needsUpdate=true;
  const holder=node?uniform:value=>({value}),out={volStrength:holder(0),volNearFar:holder(new T.Vector2()),volExposure:holder(1)};
  const pass=createVolumeRenderer(renderer,volume);pass.setSize(w,h);pass.render(camera,depth,out,1/60);
  const target=new (node?T.RenderTarget:T.WebGLRenderTarget)(w,h,{type:T.UnsignedByteType,depthBuffer:false});
  let quad;
  if(node){const material=new N.MeshBasicNodeMaterial({toneMapped:false,depthTest:false,depthWrite:false}),d=texture(depth),r=uniformTexture(volume.result);material.fragmentNode=Fn(()=>vec4(compositeVolumeNode(vec3(.04),d,r,out.volNearFar,out.volExposure,volume,out.volStrength),1))();quad=new N.QuadMesh(material);}
  else{
   const material=new T.ShaderMaterial({glslVersion:T.GLSL3,toneMapped:false,depthTest:false,depthWrite:false,uniforms:{...volume.integrationUniforms,...out,volDepth:{value:depth},volResult:{value:volume.result}},vertexShader:'out vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'in vec2 vUv;out vec4 frag;'+volumeCompositeGLSL(volume).replace(/\btexture2D\b/g,'texture')+'\nvoid main(){frag=vec4(pvVolume(vec3(.04),vUv),1.);}'});quad=new FullScreenQuad(material);
  }
  renderer.setRenderTarget(target);quad.render(renderer);
  let pixels;if(node)pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,w,h);else{pixels=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(target,0,0,w,h,pixels);}
  const value=(x,y)=>pixels[(y*w+x)*4];
  let adjacent=0,patchMin=255,patchMax=0;for(let y=13;y<51;y++)for(let x=12;x<28;x++){adjacent=Math.max(adjacent,Math.abs(value(x,y)-value(x+1,y)));patchMin=Math.min(patchMin,value(x,y));patchMax=Math.max(patchMax,value(x,y));}
  const isolated=[value(44,30),value(44,32),value(44,31),value(44,33)],ref=[value(40,30),value(40,32),value(40,31),value(40,33)];
  return {adjacent,patchMin,patchMax,isolated,ref,isolatedMin:Math.min(...isolated),refMin:Math.min(...ref),native:node&&renderer.backend.isWebGPUBackend};
 },api);
 console.log(api,result,errors);expect(result.patchMax).toBeGreaterThan(15);expect(result.adjacent).toBeLessThan(9);expect(result.isolatedMin).toBeGreaterThan(result.refMin*.7);expect(result.isolatedMin).toBeGreaterThan(15);expect(errors).toEqual([]);
});
