import {SHADOW_LEVELS} from './forest-quality.js';
import {restoreBodyWeatherNodeFinish} from './body-weather.js';
import {localLighting,vehiclePCF,forestPCF} from './lighting-nodes.js';
import {createGlassController} from './racing-glass.js?v=finish2';
import {createVehicleEnvironment} from './vehicle-environment.js';
import * as T from 'three';
import {MeshPhysicalNodeMaterial} from 'three/webgpu';
import {attribute,materialReference,positionLocal,uv,vec2,vec3,select,smoothstep,mix} from 'three/tsl';

// Apply panel fill only to indirect base-layer lighting, as in the GLSL path.
class CarFinishNodeMaterial extends MeshPhysicalNodeMaterial {
 constructor(){super();this.panelFill=false;}
 setupLightingModel(builder){
  const model=localLighting(super.setupLightingModel(builder),!!this.clearcoatNode);
  if(this.panelFill){
   const indirect=model.indirect.bind(model);
   model.indirect=b=>{
    indirect(b);
    const fill=mix(.42,.85,smoothstep(-.46,.56,positionLocal.y));
    b.context.reflectedLight.indirectDiffuse.mulAssign(fill);
    b.context.reflectedLight.indirectSpecular.mulAssign(mix(.86,1,fill));
   };
  }
  return model;
 }
 customProgramCacheKey(){return super.customProgramCacheKey()+'|panel-fill:'+this.panelFill;}
}

function nodeFinish(material,finish,panelFill){
 material.panelFill=panelFill;
 if(finish!=='wheel'&&finish!=='body')return;
 const mapUV=materialReference('map.matrix','mat3').mul(vec3(uv(material.map.channel),1)).xy;
 const atlas=vec2(mapUV.x,mapUV.y.oneMinus()).mul(1024);
 const x=atlas.x,y=atlas.y;
 if(finish==='wheel'){
  const rim=x.greaterThan(680).and(y.greaterThan(935));
  material.roughnessNode=select(rim,.17,.87);
  material.metalnessNode=select(rim,.94,0);
 }else{
  const paint=y.greaterThan(396).and(x.greaterThan(85));
  const trim=y.greaterThan(329).and(y.lessThan(391)).and(x.lessThan(835))
   .or(x.greaterThan(841).and(y.lessThan(153)));
  const lens=x.greaterThan(678).and(x.lessThan(841)).and(y.lessThan(150));
  material.roughnessNode=select(paint,.21,select(trim,.13,select(lens,.12,.78)));
  material.metalnessNode=select(trim,.96,select(paint,.07,0));
  material.clearcoatNode=select(paint,materialReference('clearcoat','float'),0);
 }
}


// A shared, static dusk environment. Narrow, bright horizon bands survive the
// roughness prefilter on polished trim, without six live cubemap renders.
function duskReflections(){
 const w=512,h=256,data=new Uint16Array(w*h*4);
 const half=T.DataUtils.toHalfFloat;
 for(let x=0;x<w;x++){
  const angle=(x/w-.5)*Math.PI*2;
  const horizon=.046+.036*Math.sin(angle*7)+.018*Math.cos(angle*21)+.012*Math.sin(angle*61);
  const gold=Math.pow(Math.max(0,Math.cos(angle-.6)),12);
  const blue=Math.pow(Math.max(0,Math.cos(angle+1.6)),9);
  for(let y=0;y<h;y++){
   const altitude=(y/h-.5)*Math.PI;
   const sky=Math.exp(-Math.abs(altitude-.28)*1.8);
   const band=Math.exp(-Math.pow((altitude-.22)/.17,2));
   const strip=Math.exp(-Math.pow((altitude-.35)/.035,2));
   const warm=gold*(band*1.1+strip*4),cool=blue*(band*1.8+strip*5);
   const visible=altitude>horizon?1:.05;
   const k=(y*w+x)*4;
   data[k]=half(.016+visible*(sky*.18+band*.32+warm+cool*.52));
   data[k+1]=half(.014+visible*(sky*.24+band*.29+warm*.54+cool*.76));
   data[k+2]=half(.022+visible*(sky*.45+band*.26+warm*.22+cool));
   data[k+3]=half(1);
  }
 }
 const map=new T.DataTexture(data,w,h,T.RGBAFormat,T.HalfFloatType);
 map.mapping=T.EquirectangularReflectionMapping;
 map.minFilter=map.magFilter=T.LinearFilter;
 map.needsUpdate=true;
 return map;
}

