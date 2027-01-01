import {createForestEnvironment,setForestHeightFog} from './forest-environment.js';
import {decorateVegetation} from './forest-vegetation.js?v=cross2';
import {buildForestModels} from './forest-assets.js?v=cross1';
import {createForestTreeBatches} from './forest-lod.js?v=cross1';
import {createForestTerrain,createForestSky,terrainQualityState} from './forest-material.js?v=gpu2';
import {retireRenderObject} from './render-retirement.js';
import {terrainNodeMaterial} from './terrain-node-material.js?v=drive3';
import {RetroLambertNodeMaterial,retroStandardNodeMaterial} from './retro-node-materials.js?v=wg1';
import {createTerrainLOD} from './terrain-lod.js?v=gpu2';
import {QuadMesh,MeshLambertNodeMaterial,MeshStandardNodeMaterial} from 'three/webgpu';
import {cloudFieldNodeMaterial,skyNodeMaterial} from './sky-materials.js?v=drive2';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {TILE,SEG,seeded,tileData} from './rural-data.js?v=northwood32';
export {makeTrack} from './rural-data.js?v=northwood32';
import * as T from 'three';
import {createRoadPhysics} from './road-physics.js?v=rain2';
import {pixelMaterial,setClean} from './world-shaders.js?v=native1';
import {grassCardSize,grassCards,grassBlades,grassPlacementRows} from './vale-grass.js?v=grass2';
import {valeDebrisLists} from './vale-debris.js?v=gpu2';
import {buildValeRoad} from './vale-road-mesh.js';
import {installValeRoad,valeRoadRelief,createValeRutField,applyValeRut,restoreValeRuts,flushValeRuts,VALE_RUT_TILE} from './vale-road-relief.js?v=gpu2';
import {prepareValeGeometry} from './vale-geometry.js?v=cross1';
import {createStaticMultiDraw} from './static-multidraw.js?v=gpu2';
import {createValeVisibility} from './vale-visibility.js?v=gpu2';
import {createSceneryBatches} from './scenery-batches.js?v=cross1';
import {createCrossBillboardBaker} from './cross-billboards.js?v=cross2';
import {meshData,images} from './assets/rural-environment-v1.js';

