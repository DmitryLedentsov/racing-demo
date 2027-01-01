import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {uniformTexture,texture,uv,vec4,clamp,positionLocal} from 'three/tsl';
import {NodeTemporalAA,nodeColorDepthTarget} from './temporal-aa-node.js?v=taa-jitter1';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {TemporalAA,colorDepthTarget} from './temporal-aa.js?v=taa-reuse1';
import {createDepthPrepass} from './depth-prepass.js?v=gpu2';

const WORLD=0,CARS=1,EFFECTS=2,ALL=7;
const vertexShader='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const quadOptions={vertexShader,depthTest:true,depthWrite:true,depthFunc:T.AlwaysDepth,blending:T.NoBlending};

export function nodeAAOptions(){
 return [{id:"off",label:"Off"},{id:"fxaa",label:"FXAA"},...[2,4,8].map(n=>({id:"msaa"+n,label:"MSAA "+n+"×",disabled:n!==4})),...[2,4,8,16].map(n=>({id:"taa"+n,label:"TAA · "+n+" frames"}))];
}

export function aaOptions(gl,hdr){
 // WebGL may round a requested sample count UP. Advertise only exact counts
 // supported by both renderbuffers, not just MAX_SAMPLES.
 const counts=format=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,format,gl.SAMPLES)||[]);
 const color=counts(hdr?gl.RGBA16F:gl.RGBA8),depth=counts(gl.DEPTH_COMPONENT24);
 return [
  {id:'off',label:'Off'},{id:'fxaa',label:'FXAA'},
  ...[2,4,8].map(n=>({id:'msaa'+n,label:'MSAA '+n+'×',disabled:!color.includes(n)||!depth.includes(n)})),
  ...[2,4,8,16].map(n=>({id:'taa'+n,label:'TAA · '+n+' frames'}))
 ];
}

function layer(width,height,type,mode,cars,webgpu,shared=null){
 const msaa=mode.startsWith('msaa')?Number(mode.slice(4)):0;
 const target=shared??(webgpu?nodeColorDepthTarget:colorDepthTarget)(width,height,type,msaa);
 const temporal=mode.startsWith('taa')?new (webgpu?NodeTemporalAA:TemporalAA)(width,height,type,Number(mode.slice(3)),cars):null;
 return {target,temporal,shared:!!shared,checked:!!shared,dispose(){if(!shared)target.dispose();temporal?.dispose();}};
}

