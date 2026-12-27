import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {texture,uv,vec4,uniform,mix,clamp,positionLocal} from 'three/tsl';
import {NodeTemporalAA,nodeColorDepthTarget} from './temporal-aa-node.js';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {TemporalAA,colorDepthTarget} from './temporal-aa.js?v=20261226b';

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

function layer(width,height,type,mode,cars,webgpu){
 const msaa=mode.startsWith('msaa')?Number(mode.slice(4)):0;
 const target=(webgpu?nodeColorDepthTarget:colorDepthTarget)(width,height,type,msaa);
 const temporal=mode.startsWith('taa')?new (webgpu?NodeTemporalAA:TemporalAA)(width,height,type,Number(mode.slice(3)),cars):null;
 return {target,temporal,checked:false,dispose(){target.dispose();temporal?.dispose();}};
}

export class SceneAA extends Pass{
 constructor(renderer,scene,camera,hdr,optics){
  super();
  this.needsSwap=false;
  this.scene=scene;this.camera=camera;this.optics=optics;
  this.type=hdr?T.HalfFloatType:T.UnsignedByteType;
  this.webgpu=renderer.isWebGPURenderer===true;
  this.options=this.webgpu?nodeAAOptions():aaOptions(renderer.getContext(),hdr);
  this.cars='fxaa';this.world='fxaa';
  this.projection=new T.Matrix4();this.stableVP=new T.Matrix4();
  this.size=new T.Vector2();
  // Seed the car depth buffer in the same render as the geometry, including
  // MSAA. Terrain and fences occlude the vehicles without a second world draw.
  this.seed=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
   ...quadOptions,uniforms:{worldDepth:{value:null}},
   fragmentShader:`varying vec2 vUv;uniform sampler2D worldDepth;
    void main(){gl_FragColor=vec4(0.);gl_FragDepth=texture2D(worldDepth,vUv).r;}`
  }));
  this.seed.renderOrder=-10000;this.seed.frustumCulled=false;this.seed.visible=false;
  this.seed.layers.set(CARS);scene.add(this.seed);
  this.combine=new FullScreenQuad(new T.ShaderMaterial({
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
  if(this.webgpu){
   const placeholder=new T.Texture(),depthPlaceholder=new T.DepthTexture(1,1);
   const seedDepth=texture(depthPlaceholder),worldColor=texture(placeholder),carColor=texture(placeholder),depth=texture(depthPlaceholder),split=uniform(false);
   const seed=new MeshBasicNodeMaterial({depthFunc:T.AlwaysDepth,blending:T.NoBlending,toneMapped:false});
   seed.vertexNode=vec4(positionLocal.xy,0,1);seed.fragmentNode=vec4(0);seed.depthNode=seedDepth.sample(uv()).r;
   seed.uniforms={worldDepth:seedDepth};this.seed.material.dispose();this.seed.material=seed;
   const combine=new MeshBasicNodeMaterial({depthFunc:T.AlwaysDepth,blending:T.NoBlending,toneMapped:false});
   const w=worldColor.sample(uv()).rgb,c=carColor.sample(uv());
   combine.fragmentNode=vec4(mix(w,c.rgb.add(w.mul(clamp(c.a,0,1).oneMinus())),split.select(1,0)),1);
   combine.depthNode=depth.sample(uv()).r;combine.uniforms={worldColor,carColor,depth,split};
   this.combine.material.dispose();this.combine.dispose();this.combine=new QuadMesh(combine);
   this.nodePlaceholders={placeholder,depthPlaceholder};
  }
  this.restored=()=>this.release();
  this.canvas=renderer.domElement;
  this.canvas.addEventListener('webglcontextrestored',this.restored);
 }
 // Called after the race grid is created and after custom FBX imports.
 classify(roots){
  this.scene.traverse(o=>{
   if(o===this.seed)return;
   if(o.isLight){o.layers.enable(CARS);return;}
   if(o.isSprite||o.isPoints||o.isLine||o.material?.transparent)o.layers.set(EFFECTS);
  });
  for(const root of roots)root.traverse(o=>{if(o.isMesh)o.layers.set(CARS);});
  this.reset();
 }
 get split(){return this.cars!==this.world||this.cars.startsWith('taa');}
 get fast(){return !this.split&&!this.cars.startsWith('msaa');}
 // The WebGL frame pipeline can feed resolved color directly to the next pass.
 get directMSAA(){return !this.webgpu&&!this.split&&!this.optics.enabled&&this.world.startsWith('msaa');}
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
  this.seed.material.uniforms.worldDepth.value=this.nodePlaceholders?.depthPlaceholder||null;
  const u=this.combine.material.uniforms;
  u.worldColor.value=u.carColor.value=this.nodePlaceholders?.placeholder||null;u.depth.value=this.nodePlaceholders?.depthPlaceholder||null;
 }
 setSize(w,h){
  if(this.size.x===w&&this.size.y===h)return;
  this.size.set(w,h);this.release();
 }
 restoreProjection(){
  this.camera.projectionMatrix.copy(this.projection);
  this.camera.projectionMatrixInverse.copy(this.projection).invert();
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
  this.seed.visible=part===this.vehicle;
  renderer.render(this.scene,camera);
  this.seed.visible=false;
  if(!part.temporal)return part.target.texture;
  const color=part.temporal.accumulate(renderer,this.scene,camera,this.stableVP,part.target);
  this.restoreProjection();
  return color;
 }
 render(renderer,_write,read,dt){
  const camera=this.camera,mask=camera.layers.mask,auto=renderer.autoClear,alpha=renderer.getClearAlpha();
  const output=this.optics.enabled?this.optics.beauty:read;
  if(this.webgpu&&camera.coordinateSystem!==renderer.coordinateSystem){camera.coordinateSystem=renderer.coordinateSystem;camera.updateProjectionMatrix();}
  this.projection.copy(camera.projectionMatrix);
  try{
   renderer.autoClear=true;
   if(this.directMSAA){
    if(!this.environment?.colorOnly){
     this.release();
     const {x:w,y:h}=this.size;
     const target=new T.WebGLRenderTarget(w,h,{
      type:this.type,samples:Number(this.world.slice(4)),depthBuffer:true,
      resolveDepthBuffer:false,storeMultisampledDepthBuffer:false
     });
     this.environment={target,colorOnly:true,checked:false,dispose:()=>target.dispose()};
    }
    this.draw(renderer,this.environment,ALL);
    return this.environment.target;
   }
   // Optics can turn on without changing the AA selector.
   if(this.environment?.colorOnly)this.release();
   if(this.fast){
    camera.layers.mask=ALL;
    renderer.setRenderTarget(output);
    renderer.render(this.scene,camera);
    return;
   }
   camera.updateMatrixWorld();
   this.stableVP.multiplyMatrices(this.projection,camera.matrixWorldInverse);
   const {x:w,y:h}=this.size;
   this.environment??=layer(w,h,this.type,this.world,false,this.webgpu);
   const u=this.combine.material.uniforms;
   u.split.value=this.split;
   u.worldColor.value=this.draw(renderer,this.environment,this.split?1<<WORLD:ALL);
   if(this.split){
    this.vehicle??=layer(w,h,this.type,this.cars,true,this.webgpu);
    renderer.setClearAlpha(0);
    this.seed.material.uniforms.worldDepth.value=this.environment.target.depthTexture;
    this.carColor=u.carColor.value=this.draw(renderer,this.vehicle,1<<CARS);
    renderer.setClearAlpha(alpha);
   }
   u.depth.value=(this.vehicle||this.environment).target.depthTexture;
   renderer.setRenderTarget(output);
   this.combine.render(renderer);
   if(this.split){
    // Draw dust, skid marks, projected shadows, glows and the elimination wall
    // against the combined depth. Do not retain these transients in history.
    camera.layers.set(EFFECTS);
    renderer.autoClear=false;
    renderer.render(this.scene,camera);
   }
  }finally{
   this.seed.visible=false;
   camera.layers.mask=mask;
   this.restoreProjection();
   renderer.autoClear=auto;
   renderer.setClearAlpha(alpha);
  }
 }
 dispose(){
  this.canvas.removeEventListener('webglcontextrestored',this.restored);
  this.release();this.scene.remove(this.seed);
  this.seed.geometry.dispose();this.seed.material.dispose();
  this.combine.material.dispose();if(!this.webgpu)this.combine.dispose();
  this.nodePlaceholders?.placeholder.dispose();this.nodePlaceholders?.depthPlaceholder.dispose();
 }
}