const TAU=Math.PI*2;
function loadTexture(key){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const t=new T.Texture(image);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.NearestFilter;t.minFilter=T.LinearMipmapLinearFilter;t.anisotropy=4;t.needsUpdate=true;resolve(t);};image.onerror=()=>reject(Error('Missing rural asset '+key));image.src='data:image/webp;base64,'+images[key];});}
export async function loadRuralAssets(){const entries=await Promise.all(Object.keys(images).map(async k=>[k,await loadTexture(k)]));return Object.fromEntries(entries);}
function terrainMaterial(tex,material,weather){
 const m=material(0xffffff,{map:tex.ShortForestGrass});
 const prev=m.onBeforeCompile,key=m.customProgramCacheKey?.();
 const skyWetMap={value:tex.ShortForestGrass},skyWetEnabled={value:0};
 m.userData.setSkyReflection=map=>{skyWetMap.value=map??tex.ShortForestGrass;skyWetEnabled.value=map?1:0;};
 m.onBeforeCompile=function(s,r){prev.call(this,s,r);
  Object.assign(s.uniforms,{nsCover:{get value(){return weather.cover;}},nsEarth:{value:tex.DryGround},nsGravel:{value:tex.Gravel},nsWild:{value:tex.WildForestGrass},nsSoil:{value:tex.WildGround},nsSkyWet:skyWetMap,nsSkyWetEnabled:skyWetEnabled});
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 surfaceBlend;varying vec3 vSurfaceBlend;varying vec3 nsGround;').replace('#include <begin_vertex>','#include <begin_vertex>\nvSurfaceBlend=surfaceBlend;nsGround=(modelMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vSurfaceBlend;varying vec3 nsGround;uniform float nsCover;uniform sampler2D nsEarth,nsGravel,nsWild,nsSoil,nsSkyWet;uniform float nsSkyWetEnabled;').replace('#include <map_fragment>',`
   // Derivatives must be taken before the non-uniform surface branches.
   vec2 dx=dFdx(vMapUv),dy=dFdy(vMapUv);
   vec4 ground=vec4(0.),road=vec4(0.);
   if(vSurfaceBlend.r<1.){
    // Large patches have a constant weight. Keep the explicit gradients
    // above both branches so neighboring pixels can choose different paths.
    if(vSurfaceBlend.b<1.)ground=textureGrad(map,vMapUv,dx,dy);
    if(vSurfaceBlend.b>0.){
     vec4 wild=textureGrad(nsWild,vMapUv*.79,dx*.79,dy*.79);
     vec4 soil=textureGrad(nsSoil,vMapUv*.87,dx*.87,dy*.87);
     ground=mix(ground,mix(wild,soil,.42),vSurfaceBlend.b);
    }
    float macro=.86+.14*sin(vMapUv.x*.38+vMapUv.y*.21)*sin(vMapUv.y*.29-vMapUv.x*.18);
    ground.rgb*=vec3(.88,.81,.65)*macro;
   }
   if(vSurfaceBlend.r>0.){
    vec4 dirt=textureGrad(nsEarth,vMapUv*1.12,dx*1.12,dy*1.12);
    vec4 gravel=textureGrad(nsGravel,vMapUv*1.25,dx*1.25,dy*1.25);
    road=mix(dirt,gravel,vSurfaceBlend.g*.65);
    road.rgb*=vec3(.96,.88,.76);
   }
   diffuseColor*=mix(ground,road,vSurfaceBlend.r);
   if(nsCover<0.){
    vec3 snow=vec3(.75,.83,.94)*(.71+diffuseColor.g*.45-vSurfaceBlend.r*.13);
    diffuseColor.rgb=mix(diffuseColor.rgb,snow,sqrt(-nsCover)*.94);
   }else if(nsCover>0.){
    float x=nsGround.x,z=nsGround.z;
    float basin=sin(.91*x+.38*z)+sin(.61*z-.47*x)+.38*sin(2.07*x-.82*z);
    float pool=smoothstep(0.,.22,basin-1.82+nsCover*.93)*vSurfaceBlend.r;
    float grazing=1.-abs(normalize(cameraPosition-nsGround).y);
    diffuseColor.rgb*=1.-.33*nsCover;
    float ripple=.91+.09*sin(47.*z+sin(7.*x)+.6*sin(8.*z));
    vec3 sky=(vec3(.027,.031,.047)+vec3(.25,.18,.23)*pow(grazing,4.))*ripple;
    if(nsSkyWetEnabled>.5&&pool>.001){
     vec3 ray=reflect(normalize(nsGround-cameraPosition),vec3(0.,1.,0.));
     vec2 skyUv=vec2(atan(ray.z,ray.x)/6.2831853+.5,asin(clamp(ray.y,-1.,1.))/3.14159265+.5);
     sky=textureLod(nsSkyWet,skyUv,0.).rgb*ripple*(.15+.65*pow(grazing,4.));
    }
    diffuseColor.rgb=mix(diffuseColor.rgb,sky,.74*pool);
   }
  `);
 };
 m.customProgramCacheKey=()=>String(key)+'|rural-ground-v1';return m;
}
function makeMeshParts(data,tex,material){
 return data.map(p=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p.p,3));g.setAttribute('normal',new T.Float32BufferAttribute(p.n,3));g.setAttribute('uv',new T.Float32BufferAttribute(p.uv,2));g.computeBoundingSphere();return {g,m:material(0xffffff,{map:tex[p.texture],side:p.cutout?T.DoubleSide:T.FrontSide,alphaTest:p.cutout?.42:0,emissive:p.cutout?0xffffff:0x000000,emissiveMap:p.cutout?tex[p.texture]:null,emissiveIntensity:p.cutout?.11:0})};});
}
// Actual source grass/flower cutouts on crossed cards, not solid triangular blades.
function plantGeometry(width,height,planes=3){const {positions,uv,indices}=grassCards(width,height,planes);const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g;}
function sky(scene,nodeMaterials=false){
 // The noise field is stationary. Store it in linear space once per context.
 const hash=` float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}`;
 const Target=nodeMaterials?T.RenderTarget:T.WebGLRenderTarget;
 const clouds=new Target(1024,512,{depthBuffer:false});
 let ready=false;
 function prepareSky(renderer){
  if(ready)return;
  const quad=nodeMaterials?new QuadMesh(cloudFieldNodeMaterial()):new FullScreenQuad(new T.ShaderMaterial({
   depthTest:false,depthWrite:false,toneMapped:false,
   vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
   fragmentShader:`varying vec2 vUv;
    ${hash}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
 float fb(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=mat2(1.6,-1.2,1.2,1.6)*p;a*=.5;}return v;}
    void main(){gl_FragColor=vec4(fb(vUv*vec2(17.,29.)),fb(vUv*vec2(45.,73.)),0.,1.);}`
  }));
  const target=renderer.getRenderTarget();
  renderer.setRenderTarget(clouds);
  quad.render(renderer);
  renderer.setRenderTarget(target);
  quad.material.dispose();
  if(!nodeMaterials)quad.dispose();
  ready=true;
  if(!nodeMaterials)renderer.domElement.addEventListener('webglcontextrestored',()=>{ready=false;},{once:true});
 }
 const geo=new T.SphereGeometry(720,48,32),mat=nodeMaterials?skyNodeMaterial(clouds.texture):new T.ShaderMaterial({uniforms:{clouds:{value:clouds.texture},probeSky:{value:false}},side:T.BackSide,depthWrite:false,depthTest:true,toneMapped:false,vertexShader:'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:`
 varying vec3 dir;
 uniform sampler2D clouds;
 uniform bool probeSky;
 ${hash}
 void main(){vec3 d=normalize(dir);float h=max(0.,d.y);vec2 uv=vec2(atan(d.z,d.x)/6.283185+.5,asin(clamp(d.y,-1.,1.))/3.14159+.5);
 vec3 c=mix(vec3(.12,.068,.095),vec3(.012,.023,.066),smoothstep(0.,.66,h));
 float horizon=exp(-h*8.);c+=vec3(.11,.037,.023)*horizon*(.55+.45*sin(uv.x*6.28+.5));
 vec2 field=texture2D(clouds,uv).rg;float cloud=field.r;float t=(d.y-.37-.22*sin(uv.x*6.28+1.2))/.15;float band=exp(-t*t);float neb=field.g;
 c+=vec3(.075,.085,.15)*band*pow(neb,2.)*1.25;
 float mask=smoothstep(.43,.69,cloud)*smoothstep(.015,.20,h)*(1.-smoothstep(.42,.78,h));c=mix(c,vec3(.13,.075,.123)*(.6+.65*neb),mask*.62);
 vec2 grid=uv*vec2(910.,455.);vec2 cell=floor(grid),q=fract(grid)-.5;float r=hash(cell);float star=(1.-smoothstep(.055,.32,length(q)))*step(.989,r)*smoothstep(.025,.20,h)*(1.-mask*.85);c+=star*mix(vec3(.65,.82,1.),vec3(1.,.80,.55),hash(cell+5.))* .85;
 vec3 moonDir=normalize(vec3(-.25,.25,1.));float md=length(d-moonDir);float moon=1.-smoothstep(.027,.030,md);float cut=1.-smoothstep(.027,.030,length(d-normalize(moonDir+vec3(.012,.004,.003))));float cres=moon*(1.-cut);c+=vec3(.27,.29,.34)*exp(-md*18.)+cres*vec3(1.6,1.3,1.02);
 // The visible night sky is display graded. Restore sky/treeline
 // contrast in the linear lighting probe before the roughness prefilter.
 if(probeSky){
  c*=1.6+smoothstep(.43,.64,cloud)*6.+3.*exp(-md*5.);
  float rim=1.-smoothstep(.0,.075,abs(d.y-.31-.08*d.x-.12*(neb-.5)));
  c+=vec3(.78,.89,1.)*rim*smoothstep(.35,.64,cloud);
 }
 c=mix(c,vec3(.024,.022,.035),smoothstep(.04,.20,-d.y));gl_FragColor=vec4(c,1.);
 }`});
 const mesh=new T.Mesh(geo,mat);mesh.frustumCulled=false;
 // Draw the procedural sky after opaque geometry so hidden pixels fail depth.
 mesh.renderOrder=100;scene.add(mesh);return {mesh,prepareSky,probeSky:mat.uniforms.probeSky};
}

export function buildDistrict(scene,world,track,tex,nodeMaterials=false,forestAsset=null,{asyncStartup=false}={}){
 const forest=track.fixed||track.mapId==='forest';
 const cross=track.crossBillboards??{},baker=createCrossBillboardBaker(tex,nodeMaterials,cross);
 const debris=forestAsset?.debris??[];
 scene.userData.forestMap=forest;
 if(forest)scene.userData.forestSurface={get wet(){return track.weather.cover>.035;},mask(v){terrainQuality.ssrMask=v?1:0;}};
 if(forest&&!forestAsset)throw Error('Missing Pinevale assets');
 const models=forest?buildForestModels(forestAsset,nodeMaterials,cross.rocks):null;
 if(forest&&cross.trees)for(const [i,levels] of models.trees.entries()){
  const part=baker.capture(levels[0],'tree-'+i,{crown:true,background:0x53634f});
  levels[3]=[part];models.materials.push(part.m);
 }
 if(forest&&cross.rocks){
  models.rocks=models.rocks.map((parts,i)=>[baker.capture(parts,'rock-'+i,{background:0x777771})]);
  models.rockProxies=models.rocks;models.materials.push(...models.rocks.flat().map(p=>p.m));
 }
 const forestTrees=forest?createForestTreeBatches(scene,models.trees,forestAsset.mobile,track,nodeMaterials):null;
 const grassStyle=track.grassStyle??(tex.photoGrass0?'photo':'original');
 let grassDistance=forest?Number(track.initialGraphics?.grassDistance??(forestAsset.mobile?95:145)):175;
 if(forest){models.state.grassDistance=grassDistance;models.state.fernDistance=Math.min(grassDistance,forestAsset.mobile?32:55);if(track.fixed){forestTrees.setTrees({distance:Number(track.initialGraphics?.treeDistance??(forestAsset.mobile?145:210)),lod:Number(track.initialGraphics?.treeLOD??(forestAsset.mobile?25:35)),mode:track.initialGraphics?.treeMode??'adaptive'});models.state.treeDistance=forestTrees.treeSettings.distance;models.state.billboardDistance=models.state.treeDistance+40;}}
 const terrainQuality=terrainQualityState();let northQuality=null;
 // All streamed chunks share this small, fixed material set.
 const worldMaterials=[];
 function sceneryMaterial(color,options){
  const m=forest?(nodeMaterials?new MeshLambertNodeMaterial({color,...options}):new T.MeshLambertMaterial({color,...options})):nodeMaterials?new RetroLambertNodeMaterial({color,...options})
   :pixelMaterial(new T.MeshLambertMaterial({color,...options}),.17);
  worldMaterials.push(m);
  return m;
 }
 function setWorldStyle(style){
  if(!forest)for(const m of worldMaterials)setClean(m,style===0);
  const mag=style===0?T.LinearFilter:T.NearestFilter;
  for(const map of Object.values(tex))if(!map.name?.startsWith('forest/')&&map.magFilter!==mag){
   map.magFilter=mag;map.needsUpdate=true;
  }
 }
 const groundMat=forest?createForestTerrain(forestAsset.textures,track.weather,nodeMaterials,forestAsset.mobile,terrainQuality):nodeMaterials?terrainNodeMaterial(tex,track.weather):terrainMaterial(tex,sceneryMaterial,track.weather);
 if(nodeMaterials&&!forest)worldMaterials.push(groundMat);
 const Standard=nodeMaterials?retroStandardNodeMaterial:(p)=>new T.MeshStandardMaterial(p);
 const scenery=createSceneryBatches(scene,forest?track:null,nodeMaterials),multiDraw=createStaticMultiDraw(scene);
 const visibility=track.fixed?createValeVisibility():null;
 let markers=[];
 // Three updates camera matrices before this hook, including in review mode.
 const eye=new T.Vector3(),lastView=new T.Matrix4(),lastProjection=new T.Matrix4();let cullFrame=-1,renderSerial=0;
 function beginRenderFrame(){renderSerial++;stats.sceneryMs=stats.treesMs=stats.terrainMs=stats.cullMs=stats.terrainUploadBytes=stats.rutUploadBytes=0;}
 scene.onBeforeRender=(_renderer,_scene,camera)=>{
  if(!camera.layers.isEnabled(0)||camera.layers.isEnabled(4)||camera===sun.shadow.camera)return;
  // Reuse culling across passes of one game frame only when camera and both
  // matrices are identical (cube cameras and jittered projections differ).
  const frame=renderSerial||_renderer.info.render.frame;
  if(cullFrame===frame&&lastView.equals(camera.matrixWorld)&&lastProjection.elements.every((v,i)=>i===8||i===9||Math.abs(v-camera.projectionMatrix.elements[i])<1e-6))return;
  const cullStart=performance.now();cullFrame=frame;lastView.copy(camera.matrixWorld);lastProjection.copy(camera.projectionMatrix);
  const profile=_renderer.renderProbe?.enabled;
  const anchors=Array.from(activePositions());
  visibility?.begin(camera,chunks,chunkRevision);
  const frustum=scenery.update(camera,anchors,visibility);
  const sceneryEnd=profile?performance.now():0;
  forestTrees?.update(camera,frustum,anchors,visibility);
  for(const {group,box} of markers)group.visible=frustum.intersectsBox(box)&&!visibility?.hidden(box);
  multiDraw.update(_renderer);
  eye.setFromMatrixPosition(camera.matrixWorld);
  const treesEnd=profile?performance.now():0;
  let terrainBytes=0,rutBytes=0;
  for(const chunk of chunks.values()){
   terrainBytes+=chunk.updateTerrain(frustum,eye,visibility)||0;
   if(chunk.ground.visible)rutBytes+=flushValeRuts(chunk.terrain);
  }
  if(profile){
   stats.sceneryMs+=sceneryEnd-cullStart;
   stats.treesMs+=treesEnd-sceneryEnd;
   stats.terrainMs+=performance.now()-treesEnd;
  }
  stats.terrainUploadBytes=(stats.terrainUploadBytes??0)+terrainBytes;stats.rutUploadBytes=(stats.rutUploadBytes??0)+rutBytes;stats.cullMs=(stats.cullMs??0)+performance.now()-cullStart;
 };
 const trees=forest?models.trees:['PSX_Tree1','PSX_Tree2','PSX_Tree3','PSX_Tree4'].map((k,i)=>{
  const parts=makeMeshParts(meshData[k],tex,sceneryMaterial);
  return cross.trees?[baker.capture(parts,'tree-'+i,{crown:true,background:0x53634f})]:parts;
 });
 // Keep the original close-up material; distant cutouts retain alpha, UVs and fog.
 if(!forest)for(const parts of trees)for(const part of parts){
  if(cross.trees){part.tree={crown:true,far:false,fixed:true};continue;}
  const m=part.m,crown=m.alphaTest>0;
  part.tree={crown,far:false};
  const cheap=new T.MeshBasicMaterial({map:m.map,color:new T.Color().setRGB(.60,.65,.76),side:m.side,alphaTest:m.alphaTest,fog:true});
  part.far={g:part.g,m:cheap,tree:{crown,far:true}};
 }
 let rock=forest?models.rocks:makeMeshParts(meshData.PSX_Rock,tex,sceneryMaterial);
 if(!forest&&cross.rocks)rock=[baker.capture(rock,'rock-0',{background:0x777771})];
 const log=forest?[]:makeMeshParts(meshData.PSX_Treetrunk,tex,sceneryMaterial);
 if(forest)for(const [i,parts] of rock.entries())for(const [j,p] of parts.entries()){
  p.maxDistance=forestAsset.mobile?95:145;p.forestRock=true;p.shadowPart=models.rockProxies[i][j]??p;
  if(p.shadowPart!==p){p.lodRange=[34,44];p.farPart={...p,g:p.shadowPart.g,lowDetail:true};}
 }
 const pebblesParts=forest?models.rockProxies.map(l=>l.map(p=>({...p,forestRock:false,forestPebble:true,maxDistance:forestAsset.mobile?15:24,shadowPart:null}))):[];
 const oldPlants=forest?[]:[['GrassMeadow',1.45,.64],['GrassShort',1.7,.30],['GrassTall',.85,.94],['GrassDry',1.3,.76],['meadowAtlas',1.15,.84],['flowerAtlas',1.1,.69],['longAtlas',1.05,.95],['Daisy',.65,.62],['Hazel',1.6,1.05],['Fern',.9,.55],['Buttercup',.68,.64]].map(([k,w,h])=>({g:plantGeometry(w,h,cross.grass?2:3),m:sceneryMaterial(0xffffff,{map:tex[k],alphaTest:cross.grass&&cross.alpha===false?0:.36,side:T.DoubleSide,emissive:0xffffff,emissiveMap:tex[k],emissiveIntensity:.13})}));
 const plants=forest?[...models.ferns.map(parts=>parts[0]),...Array.from({length:3},(_,i)=>{
  const {positions,colors,indices,uv}=grassBlades(i);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setAttribute('forestRoadDistance',new T.BufferAttribute(new Float32Array(positions.length/3),1));g.setAttribute('forestGrassRank',new T.BufferAttribute(new Float32Array(positions.length/3).fill(-1),1));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
  const M=nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial,m=new M({color:0xffffff,vertexColors:true,side:T.DoubleSide,roughness:.96});m.name='Pinevale grass tuft '+i;return {g,m};
 })]:oldPlants;
 if(forest)for(const [i,p] of plants.entries()){const fern=i<models.ferns.length;p.maxDistance=()=>grassDistance>0?(fern?models.state.fernDistance:grassDistance)*(northQuality?.distanceFade==='on'?1.05:1):0;p.m.color.multiplyScalar(.94);p.forestPlant=true;p.thinDistance=fern;}
 if(forest)for(const p of plants.slice(models.ferns.length))decorateVegetation(p.m,models.state,nodeMaterials,{leaf:true,grass:true});
 const photoPlants=new Map();
 for(let i=0;grassStyle!=='original'&&i<plants.length;i++){
  if(forest?i<models.ferns.length:i>3&&i!==4&&i!==6)continue;
  const j=(forest?i-models.ferns.length:i)%3;
  const {width,height:h}=grassCardSize(grassStyle,j),g=plantGeometry(width,h,cross.grass?2:3);g.computeBoundingSphere();
  function prepareGrassGeometry(geo){
   const colors=[];for(let k=0;k<geo.attributes.position.count;k++){const a=geo.attributes.position.getY(k)/h,s=.72+.28*a;colors.push(s,s,s);}
   geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
   geo.setAttribute('forestRoadDistance',new T.BufferAttribute(new Float32Array(geo.attributes.position.count),1));
   geo.setAttribute('forestGrassRank',new T.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(-1),1));
   geo.computeBoundingSphere();
  }
  const M=forest?(nodeMaterials?MeshLambertNodeMaterial:T.MeshLambertMaterial):(nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial);
  const map=cross.grass?baker.photo(tex['photoGrass'+j],'grass-photo-'+j):tex['photoGrass'+j];
  const m=new M({map,color:forest&&grassStyle==='natural'?[0xf4f2e4,0xf0f4e8,0xf1f0dc][j]:0xffffff,side:T.DoubleSide,alphaTest:cross.grass&&cross.alpha===false?0:.32,...(forest?{vertexColors:true,alphaToCoverage:!cross.grass||cross.alpha!==false}:{roughness:.92,metalness:0})});
  m.name='Natural grass '+j;
  const part={...plants[i],g,m,thinDistance:forest,crossBillboard:!!cross.grass};
  if(cross.grass)m.userData.crossBillboard=true;
  if(forest){
   prepareGrassGeometry(g);
   if(!cross.grass){
    decorateVegetation(m,models.state,nodeMaterials,{leaf:true,grass:true});
    const far=plantGeometry(width*1.12,h,2);prepareGrassGeometry(far);
    part.lodRange=forestAsset.mobile?[16,22]:[26,34];part.farPart={...part,g:far,lowDetail:true};
   }
   else{
    decorateVegetation(m,models.state,nodeMaterials,{leaf:true,grass:true,distanceFade:false});
    m.userData.depthPrepass=cross.alpha===false?'solid':'cutout';m.userData.depthOccluder=true;
   }
  }
  photoPlants.set(i,part);
 }
 if(cross.grass){
  for(const [i,p] of plants.entries()){
   if(photoPlants.has(i))continue;
   if(forest){
    const part=baker.capture([p],'grass-'+i,{grass:true,background:0x667451});
    part.g.setAttribute('forestRoadDistance',new T.Float32BufferAttribute(new Float32Array(8),1));
    part.g.setAttribute('forestGrassRank',new T.Float32BufferAttribute(new Float32Array(8).fill(-1),1));
    decorateVegetation(part.m,models.state,nodeMaterials,{leaf:true,grass:true,distanceFade:false});
    plants[i]={...p,...part};
   }else{
    p.crossBillboard=true;p.m.userData.crossBillboard=true;
    p.m.map=baker.photo(p.m.map,'grass-original-'+i,.36);
    if(p.m.emissiveMap)p.m.emissiveMap=p.m.map;
   }
  }
 }
 baker.dispose();
 const allPlants=plants.map((p,i)=>photoPlants.get(i)??p);
 if(forest&&grassStyle==='original'&&!cross.grass)for(const p of allPlants.slice(models.ferns.length)){
  const far=p.g.clone(),index=[];
  for(let base=0;base<far.attributes.position.count;base+=5)index.push(base,base+1,base+2,base+1,base+4,base+2);
  far.setIndex(index);p.lodRange=forestAsset.mobile?[16,22]:[26,34];p.farPart={...p,g:far,lowDetail:true};
 }
 const plantLODs=[...allPlants,...allPlants.flatMap(p=>p.farPart?[p.farPart]:[])];
 const bake=track.bake;scene.userData.valeBake=bake;
 const applyLeaves=track.fixed?prepareValeGeometry(models,plantLODs,debris):null;
 if(bake){
  bake.bind(groundMat,'ground');
  const coverMaterials=new Set(allPlants.map(p=>p.m));
  for(const mat of models.materials)if(!coverMaterials.has(mat))bake.bind(mat,'prop');
  for(const p of [...allPlants,...debris]){p.bakedCover=true;bake.bind(p.m,'cover');if(p.farPart)p.farPart.bakedCover=true;}
 }
 const wood=sceneryMaterial(0xa6a09a,{map:forest?null:tex[meshData.PSX_Treetrunk[0].texture]}),box=new T.BoxGeometry(1,1,1);
 const wall=sceneryMaterial(0xb3a38b,{map:forest?null:tex[meshData.PSX_Treetrunk[0].texture]}),roof=sceneryMaterial(0x76504a,{map:forest?null:tex.Gravel}),hayMat=sceneryMaterial(0xb7a06a,{map:forest?null:tex.DryGround}),hayGeo=new T.CylinderGeometry(.68,.68,1.35,12).rotateZ(Math.PI/2),windowMat=Standard({color:0xffc182,emissive:0xffad59,emissiveIntensity:1.0}),doorMat=sceneryMaterial(0x4b4239,{map:forest?null:tex[meshData.PSX_Treetrunk[0].texture]});
 const lampMat=Standard({color:0xffd5a2,emissive:0xffa65e,emissiveIntensity:2.1});
 const sun=new T.DirectionalLight(forest?0xd4e3ec:0xb1c8f2,forest?1.14:1.25);
 sun.userData.pinevaleSun=forest;
 sun.position.set(...(forest?[67,66,-34]:[-80,100,60]));
 const hemi=new T.HemisphereLight(forest?0xc2d1d9:0xa7b9df,forest?0x525743:0x69734d,forest?1.22:1.3);scene.add(sun,hemi);
 scene.fog=new T.FogExp2(forest?0x9aafb1:0x282e40,forest?(forestAsset.mobile?.012:.0095):.006);
 const {mesh:dome,prepareSky,probeSky}=forest?createForestSky(scene):sky(scene,nodeMaterials);
 const distant=new T.Group();distant.visible=!forest||!cross.trees;scene.add(distant);
 const environment=forest?createForestEnvironment(scene,sun,hemi,dome,nodeMaterials):null;
 let externalSky=false,externalProbe=null,lampScale=1;
 const defaultSun={color:sun.color.clone(),intensity:sun.intensity,hemi:hemi.color.clone(),ground:hemi.groundColor.clone(),ambient:hemi.intensity,fog:scene.fog.color.clone(),density:scene.fog.density};
 // Inexpensive permanent distant silhouettes, independent of streamed collision
 // tiles. Geometry spans whole rings so the horizon doesn't become a void.
 if(forest){
  const pos=[],idx=[],col=[],N=128;
  for(let layer=0;layer<2;layer++){
   const radius=260+layer*105;
   for(let i=0;i<N;i++){
    const a=2*Math.PI*i/N,b=2*Math.PI*(i+1)/N;
    const r=seeded(i*713+layer*291),h=10+r()*15,hh=8+r()*10,base=pos.length/3;
    const x=Math.cos(a)*radius,z=Math.sin(a)*radius,X=Math.cos(b)*radius,Z=Math.sin(b)*radius;
    const shade=new T.Color(layer?0x687d77:0x435b4d).multiplyScalar(.82+r()*.32);
    pos.push(x,-23,z,X,-23,Z,X,hh,Z,(x+X)*.5,h,(z+Z)*.5,x,hh,z);
    for(let k=0;k<5;k++)col.push(shade.r,shade.g,shade.b);
    idx.push(base,base+1,base+2,base,base+2,base+4,base+2,base+3,base+4);
   }
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('color',new T.Float32BufferAttribute(col,3));geo.setIndex(idx);
  // The ring follows the player; its triangles wind toward the inside.
  const bg=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.FrontSide,fog:true}));bg.name='Pinevale distant forest silhouettes';bg.frustumCulled=false;bg.renderOrder=80;distant.add(bg);
 }
 function setForestQuality(q,weather='clear'){
  if(!forest)return null;northQuality=q;
  const state=models.state;state.foliage=q.foliage==='high'?1:q.foliage==='low'?.45:0;
  applyLeaves?.(state.foliage);
  state.wind=q.wind==='on'?1:0;state.fade=q.distanceFade==='on'?1:0;state.sun=weather==='rain'?.35:1;
  terrainQuality.relief=q.relief==='high'?1:q.relief==='low'?.45:0;
  forestTrees.setRoadFocus(q.roadFocus!=='off');scenery.setRoadFocus(q.roadFocus!=='off');
  terrainQuality.detail=q.ground==='high'?1:q.ground==='low'?.4:0;
  terrainQuality.wetReflections=q.reflections==='high'?1:q.reflections==='low'?.6:0;
  terrainQuality.shadowStrength=bake?-.5:q.shadows==='off'?0:1;
  groundMat.userData.specializeTerrain?.();
  forestTrees.setQuality(bake?'off':q.shadows,q.distanceFade==='on');
  distant.visible=!cross.trees&&q.distanceFade==='on'&&forestTrees.treeSettings.distance>0&&forestTrees.treeSettings.mode!=='noTrees';
  state.billboardDistance=state.treeDistance+(state.treeDistance&&state.fade?40:0);
  const env=environment.set(q,weather,externalSky);
  if(externalSky){setSkyEnvironment(externalProbe);}
  else {
  if(!bake&&q.reflections!=='off'&&env&&!scene.environment){if(groundMat.envMap!==env){groundMat.envMap=env;groundMat.needsUpdate=true;}groundMat.envMapIntensity=.32;}
  else if(!bake&&groundMat.envMap){groundMat.envMap=null;groundMat.needsUpdate=true;}
  }
  scenery.setForestShadows(!bake&&q.shadows!=='off',false,q.shadows==='high'?32:q.shadows==='medium'?24:16);
  for(const m of [groundMat,...models.materials,...debris.map(p=>p.m),...allPlants.map(p=>p.m),...distant.children.map(o=>o.material)])setForestHeightFog(m,q.atmosphere==='high');
  return env;
 }
 function setSkyEnvironment(texture,skySource=null){
  externalProbe=texture;
  if(!forest&&skySource)groundMat.userData.setSkyReflection?.(skySource);
  if(!externalSky||!texture)return;
  scene.environment=!forest||northQuality?.sky==='high'?texture:null;
  scene.environmentIntensity=forest?.45:.65;
  if(forest){
   const next=northQuality?.reflections==='off'?null:texture;
   if(groundMat.envMap!==next){const changed=!!groundMat.envMap!==!!next||groundMat.envMap?.mapping!==next?.mapping;groundMat.envMap=next;if(changed)groundMat.needsUpdate=true;}
   groundMat.envMapIntensity=next?(northQuality?.reflections==='high'?.64:.42):0;
  }
 }
 function setSkyActive(enabled){
  if(externalSky===enabled)return;externalSky=enabled;
  if(enabled){dome.visible=false;scene.background=null;}
  else{
   externalProbe=null;scene.environment=null;dome.visible=true;groundMat.userData.setSkyReflection?.(null);lampScale=1;lampMat.emissiveIntensity=2.1;windowMat.emissiveIntensity=1;
   if(forest&&groundMat.envMap){groundMat.envMap=null;groundMat.needsUpdate=true;}
   if(!forest)distant.children.forEach((hill,i)=>hill.material.color.set([0x1d2b2c,0x293449,0x35384b][i]));
   sun.color.copy(defaultSun.color);sun.intensity=defaultSun.intensity;hemi.color.copy(defaultSun.hemi);hemi.groundColor.copy(defaultSun.ground);hemi.intensity=defaultSun.ambient;
   scene.fog.color.copy(defaultSun.fog);scene.fog.density=defaultSun.density;
  }
 }
 function setSkyAtmosphere(profile,flash=0){
  sun.color.copy(profile.sunColor);sun.intensity=profile.sunIntensity+flash*.45;hemi.color.copy(profile.ambientColor);hemi.groundColor.copy(profile.groundColor);hemi.intensity=profile.hemiIntensity+flash*.85;
  lampScale=1-T.MathUtils.smoothstep(profile.sunIntensity,.10,.65)*T.MathUtils.smoothstep(profile.direction.y,.15,.35);lampMat.emissiveIntensity=2.1*lampScale;windowMat.emissiveIntensity=lampScale;
  if(forest){environment.setAtmosphere(profile);models.state.sun=Math.min(1,profile.sunIntensity/2.15);}
  else{
   scene.fog.color.copy(profile.fogColor);scene.fog.density=profile.fogDensity;
   distant.children.forEach((hill,i)=>hill.material.color.copy(profile.groundColor).lerp(profile.fogColor,.43+i*.20).multiplyScalar(.64+i*.12));
  }
 }
 // Draw opaque hills after the terrain and cars, just before the sky.
 // Foreground depth rejects covered fragments in all three layers.
 for(let layer=0;layer<(forest?0:3);layer++){const N=180,p=[],ix=[],rad=235+layer*115,rs=seeded(555+layer);let phase=rs()*6;
  for(let i=0;i<=N;i++){const a=i/N*TAU,h=6+layer*7+9*Math.sin(a*4+phase)**2+5*Math.sin(a*9+phase)**2+rs()*1.5;p.push(Math.cos(a)*rad,-15,Math.sin(a)*rad,Math.cos(a)*rad,h,Math.sin(a)*rad);if(i<N){const k=i*2;ix.push(k,k+1,k+2,k+1,k+3,k+2);}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(ix);const m=new T.MeshBasicMaterial({color:[0x1d2b2c,0x293449,0x35384b][layer],side:T.DoubleSide,fog:false});const mesh=new T.Mesh(g,m);mesh.renderOrder=80+layer;distant.add(mesh);}
 // A heightfield hit identifies the terrain exactly, including steep ramps.
 const physics=createRoadPhysics(world);
 track.isTerrain=physics.isTerrain;
 let racers=[],remote=false,onTerrainFailure=null,collisionWorker=null;
 function setRacers(entries){
  if(entries===racers)return;
  racers=entries;if(!remote)physics.markDirty();
 }
 function install(key,{tx,tz,grid,props}){
  const terrain=physics.createTerrain(tx,tz,grid);
  physics.registerTerrain(terrain);physics.addTile(key,tx,tz,terrain,props);
 }
 // Only switch ownership during a mode transition. A partially built mesh
 // installs its collider at commit, never across a yield.
 function switchOwnership(next){
  if(next===remote)return;
  if(cleanup){while(!cleanup.next().done){}cleanup=null;}
  physics.resetAnchors(track.spawn.x,track.spawn.z);
  remote=next;last='';
  if(remote){
   for(const key of chunks.keys())for(const _ of physics.removeTile(key)){}
  }else{
   for(const [key,chunk] of chunks)install(key,chunk);
  }
 }
 function connectPhysics(onFailure){
  if(remote||typeof Worker==='undefined')throw Error('Terrain worker unavailable');
  const {port1,port2}=new MessageChannel();
  const seed=Array.from(chunks,([key,{grid,props}])=>({key,grid,props}));
  onTerrainFailure=onFailure;
  try{
   collisionWorker=new Worker(new URL('./rural-worker.js?v=collision1&physicsOnly=1&map='+track.mapId,import.meta.url),{type:'module'});
   collisionWorker.onerror=collisionWorker.onmessageerror=()=>{const fail=onTerrainFailure;if(fail)fail(Error('Collision tile worker failed'));};
   collisionWorker.postMessage({type:'connect',port:port1,seed},[port1]);
   collisionWorker.onmessage=({data})=>{if(data.error)onTerrainFailure?.(new Error(data.error));};
  }catch(e){collisionWorker?.terminate();collisionWorker=null;port1.close();port2.close();onTerrainFailure=null;throw e;}
  switchOwnership(true);
  return port2;
 }
 function disconnectPhysics(){
  onTerrainFailure=null;
  if(!remote)return;
  collisionWorker?.terminate();collisionWorker=null;
  switchOwnership(false);
 }
 function* activePositions(){for(const entry of racers)if(entry.active)yield entry.vehicle.current.p;}
 const chunks=new Map();let chunkRevision=0;
 const staticMatrices=()=>{};
 function updateRut(i,j,x,z){
  const chunk=chunks.get(i+','+j);
  if(chunk)applyValeRut(chunk.terrain,i,j,rutField,x,z);
 }
 const rutField=track.fixed?createValeRutField((x,z)=>{
  const tx=Math.floor(x/VALE_RUT_TILE),tz=Math.floor(z/VALE_RUT_TILE);
  for(let i=tx-(x%VALE_RUT_TILE===0);i<=tx;i++)
   for(let j=tz-(z%VALE_RUT_TILE===0);j<=tz;j++)updateRut(i,j,x,z);
 },60000,()=>{
  for(const chunk of chunks.values())restoreValeRuts(chunk.terrain);
 }):null;
 if(rutField){track.stampVisualRut=(ax,az,bx,bz,depth,phase=0)=>{if(track.roadInfo(bx,bz).distance<.5)rutField.stamp(ax,az,bx,bz,depth,phase);};track.clearVisualRuts=()=>rutField.clear();track.batchVisualRuts=draw=>rutField.batch(draw);}
 const dummy=new T.Object3D(),lights=track.fixed?[]:Array.from({length:3},()=>{const l=new T.PointLight(0xffbb79,0,25,1.8);scene.add(l);return l;});
 const shared=new Set([box,hayGeo,...trees.flat(2).map(p=>p.g),...rock.flat().map(p=>p.g),...pebblesParts.flat().map(p=>p.g),...log.map(p=>p.g),...plantLODs.map(p=>p.g),...debris.map(p=>p.g)]);
 const propsParts=[wood,lampMat,wall,doorMat,windowMat].map(m=>({g:box,m}));
 propsParts.push({g:hayGeo,m:hayMat});
 function* batch(part,list,sources,cells){
  if(!list.length||!part.g.attributes.position.count)return;
  const packed=list instanceof Float32Array;
  const mesh=new T.InstancedMesh(part.g,part.m,packed?list.length/16:list.length);
  if(packed)mesh.instanceMatrix.array=list;
  else list.forEach(([x,y,z,sx,sy,sz,a],i)=>{
   dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);
   dummy.rotation.set(0,a||0,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
  });
  if(!cells)mesh.computeBoundingSphere();mesh.userData.committed=false;
  sources.push(mesh);yield* scenery.addIncremental(part,mesh,cells);
  return mesh;}
 // Interpolate the actual two triangles of the streamed road for projected
 // lights and shadows. The Rapier heightfield shares the same grid.
 let cachedTile;
 function groundHeight(x,z){
  const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE);
  if(!cachedTile||cachedTile.tx!==tx||cachedTile.tz!==tz)cachedTile=chunks.get(tx+','+tz);
  if(track.fixed)return track.height(x,z)+valeRoadRelief(track,x,z)-(rutField?.sample(x,z)??0);
  if(!cachedTile)return track.height(x,z);
  const u=(x-tx*TILE)*SEG/TILE,v=(z-tz*TILE)*SEG/TILE;
  const i=Math.min(SEG-1,Math.floor(u)),j=Math.min(SEG-1,Math.floor(v));
  const du=u-i,dv=v-j,row=3*(SEG+1),k=j*row+3*i+1,p=cachedTile.positions;
  const right=p[k+3],below=p[k+row];
  if(du+dv<=1)return p[k]*(1-du-dv)+right*du+below*dv;
  return p[k+row+3]*(du+dv-1)+right*(1-dv)+below*(1-du);
 }
 function sign(group,posts,x,z,side){const y=track.height(x,z),c=document.createElement('canvas');c.width=256;c.height=128;const ctx=c.getContext('2d');ctx.fillStyle='#775538';ctx.fillRect(0,0,256,128);ctx.strokeStyle='#c2b297';ctx.lineWidth=5;ctx.strokeRect(5,5,246,118);ctx.fillStyle='#f0e2b9';ctx.font='bold 28px monospace';ctx.textAlign='center';ctx.fillText('FARM ROAD',128,46);ctx.font='25px monospace';ctx.fillText(side>0?'TRACK  >>>':'<<<  TRACK',128,88);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;
  const m=new T.MeshStandardMaterial({map:t,side:T.DoubleSide,roughness:1,emissiveMap:t,emissive:0xffffff,emissiveIntensity:.13});const o=new T.Mesh(new T.PlaneGeometry(1.7,.85),m);o.position.set(x,y+1.46,z);o.rotation.y=Math.PI+Math.atan(track.slope(z));o.userData.ownedMat=true;group.add(o);posts.push([x,y+.64,z,.12,1.28,.12,0]);
 }

 function* createChunk(tx,tz,data){
  const key=tx+','+tz,group=new T.Group();
  if(!data)data=yield* tileData(track,tx,tz,trees.length,plants.length);
  const {p,uv,bl,norm,grid,props,localLights,signs,treeLists,plantLists,
   rocks,logs,fences,posts,heads,barns,roofs,doors,windows,hay}=data;
  const g=new T.BufferGeometry();
  let roadDetail=null;
  if(track.fixed){
   const mesh=data.road??(yield* buildValeRoad(data,track,!!bake));
   roadDetail=installValeRoad(g,mesh,nodeMaterials);
  }else{
   g.setAttribute('position',new T.BufferAttribute(p,3));
   g.setAttribute('uv',new T.BufferAttribute(uv,2));
   g.setAttribute('surfaceBlend',new T.BufferAttribute(bl,3));
   g.setAttribute('normal',new T.BufferAttribute(norm,3));
   g.computeBoundingSphere();
  }
  const ground=new T.Mesh(g,groundMat);ground.receiveShadow=true;if(track.fixed)ground.renderOrder=2;group.add(ground);
  const updateTerrain=createTerrainLOD(ground,forest?{distances:forestAsset.mobile?[24,80]:[42,105],preserveRoad:true,detail:roadDetail,nodeMaterials}:{nodeMaterials});
  yield;
  for(const [x,y,z,length,angle] of roofs){
   const m=new T.Mesh(box,roof);m.scale.set(3.05,.17,length);
   m.position.set(x,y,z);m.rotation.z=angle;m.userData.staticMultiDraw=true;group.add(m);
  }
  for(const args of signs){sign(group,posts,...args);yield;}
  const sources=[],cells=new Map(),treeCells=new Map(),forestSources=[];
  if(forest){
   for(let i=0;i<trees.length;i++){if(treeLists[i].length)forestSources.push(forestTrees.add(i,treeLists[i],false));yield;}
   const lists=rock.map(()=>[]);
   for(let i=0;i<rocks.length;i++)lists[i%rock.length].push(rocks[i]);
   const rockCells=new Map();
   for(let i=0;i<rock.length;i++)for(const p of rock[i]){yield* batch(p,lists[i],sources,rockCells);yield;}
   if(debris.length){const lists=valeDebrisLists(track,tx,tz,treeLists),debrisCells=new Map();
    for(let i=0;i<debris.length;i++){yield* batch(debris[i],lists[i],sources,debrisCells);yield;}}
   const small=pebblesParts.map(()=>[]),smallCells=new Map();
   for(const [i,p] of (data.pebbles??[]).entries())small[i%small.length].push(p);
   for(let i=0;i<small.length;i++)for(const p of pebblesParts[i]){yield* batch(p,small[i],sources,smallCells);yield;}
  }else{
   for(let i=0;i<trees.length;i++){for(const p of trees[i]){yield* batch(p,treeLists[i],sources,treeCells);yield;if(p.far){yield* batch(p.far,treeLists[i],sources,treeCells);yield;}}}
   for(const p of rock){yield* batch(p,rocks,sources);yield;}for(const p of log){yield* batch(p,logs,sources);yield;}
  }
  // Independent, deterministic photo-grass coverage; never reuse sparse legacy placements.
  const photoLists=new Map([...photoPlants.keys()].map(i=>[i,[]]));
  const photoKeys=[...photoLists.keys()],delta=TILE/SEG;
  function grassHeight(x,z){
   const u=(x-tx*TILE)/delta,v=(z-tz*TILE)/delta,i=Math.min(SEG-1,Math.floor(u)),j=Math.min(SEG-1,Math.floor(v));
   const a=u-i,b=v-j,k=3*(j*(SEG+1)+i)+1,row=3*(SEG+1);
   return a+b<=1?p[k]*(1-a-b)+p[k+3]*a+p[k+row]*b:p[k+row+3]*(a+b-1)+p[k+3]*(1-b)+p[k+row]*(1-a);
  }
  if(data.photoMatrices){for(let i=0;i<photoKeys.length;i++)photoLists.set(photoKeys[i],data.photoMatrices[i]);}
  else if(photoKeys.length)for(const {row,pause} of grassPlacementRows(track,tx,tz,grassStyle,forestAsset?.mobile ? .60:.45,forest,photoKeys.length,grassHeight)){
   for(const [type,...clump] of row)photoLists.get(photoKeys[type]).push(clump);
   if(pause)yield;
  }
  const detail=[];for(let i=0;i<plants.length;i++){
   const alternative=photoPlants.get(i),m=yield* batch(alternative??plants[i],alternative?photoLists.get(i):plantLists[i],sources,cells);
   if(m){m.visible=forest;if(!forest)detail.push(m);}yield;
  }
  const lists=[posts.concat(fences),heads,barns,doors,windows,hay],propCells=track.fixed?new Map():undefined;
  for(let i=0;i<lists.length;i++){yield* batch(propsParts[i],lists[i],sources,propCells);yield;}
  group.updateMatrixWorld(true);
  group.traverse(o=>{o.matrixAutoUpdate=o.matrixWorldAutoUpdate=false;});
  // Every descendant has already been frozen in world space. Three still
  // walks frozen descendants on a forced scene update, so stop at this root.
  group.updateMatrixWorld=staticMatrices;
  for(const source of sources)source.userData.committed=true;
  for(const handle of forestSources)handle.activate();
  // Contacts may change or be reset while the generator is suspended.
  if(roadDetail?.size&&rutField?.size)rutField.visit(tx,tz,(i,j)=>{
   applyValeRut(g,tx,tz,rutField,i,j);
   applyValeRut(g,tx,tz,rutField,i-1,j);applyValeRut(g,tx,tz,rutField,i+1,j);
   applyValeRut(g,tx,tz,rutField,i,j-1);applyValeRut(g,tx,tz,rutField,i,j+1);
  });
  scene.add(group);
  for(const o of group.children)if(o.userData.staticMultiDraw)multiDraw.add(o);
  const chunk={group,ground,terrain:g,updateTerrain,lights:localLights,tx,tz,detail,sources,forestSources,positions:p,grid,props};
  chunks.set(key,chunk);chunkRevision++;
  if(!remote)install(key,chunk);
 }
 function* removeChunk(key,c){
  if(cachedTile===c)cachedTile=null;
  chunks.delete(key);chunkRevision++;
  scene.remove(c.group);
  for(const remove of c.forestSources)remove();
  for(const source of c.sources)retireRenderObject(source);
  if(!remote)yield* physics.removeTile(key);
  for(const o of [...c.group.children]){
   retireRenderObject(o);
   if(o.geometry&&!shared.has(o.geometry))o.geometry.dispose();
   if(o.userData.ownedMat){o.material.map.dispose();o.material.dispose();}
   yield;
  }
 }

 // One request in flight. Drop obsolete results after a restart or a U-turn.
 let worker=null,inFlight=null,ready=null;
 function stopWorker(){
  worker?.terminate();worker=null;inFlight=null;
  // A display worker failure must not stop collision streaming. Its bounded main-thread fallback is independent.
 }
 if(typeof Worker!=='undefined'){
  try{
   worker=new Worker(new URL('./rural-worker.js?v=vale-stream2&map='+track.mapId,import.meta.url),{type:'module'});
   worker.onerror=worker.onmessageerror=stopWorker;
   worker.onmessage=({data})=>{
    if(data.error){console.warn("Display tile worker:",data.error);stopWorker();return;}
    inFlight=null;
    if(pending.some(p=>p.key===data.key))ready=data;
   };
  }catch{stopWorker();}
 }
 let last='',wanted=new Set(),pending=[],job=null,retire=[],cleanup=null,focusX=0,focusZ=0;
 const stats={slices:0,completed:0,workerTiles:0,maxSliceMs:0,maxPumpMs:0};
 function plan(z,x=track.center(z),protect=false){
  focusX=x;focusZ=z;
  const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE);
  const visualRange=track.fixed?Math.max(grassDistance*1.05,forestTrees.treeSettings.distance+(models.state.fade?48:0)):0;
  const radius=track.fixed?Math.max(2,Math.ceil((visualRange+TILE*.35)/TILE)):forest?Math.max(2,Math.ceil(grassDistance/TILE)):2;
  let key=tx+','+tz+(forest?':'+radius:'');
  if(protect)for(const a of physics.anchors)key+=';'+Math.floor(a.x/TILE)+','+Math.floor(a.z/TILE);
  if(key===last)return;
  last=key;wanted=new Set();pending=[];retire=[];
  function want(i,j){
   const k=i+','+j;
   if(wanted.has(k)||(track.fixed&&!track.hasTile(i,j)))return;
   wanted.add(k);
   if(!chunks.has(k)&&job?.key!==k)pending.push({key:k,tx:i,tz:j});
  }
  if(track.fixed){
   // Distance to the entire focus tile is a conservative lower bound. Keep
   // a guard row outside the fading vegetation, including behind the camera.
   const guard=visualRange+TILE*.40;
   for(let j=tz-radius;j<=tz+radius+1;j++)for(let i=tx-radius;i<=tx+radius;i++){
    const dx=Math.max(0,Math.abs(i-tx)-1)*TILE,dz=Math.max(0,Math.abs(j-tz)-1)*TILE;
    if(Math.hypot(dx,dz)<=guard)want(i,j);
   }
  }else{
   for(let j=tz-2;j<=tz+3;j++)for(let i=tx-2;i<=tx+2;i++)want(i,j);
   if(forest&&radius>2)for(let j=tz-radius;j<=tz+radius;j++){
    const roadX=Math.floor(track.center((j+.5)*TILE)/TILE);for(let i=roadX-1;i<=roadX+1;i++)want(i,j);
   }
  }
  // A widely separated pack can put a car at the edge of the visual area.
  if(protect)for(const a of physics.anchors){
   const u=Math.floor(a.x/TILE),v=Math.floor(a.z/TILE);
   for(let j=v-1;j<=v+1;j++)for(let i=u-1;i<=u+1;i++)want(i,j);
  }
  if(ready&&!wanted.has(ready.key))ready=null;
  for(const [k,c] of chunks)if(!wanted.has(k)){
   const dx=Math.max(0,Math.abs(c.tx-tx)-1)*TILE,dz=Math.max(0,Math.abs(c.tz-tz)-1)*TILE;
   if(track.fixed&&Math.hypot(dx,dz)<visualRange+TILE*.75)wanted.add(k);else retire.push(k);
  }
 }
 function distance(p){
  const x=(p.tx+.5)*TILE,z=(p.tz+.5)*TILE;
  let d=(x-focusX)**2+(z-focusZ)**2;
  for(const a of physics.anchors)d=Math.min(d,(x-a.x)**2+(z-a.z)**2);
  return d;
 }
 // Keep one tile in preparation while installing the previous result.
 // The queue is small and only the closest tile is needed.
 function nearest(){
  let index=0,best=Infinity;
  for(let i=0;i<pending.length;i++){
   const d=distance(pending[i]);
   if(d<best){index=i;best=d;}
  }
  return index;
 }
 function requestTile(){
  if(!pending.length||!worker||inFlight||ready)return;
  inFlight={started:performance.now()};
  try{worker.postMessage({...pending[nearest()],baked:!!bake,treeCount:trees.length,plantCount:plants.length,grassStyle,photoCount:photoPlants.size,mobile:forestAsset?.mobile});}
  catch{stopWorker();}
 }
 function stepJob(sync){
  if(cleanup){if(cleanup.next().done)cleanup=null;return true;}
  if(!remote&&!sync&&!warming&&physics.pumpProps())return true;
  if(job){
   if(job.it.next().done){
    if(!wanted.has(job.key))retire.push(job.key);
    job=null;stats.completed++;
   }
   return true;
  }
  if(retire.length&&(!pending.length||chunks.size>Math.max(36,wanted.size+4))){
   const key=retire.shift(),c=chunks.get(key);
   if(c&&!wanted.has(key)){cleanup=removeChunk(key,c);cleanup.next();}
   return true;
  }
  if(!pending.length){ready=null;return false;}
  let index=sync?nearest():-1,data;
  if(ready&&(!sync||ready.key===pending[index].key)){
   index=pending.findIndex(p=>p.key===ready.key);
   if(index>=0){data=ready.tile;stats.workerTiles++;}
   ready=null;
  }
  if(!sync&&!data&&worker){
   requestTile();
   // A stalled worker or a synchronous replay must never starve terrain.
   if(inFlight&&performance.now()-inFlight.started<(warming?5000:1500))return false;
  }
  const [p]=pending.splice(index<0?nearest():index,1);
  job={key:p.key,it:createChunk(p.tx,p.tz,data)};
  if(!sync)requestTile();
  return true;
 }
 function pump(budget=1.5){
  const begin=performance.now();let work=0;
  while(performance.now()-begin<budget&&work<64){
   const t=performance.now();
   if(!stepJob(false))break;
   stats.maxSliceMs=Math.max(stats.maxSliceMs,performance.now()-t);stats.slices++;work++;
  }
  stats.maxPumpMs=Math.max(stats.maxPumpMs,performance.now()-begin);return work;
 }
 // Production loads the first ring through the same worker as later tiles.
 // The simulation cannot start until all initial colliders have been installed.
 let warming=false;
 async function warmup(){
  const {x,z}=track.spawn;
  warming=true;
  physics.resetAnchors(x,z);plan(z,x);
  while(job||pending.length){
   pump(5);
   if(job||pending.length)await new Promise(resolve=>setTimeout(resolve,0));
  }
  warming=false;
  physics.flushProps();refreshDetail(x,z);
  stats.maxSliceMs=stats.maxPumpMs=0;
 }
 // Explicit resets and deterministic review can still drain synchronously.
 function stream(z,x=track.center(z),restart=false){
  if(remote){plan(z,x);return;}
  physics.resetAnchors(x,z);
  plan(z,x);
  // On restart only block on the collision neighbourhood. Defer distant
  // scenery and retirement to the normal bounded pump on subsequent frames.
  const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE);
  const local=p=>Math.abs(p.tx-tx)<=1&&Math.abs(p.tz-tz)<=1;
  while((!restart||job||cleanup||pending.some(local))&&stepJob(true)){}
  physics.flushProps();refreshDetail(x,z);
 }
 let detailX=0,detailZ=0;
 function refreshDetail(x,z){
  if(forest)return;
  detailX=x;detailZ=z;
  for(const c of chunks.values()){
   const d=Math.hypot((c.tx+.5)*TILE-x,(c.tz+.5)*TILE-z);
   for(const m of c.detail)m.visible=grassDistance>0&&d<grassDistance+(forest?TILE*.72:0);
  }
 }

 function setGrassDistance(m){grassDistance=m;if(forest){models.state.grassDistance=m;models.state.fernDistance=Math.min(m,forestAsset.mobile?32:55);}refreshDetail(detailX,detailZ);}
 function updateStreaming(p,vel,visual=p){
  physics.updateAnchors(activePositions(),p);
  const target=track.fixed?visual:p;
  plan(target.z,target.x,true);
  if(vel){focusX=target.x+vel.x*1.8;focusZ=target.z+vel.z*1.8;}
  pump();
 }
 function updateLights(p,replan=true){if(replan)plan(p.z,p.x,true);refreshDetail(p.x,p.z);dome.position.copy(p);distant.position.set(p.x,forest?p.y:0,p.z);if(!lights.length)return;const a=[...chunks.values()].flatMap(c=>c.lights).sort((a,b)=>(a.x-p.x)**2+(a.z-p.z)**2-((b.x-p.x)**2+(b.z-p.z)**2));lights.forEach((l,i)=>{if(!a[i]){l.intensity=0;return;}l.position.set(a[i].x,a[i].y,a[i].z);l.intensity=83*lampScale;});}
 const readyAtSpawn=asyncStartup?warmup():stream(track.spawn.z,track.spawn.x);
 return {readyAtSpawn,mapId:track.mapId,reflectionTrees:models?.trees,beginRenderFrame,setMarkers(value){markers=value;for(const {group} of markers)for(const o of group.children)if(o.userData.staticMultiDraw)multiDraw.add(o);},multiDraw,keyLight:sun,setForestQuality,setSkyActive,setSkyEnvironment,setSkyAtmosphere,setForestDebug(mode){if(forest)terrainQuality.debug=mode==='shadow'?2:0;},
  setValeProbe(texture,reflections=true){
   if(!bake)return;
   // Use the prefiltered sector environment for all static PBR materials,
   // so clear weather never generates a redundant procedural PMREM.
   scene.environment=northQuality?.sky==='high'?texture:null;
   const next=reflections?texture:null,changed=!!groundMat.envMap!==!!next||groundMat.envMap?.mapping!==next?.mapping;
   groundMat.envMap=next;groundMat.envMapIntensity=reflections?.38:0;if(changed)groundMat.needsUpdate=true;
  },
  setShadowLodDistance(m){forestTrees?.setShadowLodDistance(m);},setShadowResolution(size){forestTrees?.setShadowResolution(size);},
 updateForestFrame(p,dt,camera=null){if(forest){forestTrees.advance(dt);models.state.roadActive=northQuality?.roadFocus!=='off'?1-T.MathUtils.smoothstep(track.roadInfo(camera?.position.x??p.x,camera?.position.z??p.z).distance,8,22):0;if(models.state.wind)models.state.clock+=dt;if(northQuality?.reflections!=='off'&&track.weather.cover>.01)terrainQuality.clock+=dt;if(!bake)forestTrees.updateShadows(p,camera);}},
  get forestQuality(){return northQuality;},get forestEnvironment(){return environment;},setWorldStyle,prepareSky,probeSky,connectPhysics,disconnectPhysics,setRacers,setGrassDistance,setTrees(options){if(forest){forestTrees.setTrees(options);models.state.treeDistance=options.distance;models.state.billboardDistance=options.distance+(options.distance&&models.state.fade?40:0);distant.visible=!!(!cross.trees&&models.state.fade&&options.distance&&options.mode!=='noTrees');}else scenery.setTrees(options);},get treeSettings(){return (forest?forestTrees:scenery).treeSettings;},get sceneryStats(){return scenery.treeStats;},get treeStats(){return (forest?forestTrees:scenery).treeStats;},get shadowStats(){return forestTrees?{...forestTrees.shadowStats,rockTriangles:scenery.treeStats.rockShadowTriangles??0}:null;},groundHeight,updateLights,updateStreaming,stream,plan,pump,get streaming(){return {...stats,remote,activeProps:physics.activeProps,visualRuts:rutField?.size??0,grassDistance,worker:!!worker,collisionWorker:!!collisionWorker,pending:pending.length+(job?1:0)+(cleanup?1:0)+retire.length+(!remote&&physics.pending?1:0),retiring:retire.length,loaded:chunks.size};},chunkCount:()=>chunks.size,assetInfo:{trees:trees.length,plants:plants.length,textures:Object.keys(tex).length},get sceneInfo(){return {tiles:chunks.size,objects:[...chunks.values()].reduce((s,c)=>s+c.group.children.length+c.sources.length,0)}}};
}