export class SceneAA extends Pass{
 constructor(renderer,scene,camera,hdr,optics){
  super();
  this.needsSwap=false;
  this.scene=scene;this.camera=camera;this.optics=optics;
  this.type=hdr?T.HalfFloatType:T.UnsignedByteType;
  this.webgpu=renderer.isWebGPURenderer===true;
  this.depthPrepass=this.webgpu?null:createDepthPrepass();
  this.options=this.webgpu?nodeAAOptions():aaOptions(renderer.getContext(),hdr);
  this.cars='fxaa';this.world='fxaa';
  this.projection=new T.Matrix4();this.inverseProjection=new T.Matrix4();this.stableVP=new T.Matrix4();
  this.size=new T.Vector2();
  // Seed the car depth buffer in the same render as the geometry, including
  // MSAA. Terrain and fences occlude the vehicles without a second world draw.
  this.seed=new T.Mesh(new T.PlaneGeometry(2,2),this.webgpu?null:new T.ShaderMaterial({
   ...quadOptions,uniforms:{worldDepth:{value:null}},
   fragmentShader:`varying vec2 vUv;uniform sampler2D worldDepth;
    void main(){gl_FragColor=vec4(0.);gl_FragDepth=texture2D(worldDepth,vUv).r;}`
  }));
  this.seed.renderOrder=-10000;this.seed.frustumCulled=false;this.seed.visible=false;
  this.seed.layers.set(CARS);scene.add(this.seed);
  this.combine=this.webgpu?new QuadMesh(null):new FullScreenQuad(new T.ShaderMaterial({
   ...quadOptions,uniforms:{worldColor:{value:null},carColor:{value:null},depth:{value:null},split:{value:false}},
   fragmentShader:`
    varying vec2 vUv;
    uniform sampler2D worldColor,carColor,depth;
    uniform bool split;
    void main(){
     vec3 c=texture2D(worldColor,vUv).rgb;
     if(split){
      vec4 car=texture2D(carColor,vUv);
      c=car.rgb+c*(1.-clamp(car.a,0.,1.));
     }
     gl_FragColor=vec4(c,1.);
     gl_FragDepth=texture2D(depth,vUv).r;
    }`
  }));
  this.restored=()=>this.release();
  this.canvas=renderer.domElement;
  this.canvas.addEventListener('webglcontextrestored',this.restored);
 }
 // WGSL declares single-sample and multisampled depth as different types.
 // Build the bindings from the live targets and retire them with those targets.
 setupNodeLayers(){
  const world=this.environment.target,car=this.vehicle?.target;
  const make=()=>new MeshBasicNodeMaterial({depthFunc:T.AlwaysDepth,blending:T.NoBlending,toneMapped:false});
  const combine=make(),worldColor=uniformTexture(world.texture);
  let color=worldColor.sample(uv()).rgb;
  combine.uniforms={worldColor};
  if(car){
   const seed=make();
   seed.vertexNode=vec4(positionLocal.xy,0,1);
   seed.fragmentNode=vec4(0);
   // PlaneGeometry has bottom-left UVs, unlike the WebGPU QuadMesh.
   seed.depthNode=texture(world.depthTexture).sample(uv().flipY()).r;
   this.seed.material=seed;
   const carColor=uniformTexture(car.texture),c=carColor.sample(uv());
   combine.uniforms.carColor=carColor;
   color=c.rgb.add(color.mul(clamp(c.a,0,1).oneMinus()));
  }
  combine.fragmentNode=vec4(color,1);
  combine.depthNode=texture((car??world).depthTexture).sample(uv()).r;
  this.combine.material=combine;
 }
 // Called after the race grid is created and after custom FBX imports.
 classify(roots){
  this.scene.traverse(o=>{
   if(o===this.seed)return;
   if(o.isLight){o.layers.enable(CARS);o.layers.enable(EFFECTS);return;}
   if(o.isSprite||o.isPoints||o.isLine||o.material?.transparent)o.layers.set(EFFECTS);
  });
  for(const root of roots)root.traverse(o=>{if(o.isMesh)o.layers.set(CARS);});
  this.reset();
 }
 get split(){return this.cars!==this.world||this.cars.startsWith('taa');}
 get fast(){return !this.split&&!this.cars.startsWith('msaa');}
 // WebGPU optics needs the single-sample depth written by combine.
 get directMSAA(){return !this.split&&this.world.startsWith('msaa')&&!(this.webgpu&&this.optics.enabled);}
 get jittered(){return this.cars.startsWith('taa')||this.world.startsWith('taa');}
 get coverage(){return this.carColor||null;}
 get frames(){return {cars:this.vehicle?.temporal?.frame||0,world:this.environment?.temporal?.frame||0};}
 setModes(cars,world){
  const valid=id=>this.options.some(o=>o.id===id&&!o.disabled);
  if(!valid(cars)||!valid(world))throw new RangeError('Unsupported anti-aliasing mode');
  if(this.cars===cars&&this.world===world)return;
  this.cars=cars;this.world=world;this.release();
 }
 reset(){
  this.environment?.temporal?.reset();
  this.vehicle?.temporal?.reset();
 }
 release(){
  this.environment?.dispose();this.vehicle?.dispose();
  this.environment=null;this.vehicle=null;this.carColor=null;
  if(this.webgpu){
   this.seed.material?.dispose();this.combine.material?.dispose();
   this.seed.material=this.combine.material=null;
  }else{
   this.seed.material.uniforms.worldDepth.value=null;
   const u=this.combine.material.uniforms;
   u.worldColor.value=u.carColor.value=u.depth.value=null;
  }
 }
 setSize(w,h){
  if(this.size.x===w&&this.size.y===h)return;
  this.size.set(w,h);this.release();
 }
 restoreProjection(){
  this.camera.projectionMatrix.copy(this.projection);
  this.camera.projectionMatrixInverse.copy(this.inverseProjection);
 }
 draw(renderer,part,mask){
  const camera=this.camera;
  camera.layers.mask=mask;
  if(part.temporal)part.temporal.begin(camera,this.projection);
  renderer.setRenderTarget(part.target);
  if(!part.checked&&!this.webgpu){
   const gl=renderer.getContext();
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE||
      (part.target.samples&&gl.getParameter(gl.SAMPLES)!==part.target.samples)){
    throw Error('Unsupported AA framebuffer');
   }
   part.checked=true;
  }
  const depth=renderer.autoClearDepth;
  this.seed.visible=part===this.vehicle&&!part.shared;
  if(part.shared)renderer.autoClearDepth=false;
  try{if(this.depthPrepass)this.depthPrepass.draw(renderer,this.scene,camera,!part.shared&&!part.target.samples);else renderer.render(this.scene,camera);}
  finally{
   if(part.shared)renderer.autoClearDepth=depth;
   this.seed.visible=false;
  }
  if(!part.temporal)return part.target.texture;
  const color=part.temporal.accumulate(renderer,this.scene,camera,this.stableVP,part.target);
  this.restoreProjection();
  return color;
 }
 drawOpticalRain(renderer,target,rain){
  // One half-resolution, linear HDR snapshot, made only while refracting
  // rain is visible. No read/write feedback against the beauty attachment.
  const w=Math.max(1,target.width>>1),h=Math.max(1,target.height>>1),type=target.texture.type;
  if(!this.rainCopy||this.rainCopy.texture.type!==type){
   this.rainCopy?.dispose();const Target=this.webgpu?T.RenderTarget:T.WebGLRenderTarget;
   this.rainCopy=new Target(w,h,{type,depthBuffer:false});this.rainCopy.texture.name='Rain refraction scene copy';
  }else if(this.rainCopy.width!==w||this.rainCopy.height!==h)this.rainCopy.setSize(w,h);
  if(!this.rainQuad){
   if(this.webgpu){const mat=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending});const source=uniformTexture(target.texture);mat.fragmentNode=source.sample(uv());mat.uniforms={source};this.rainQuad=new QuadMesh(mat);}
   else this.rainQuad=new FullScreenQuad(new T.ShaderMaterial({vertexShader,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,uniforms:{source:{value:null}},fragmentShader:'varying vec2 vUv;uniform sampler2D source;void main(){gl_FragColor=texture2D(source,vUv);}'}));
  }
  this.rainQuad.material.uniforms.source.value=target.texture;
  renderer.setRenderTarget(this.rainCopy);renderer.autoClear=true;this.rainQuad.render(renderer);
  renderer.setRenderTarget(target);renderer.autoClear=false;this.scene.background=null;this.camera.layers.set(3);
  rain.setSceneColor(this.rainCopy.texture,target.width,target.height);
  try{renderer.render(this.scene,this.camera);}finally{rain.setSceneColor(null);}
 }
 render(renderer,_write,read,dt,needDepth=false){
  const camera=this.camera,mask=camera.layers.mask,auto=renderer.autoClear,alpha=renderer.getClearAlpha();
  const output=this.optics.enabled?this.optics.beauty:read;
  const optics=this.scene.userData.precipitationOptics,rain=optics?.active?optics:null;
  if(rain)rain.mesh.layers.set(3);
  this.depthPrepass?.begin();
  if(this.webgpu&&camera.coordinateSystem!==renderer.coordinateSystem){camera.coordinateSystem=renderer.coordinateSystem;camera.updateProjectionMatrix();}
  const background=this.scene.background,jittered=this.jittered,clearColor=renderer.getClearColor(new T.Color()).clone();
  if(jittered){
   this.projection.copy(camera.projectionMatrix);
   this.inverseProjection.copy(camera.projectionMatrixInverse);
  }
  try{
   renderer.autoClear=true;
   if(this.directMSAA&&!rain){
    const optical=this.optics.enabled,depth=optical||needDepth;
    if(this.environment?.optical!==optical||this.environment?.depth!==depth){
     this.release();
     const {x:w,y:h}=this.size;
     const Target=this.webgpu?T.RenderTarget:T.WebGLRenderTarget;
     const filter=optical?T.NearestFilter:T.LinearFilter;
     const target=new Target(w,h,{
      type:this.type,samples:Number(this.world.slice(4)),minFilter:filter,magFilter:filter,
      depthTexture:depth?new T.DepthTexture(w,h):null,resolveDepthBuffer:depth,
      storeMultisampledColorBuffer:false,storeMultisampledDepthBuffer:this.webgpu&&depth
     });
     this.environment={target,direct:true,optical,depth,checked:false,dispose:()=>target.dispose()};
    }
    this.draw(renderer,this.environment,ALL);
    return this.environment.target;
   }
   if(this.environment?.direct)this.release();
   if(this.fast){
    camera.layers.mask=ALL;
    renderer.setRenderTarget(output);
    if(this.depthPrepass)this.depthPrepass.draw(renderer,this.scene,camera);else renderer.render(this.scene,camera);
    if(rain)this.drawOpticalRain(renderer,output,rain);
    return output;
   }
   if(jittered){
    camera.updateMatrixWorld();
    this.stableVP.multiplyMatrices(this.projection,camera.matrixWorldInverse);
   }
   const {x:w,y:h}=this.size;
   this.environment??=layer(w,h,this.type,this.world,false,this.webgpu);
   if(this.split&&!this.vehicle){
    // After world TAA its colour lives in history. Reuse the single-sample
    // input for cars, clearing colour to transparent but retaining exact
    // world depth. Neither layer samples this attachment during its draw.
    const reuse=!this.webgpu&&this.environment.temporal&&this.cars.startsWith('taa');
    this.vehicle=layer(w,h,this.type,this.cars,true,this.webgpu,reuse?this.environment.target:null);
   }
   if(this.webgpu&&!this.combine.material)this.setupNodeLayers();
   const u=this.combine.material.uniforms;
   if(!this.webgpu)u.split.value=this.split;
   u.worldColor.value=this.draw(renderer,this.environment,this.split?1<<WORLD:ALL);
   if(this.split){
    // A Color background forces a clear even with autoClear=false.
    // Only the world owns it. Preserve alpha and the composite for effects.
    this.scene.background=null;
    renderer.setClearColor(0,0);
    if(!this.webgpu&&!this.vehicle.shared)this.seed.material.uniforms.worldDepth.value=this.environment.target.depthTexture;
    this.carColor=u.carColor.value=this.draw(renderer,this.vehicle,1<<CARS);
    renderer.setClearColor(clearColor,alpha);
   }
   // History depth is dilated at silhouettes. Effects need actual geometry depth.
   if(!this.webgpu)u.depth.value=(this.vehicle||this.environment).target.depthTexture;
   renderer.setRenderTarget(output);
   this.combine.render(renderer);
   if(this.split){
    // Draw dust, skid marks, projected shadows, glows and the elimination wall
    // against the combined depth. Do not retain these transients in history.
    camera.layers.set(EFFECTS);
    renderer.autoClear=false;
    // The resolved vehicle/world depth is not the active output attachment.
    // Share it with the particle shader instead of introducing a depth pass.
    const softDepth=this.scene.userData.tireParticleSoftDepth;
    // A multisampled WebGPU depth binding has a different shader type. Use the
    // terrain fade instead unless the existing depth source is single-sampled.
    const depthTarget=(this.vehicle||this.environment).target;
    const readable=depthTarget.depthTexture&&(!this.webgpu||!depthTarget.samples);
    softDepth?.(readable?depthTarget.depthTexture:null,camera);
    // The world/car passes already refreshed the shadow maps; small debris
    // can receive the existing light without another shadow-map update.
    const shadows=renderer.shadowMap,updates=shadows?.autoUpdate;
    if(typeof updates==='boolean')shadows.autoUpdate=false;
    try{renderer.render(this.scene,camera);}finally{softDepth?.(null,camera);if(typeof updates==='boolean')shadows.autoUpdate=updates;}
   }
   if(rain)this.drawOpticalRain(renderer,output,rain);
   return output;
  }finally{
   if(rain)rain.mesh.layers.set(EFFECTS);
   this.scene.background=background;
   this.seed.visible=false;
   camera.layers.mask=mask;
   if(jittered)this.restoreProjection();
   renderer.autoClear=auto;
   if(this.split)renderer.setClearColor(clearColor,alpha);
  }
 }
 dispose(){
  this.depthPrepass?.dispose();
  this.rainCopy?.dispose();this.rainQuad?.material?.dispose();this.rainQuad?.dispose?.();
  this.canvas.removeEventListener('webglcontextrestored',this.restored);
  this.release();this.scene.remove(this.seed);
  this.seed.geometry.dispose();
  if(!this.webgpu){
   this.seed.material.dispose();this.combine.material.dispose();this.combine.dispose();
  }
 }
}