// The original Impala uses a single Civil atlas across paint, rubber, lenses,
// trim and interior. Keep the lamp shader and the individual rival tints.
const civilFinish=`
 vec2 atlas=vec2(vMapUv.x,1.-vMapUv.y)*1024.;
 float coat=0.;
 metalnessFactor=0.;
 if(atlas.y>396.&&atlas.x>85.){
  roughnessFactor=.21;
  metalnessFactor=.07;
  coat=1.;
 }else if((atlas.y>329.&&atlas.y<391.&&atlas.x<835.)||
          (atlas.x>841.&&atlas.y<153.)){
  roughnessFactor=.13;
  metalnessFactor=.96;
 }else if(atlas.x>678.&&atlas.x<841.&&atlas.y<150.){
  roughnessFactor=.12;
 }else{
  roughnessFactor=.78;
 }
`;
const wheelFinish=`
 vec2 atlas=vec2(vMapUv.x,1.-vMapUv.y)*1024.;
 bool rim=atlas.x>680.&&atlas.y>935.;
 roughnessFactor=rim?.17:.87;
 metalnessFactor=rim?.94:0.;
`;

let lacquerNormal=null;
function lacquerTexture(){
 if(lacquerNormal)return lacquerNormal;
 const size=64,bytes=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const a=x*Math.PI*2/size,b=y*Math.PI*2/size;
  const nx=.055*Math.sin(a*7+b*3)+.035*Math.sin(b*11-a*5),ny=.055*Math.cos(b*7-a*3)+.035*Math.sin(a*11+b*5),nz=Math.sqrt(1-nx*nx-ny*ny),k=(y*size+x)*4;
  bytes.set([Math.round((nx*.5+.5)*255),Math.round((ny*.5+.5)*255),Math.round((nz*.5+.5)*255),255],k);
 }
 lacquerNormal=new T.DataTexture(bytes,size,size);lacquerNormal.name='Shared clearcoat micro normal';lacquerNormal.wrapS=lacquerNormal.wrapT=T.RepeatWrapping;lacquerNormal.repeat.set(12,12);lacquerNormal.minFilter=T.LinearMipmapLinearFilter;lacquerNormal.magFilter=T.LinearFilter;lacquerNormal.generateMipmaps=true;lacquerNormal.needsUpdate=true;
 return lacquerNormal;
}

