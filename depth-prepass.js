import * as T from 'three';

// Render only geometry whose depth/coverage is explicitly identified. The
// beauty pass still executes its normal material and depth test at full quality.
export function createDepthPrepass(){
 const variants=new Map(),skip=()=>{};
 let mode='off',active=false;
 function variant(source){
  const cached=variants.get(source);
  if(cached?.version===source.version)return cached.material;
  if(cached){cached.material.dispose();source.removeEventListener('dispose',cached.release);}
  const solid=source.userData.depthPrepass==='solid';
  const material=solid?new T.MeshDepthMaterial({side:source.side}):source.clone();
  if(!solid){
   // Preserve the exact wind, alpha test and stochastic LOD cutout. The
   // remaining lighting and shading code is unreachable in this variant.
   material.onBeforeCompile=(shader,renderer)=>{
    source.onBeforeCompile.call(source,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <alphahash_fragment>', '#include <alphahash_fragment>\n gl_FragColor=vec4(0.);return;');
   };
   material.customProgramCacheKey=()=>source.customProgramCacheKey()+'|depth-only';
  }
  material.colorWrite=false;material.depthWrite=true;material.depthTest=true;
  const release=()=>{material.dispose();variants.delete(source);source.removeEventListener('dispose',release);};
  source.addEventListener('dispose',release);variants.set(source,{material,version:source.version,release});
  return material;
 }
 function draw(renderer,scene,camera,allowed=true){
  if(mode==='off'||!allowed||!scene.userData.forestMap||!camera.layers.isEnabled(0)||scene.overrideMaterial||renderer.renderProbe?.bypassBatch){renderer.render(scene,camera);return;}
  const before=scene.onBeforeRender,background=scene.background,shadow=renderer.shadowMap.enabled;
  const auto=renderer.autoClear,color=renderer.autoClearColor,depth=renderer.autoClearDepth,stencil=renderer.autoClearStencil;
  if(scene.matrixWorldAutoUpdate)scene.updateMatrixWorld();
  if(camera.matrixWorldAutoUpdate)camera.updateMatrixWorld();
  before.call(scene,renderer,scene,camera,renderer.getRenderTarget());
  const swaps=[],excluded=[];
  scene.traverseVisible(object=>{
   if(!object.layers.test(camera.layers)||!(object.isMesh||object.isSprite||object.isPoints||object.isLine))return;
   const m=object.material;
   if(object.isMesh&&!Array.isArray(m)&&m?.visible&&m.userData.depthPrepass&&(mode==='full'||m.userData.depthOccluder)&&m.depthWrite&&m.depthTest&&m.depthFunc===T.LessEqualDepth&&!m.transparent&&!m.polygonOffset&&!m.alphaToCoverage){
    swaps.push({object,material:m,depth:variant(m)});
   }else excluded.push({object,mask:object.layers.mask});
  });
  scene.onBeforeRender=skip;
  try{
   if(swaps.length){
    try{
     for(const s of swaps)s.object.material=s.depth;
     for(const s of excluded)s.object.layers.mask=0;
     scene.background=null;renderer.shadowMap.enabled=false;
     renderer.autoClear=true;renderer.autoClearColor=false;renderer.autoClearDepth=true;renderer.autoClearStencil=false;
     const render=()=>renderer.render(scene,camera);
     // scene/AA owns the GPU timer around this nested pass.
     if(renderer.renderProbe)renderer.renderProbe.pass('depth prepass',render,false);else render();
     active=true;
    }finally{
     for(const s of swaps)s.object.material=s.material;
     for(const s of excluded)s.object.layers.mask=s.mask;
     scene.background=background;renderer.shadowMap.enabled=shadow;
     renderer.autoClear=auto;renderer.autoClearColor=color;renderer.autoClearDepth=depth;renderer.autoClearStencil=stencil;
    }
    renderer.autoClearDepth=false;
   }
   renderer.render(scene,camera);
  }finally{scene.onBeforeRender=before;renderer.autoClearDepth=depth;}
 }
 return {draw,begin(){active=false;},setEnabled(value){mode=value===true||value==='on'||value==='full'?'full':value==='cover'?'cover':'off';},get enabled(){return mode!=='off';},get mode(){return mode;},get active(){return active;},dispose(){for(const {release} of variants.values())release();}};
}