export function upgradeFinish(base,meshName,environment){
 if(!base.isMeshStandardMaterial)return base;
 const physical=base.isNodeMaterial?new CarFinishNodeMaterial().copy(base):new T.MeshPhysicalMaterial();
 if(base.userData.probeScars)physical.userData.probeScars=base.userData.probeScars;
 if(!base.isNodeMaterial){
  T.MeshStandardMaterial.prototype.copy.call(physical,base);
  physical.defines.PHYSICAL='';
 }
 physical.envMap=environment;
 const wheel=/wheel|tyre|tire/i.test(meshName)&&!/steer/i.test(meshName);
 const civil=base.name.startsWith('Impala Civil /')&&!!base.map;
 const imported=base.name.startsWith('Original FBX /');
 physical.envMapIntensity=imported?1.35:wheel?1.15:1.8;
 const name=meshName+' '+base.name;
 const trim=/interior|seat|trim|rubber|bottom|suspension|inner|steer|column|numberplate|plastic|grille|frame|carpet|leather|wood|carbon|dashboard/i.test(name);
 const metal=/badge|caliper|chrome|rim|metal/i.test(base.name)||/caliper/i.test(meshName);
 const lens=/head[_-]?light|tail[_-]?light|brakelight|blinker|reverse/i.test(meshName);
 const paint=!wheel&&!base.transparent&&!trim&&!metal&&!lens;
 physical.clearcoat=paint?1:lens?.55:0;
 physical.clearcoatRoughness=paint?.055:.10;
 physical.ior=1.52;physical.specularIntensity=1;
 if(paint&&!imported&&base.map){physical.clearcoatNormalMap=lacquerTexture();physical.clearcoatNormalScale.set(.35,.35);}
 physical.roughness=base.transparent?.09:metal?.15:wheel?.72:lens?.12:paint?.22:.75;
 physical.metalness=base.transparent?.0:metal?.94:paint?.07:0;
 // Three multiplies the sampled data by the scalar, including metalness.
 if(physical.roughnessMap)physical.roughness=1;
 if(physical.metalnessMap)physical.metalness=1;
 if(base.transparent){
  // An imported lens/window may have its own tint, opacity and PBR maps.
  // Never repaint red/orange lamps or replace their authored alpha with gray.
  physical.color.copy(base.color);physical.opacity=base.opacity;
  physical.roughness=base.roughnessMap?1:base.roughness;
  physical.metalness=base.metalnessMap?1:base.metalness;
  physical.clearcoat=base.name==='Original FBX glass'?1:.45;
  physical.clearcoatRoughness=.035;physical.depthWrite=base.depthWrite;
  physical.side=base.side;
 }

 const finish=civil?(wheel?'wheel':paint?'body':'interior'):'generic';
 if(base.isNodeMaterial){
  nodeFinish(physical,finish,paint&&!imported);
  restoreBodyWeatherNodeFinish(base,physical);
  return physical;
 }
 physical.customProgramCacheKey=()=>base.customProgramCacheKey()+'|finish-'+finish;
 physical.onBeforeCompile=function(shader,renderer){
  base.onBeforeCompile.call(this,shader,renderer);
  if(finish==='wheel'||finish==='body'){
   const chunk='#include <metalnessmap_fragment>';
   shader.fragmentShader=shader.fragmentShader.replace(chunk,chunk+'\n'+(wheel?wheelFinish:civilFinish));
   if(!wheel)shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',
    '#include <lights_physical_fragment>\nmaterial.clearcoat*=coat;');
  }
  // Restrict ambient fill under the body and inside the lower door recesses.
  // Local coordinates keep the shading attached to the chassis on hills.
  if(paint&&!imported){
   shader.vertexShader='varying float panelHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\npanelHeight=position.y;');
   shader.fragmentShader='varying float panelHeight;\n'+shader.fragmentShader.replace('#include <aomap_fragment>',`
    #include <aomap_fragment>
    float fill=mix(.42,.85,smoothstep(-.46,.56,panelHeight));
    reflectedLight.indirectDiffuse*=fill;
    reflectedLight.indirectSpecular*=mix(.86,1.,fill);
   `);
  }
 };
 return physical;
}

export function createVehicleLighting(renderer,scene,keyLight,sceneEnvironment=null){
 const shadow=keyLight.shadow,cam=shadow.camera;
 const webgpu=renderer.isWebGPURenderer===true;
 const direction=keyLight.position.clone();
 const basis=direction.clone().normalize(),right=new T.Vector3().crossVectors(new T.Vector3(0,1,0),basis).normalize(),up=new T.Vector3().crossVectors(basis,right),snapped=new T.Vector3();
 let mode='original',environment=sceneEnvironment,roots=[],worldShadow='off',shadowResolution='auto';
 let shadowRate=0,shadowElapsed=0,shadowUpdates=0;
 const shadowPoses=new Map();
 const variants=new WeakMap();
 let transition=null;transition=createVehicleEnvironment(renderer,sceneEnvironment,next=>{environment=next;if(transition)bindEnvironmentMaterials();});
 environment=transition.texture??environment;
 const getEnvironment=()=>{if(!environment){transition.set(duskReflections());environment=transition.texture;}return environment;};
 const glass=createGlassController(webgpu,getEnvironment);
 function bindEnvironmentMaterials(){
  const live=new Set();for(const root of roots)root.traverse(o=>{if(!o.isMesh)return;const pair=variants.get(o);for(const mat of [o.material,pair?.enhanced].flat(2)){if(mat?.envMap){live.add(mat);transition.bind(mat);}}});transition.retain(live);
 }
 scene.add(keyLight.target);
 if(webgpu)shadow.filterNode=scene.userData.forestMap?forestPCF:vehiclePCF;
 shadow.autoUpdate=false;
 shadow.mapSize.set(1024,1024);
 shadow.bias=-.00032;shadow.normalBias=.023;shadow.intensity=.93;
 Object.assign(cam,{left:-11,right:11,top:11,bottom:-11,near:1,far:65});
 cam.updateProjectionMatrix();
 cam.layers.set(1); // Same car-only layer used by SceneAA.
 const wheelFinishes=new WeakMap();
 function apply(){
  if(mode!=='original')getEnvironment();
  for(const root of roots)root.traverse(o=>{
   if(!o.isMesh||!o.castShadow)return;
   let pair=variants.get(o);
   if(!pair){pair={original:o.material};variants.set(o,pair);}
   if(mode==='original'){o.material=pair.original;return;}
   if(!pair.enhanced){
    const upgrade=m=>{
     if(o.userData.batchRivalWheel&&wheelFinishes.has(m))return wheelFinishes.get(m);
     const n=upgradeFinish(m,o.name,environment);
     n.shadowSide=T.DoubleSide;
     if(o.userData.batchRivalWheel&&!o.geometry.hasAttribute('bakedAO'))wheelFinishes.set(m,n);
     if(n===m||!o.geometry.hasAttribute('bakedAO')||n.transparent)return n;
     if(n.isNodeMaterial){
      // r188 WebGPU supports scalar float32 attributes, but not scalar unorm8.
      // Expand once per shared geometry. Keep the compact cache and WebGL stream.
      const ao=o.geometry.getAttribute('bakedAO');
      if(ao.normalized&&ao.array instanceof Uint8Array){
       o.geometry.setAttribute('bakedAO',new T.BufferAttribute(Float32Array.from(ao.array,x=>x/255),1));
      }
      n.aoNode=attribute('bakedAO','float');
     }
     else{const base=n.onBeforeCompile,key=n.customProgramCacheKey.bind(n);n.customProgramCacheKey=()=>key()+'|bakedAO';n.onBeforeCompile=function(sh,r){base.call(this,sh,r);sh.vertexShader='attribute float bakedAO; varying float vBakedAO;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvBakedAO=bakedAO;');sh.fragmentShader='varying float vBakedAO;\n'+sh.fragmentShader.replace('#include <aomap_fragment>','#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=vBakedAO; reflectedLight.indirectSpecular*=mix(.65,1.,vBakedAO);');};}
     return n;
    };
    pair.enhanced=Array.isArray(pair.original)?pair.original.map(upgrade):upgrade(pair.original);
   }
   o.material=pair.enhanced;
   if(scene.userData.valeBake)for(const m of [o.material].flat())scene.userData.valeBake.bind(m,'vehicle');
  });
 }
 function setMode(next){
  if(!['original','pbr','shadows'].includes(next))throw new RangeError('Unknown lighting mode');
  // Legacy PBR selection now enables the complete lighting package.
  mode=next==='pbr'?'shadows':next;
  apply();bindEnvironmentMaterials();
  configureShadow();
 }
 function configureShadow(){
  const cfg=SHADOW_LEVELS[worldShadow],world=cfg.size>0,enabled=shadowResolution!=='off'&&(world||mode==='shadows');
  const size=shadowResolution==='auto'||shadowResolution==='off'?(world?cfg.size:1024):Number(shadowResolution),r=world?cfg.range:11;
  renderer.shadowMap.enabled=keyLight.castShadow=enabled;
  if(enabled)renderer.shadowMap.needsUpdate=true;
  if(enabled){
   renderer.shadowMap.type=T.PCFShadowMap;
   if(shadow.mapSize.x!==size){
    if(!webgpu){shadow.map?.dispose();shadow.map=null;}shadow.mapSize.set(size,size);
   }
   if(!webgpu&&!shadow.map){
    const depthTexture=new T.DepthTexture(size,size,T.UnsignedIntType);
    depthTexture.compareFunction=T.LessEqualCompare;
    depthTexture.minFilter=depthTexture.magFilter=T.LinearFilter;
    shadow.map=new T.WebGLRenderTarget(size,size,{depthTexture,format:T.RedFormat,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
   }
   cam.layers.mask=(mode==='shadows'?2:0)|(world?17:0);
   Object.assign(cam,{left:-r,right:r,top:r,bottom:-r,near:1,far:world?200:65});
   cam.updateProjectionMatrix();// Scale normal bias with shadow texel size, instead of using a small
   // fixed bias that creates acne on sloping terrain/cutout foliage.
   shadow.normalBias=world?Math.max(.064,2*r/size*1.12):Math.max(.023,2*r/size*.8);
   shadow.bias=world?-.00046:-.00032;shadow.radius=world?1.55:T.MathUtils.clamp(size/512,1.4,2.5);shadow.intensity=world?.96:.93;
   shadow.needsUpdate=true;
  }else{
   if(!webgpu&&shadow.map){shadow.map.dispose();shadow.map=null;}
   shadow.needsUpdate=false;keyLight.position.copy(direction);keyLight.target.position.set(0,0,0);
  }
 }
 function setShadowResolution(next){
  if(!['auto','off','256','512','1024','2048','4096'].includes(next)||next===shadowResolution)return;
  shadowResolution=next;configureShadow();
 }
 function setShadowRate(value){
  const next=[30,60].includes(Number(value))?Number(value):0;
  if(next===shadowRate)return;
  shadowRate=next;shadowElapsed=0;shadowPoses.clear();shadow.needsUpdate=true;
 }
 function setWorldShadow(next){if(!SHADOW_LEVELS[next]||next===worldShadow)return;worldShadow=next;configureShadow();}
 function setSunDirection(next){
  if(basis.distanceToSquared(next)<1e-8)return;
  direction.copy(next).multiplyScalar(100);basis.copy(next).normalize();right.crossVectors(new T.Vector3(0,1,0),basis).normalize();up.crossVectors(basis,right).normalize();
  shadowPoses.clear();shadow.needsUpdate=true;
  if(!keyLight.castShadow){keyLight.position.copy(direction);keyLight.target.position.set(0,0,0);}
 }
 function setEnvironment(next){
  if(!next)return;transition.set(next);
 }

 function update(dt=0){
  transition.update(dt);
  if(!keyLight.castShadow||!roots.length)return;
  if(renderer.renderProbe?.noShadows)return;
  if(shadowRate){
   shadowElapsed+=Math.max(0,dt);
   const texel=2*(worldShadow==='off'?11:SHADOW_LEVELS[worldShadow].range)/shadow.mapSize.x;
   const threshold=Math.max(.10,texel*3),rotationLimit=Math.cos(.02);
   // Refresh immediately when a caster enters/leaves or moves enough to
   // cross several shadow texels. Keep light matrices with the cached map.
   const moved=roots.some(root=>{
    const last=shadowPoses.get(root);
    return !last||root.visible!==last.visible||root.visible&&(root.position.distanceToSquared(last.position)>threshold*threshold||Math.abs(root.quaternion.dot(last.rotation))<rotationLimit);
   });
   if(!shadow.needsUpdate&&!moved&&shadowElapsed<1/shadowRate)return;
   shadowElapsed=0;
   for(const root of roots){
    let last=shadowPoses.get(root);if(!last){last={position:new T.Vector3(),rotation:new T.Quaternion()};shadowPoses.set(root,last);}
    last.position.copy(root.position);last.rotation.copy(root.quaternion);last.visible=root.visible;
   }
  }
  // In r188 both backends use shadow.camera.layers when a non-default
  // layer is set. The first draw can update all car casters even in split AA.
  const centre=roots[0].position;
  snapped.copy(centre);
  if(worldShadow!=='off'){const texel=2*SHADOW_LEVELS[worldShadow].range/shadow.mapSize.x;for(const axis of [right,up]){const n=snapped.dot(axis);snapped.addScaledVector(axis,Math.round(n/texel)*texel-n);}}
  keyLight.target.position.copy(snapped);
  keyLight.position.copy(direction).setLength(worldShadow==='off'?32:100).add(snapped);
  shadow.needsUpdate=true;shadowUpdates++;
 }
 function releaseModel(parts){
  const textures=new Set();
  for(const node of [parts.body,...parts.wheels])node.traverse(mesh=>{
   if(!mesh.isMesh)return;
   const pair=variants.get(mesh);
   for(const material of [pair?.original||mesh.material,pair?.enhanced].flat()){
    if(!material)continue;
    for(const slot of ['map','normalMap','bumpMap','roughnessMap','metalnessMap','emissiveMap','alphaMap','aoMap'])textures.add(material[slot]);
    transition.release(material);material.dispose();
   }
   variants.delete(mesh);
   if(!parts.shared)mesh.geometry.dispose();
  });
  // The starting Impala's geometry and atlas are still used by the rivals.
  if(!parts.shared)for(const texture of textures)texture?.dispose();
 }
 return {setMode,setWorldShadow,setShadowResolution,setShadowRate,setSunDirection,get shadowResolution(){return shadowResolution;},get shadowRate(){return shadowRate;},get shadowUpdates(){return shadowUpdates;},setEnvironment,update,releaseModel,setGlass(settings){glass.set(settings);bindEnvironmentMaterials();},setVehicles(list){roots=list;shadowPoses.clear();shadow.needsUpdate=true;apply();glass.setRoots(list);bindEnvironmentMaterials();},get reflectionTransition(){return transition.stats;},get mode(){return mode;}};
}
