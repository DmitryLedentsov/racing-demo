import {createForestEnvironment,setForestHeightFog} from './forest-environment.js';
import {decorateVegetation} from './forest-vegetation.js';
import {buildForestModels} from './forest-assets.js';
import {createForestTreeBatches} from './forest-lod.js';
import {createForestTerrain,createForestSky,terrainQualityState} from './forest-material.js';
import {retireRenderObject} from './render-retirement.js';
import {terrainNodeMaterial} from './terrain-node-material.js?v=drive3';
import {RetroLambertNodeMaterial,retroStandardNodeMaterial} from './retro-node-materials.js?v=wg1';
import {createTerrainLOD} from './terrain-lod.js';
import {QuadMesh,MeshLambertNodeMaterial,MeshStandardNodeMaterial} from 'three/webgpu';
import {cloudFieldNodeMaterial,skyNodeMaterial} from './sky-materials.js?v=drive2';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {TILE,SEG,seeded,tileData} from './rural-data.js?v=northwood32';
export {makeTrack} from './rural-data.js?v=northwood32';
import * as T from 'three';
import {createRoadPhysics} from './road-physics.js?v=rain2';
import {pixelMaterial,setClean} from './world-shaders.js?v=native1';
import {prepareValeGeometry} from './vale-geometry.js';
import {createValeVisibility} from './vale-visibility.js';
import {createSceneryBatches} from './scenery-batches.js?v=physics-audit1';
import {meshData,images} from './assets/rural-environment-v1.js';

const TAU=Math.PI*2;
function loadTexture(key){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const t=new T.Texture(image);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.NearestFilter;t.minFilter=T.LinearMipmapLinearFilter;t.anisotropy=4;t.needsUpdate=true;resolve(t);};image.onerror=()=>reject(Error('Missing rural asset '+key));image.src='data:image/webp;base64,'+images[key];});}
export async function loadRuralAssets(){const entries=await Promise.all(Object.keys(images).map(async k=>[k,await loadTexture(k)]));return Object.fromEntries(entries);}
function terrainMaterial(tex,material,weather){
 const m=material(0xffffff,{map:tex.ShortForestGrass});
 const prev=m.onBeforeCompile,key=m.customProgramCacheKey?.();
 m.onBeforeCompile=function(s,r){prev.call(this,s,r);
  Object.assign(s.uniforms,{nsCover:{get value(){return weather.cover;}},nsEarth:{value:tex.DryGround},nsGravel:{value:tex.Gravel},nsWild:{value:tex.WildForestGrass},nsSoil:{value:tex.WildGround}});
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 surfaceBlend;varying vec3 vSurfaceBlend;varying vec3 nsGround;').replace('#include <begin_vertex>','#include <begin_vertex>\nvSurfaceBlend=surfaceBlend;nsGround=(modelMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vSurfaceBlend;varying vec3 nsGround;uniform float nsCover;uniform sampler2D nsEarth,nsGravel,nsWild,nsSoil;').replace('#include <map_fragment>',`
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
function plantGeometry(width,height){const p=[],uv=[],ix=[];for(let i=0;i<3;i++){const a=i*Math.PI/3,dx=Math.cos(a)*width*.5,dz=Math.sin(a)*width*.5,k=p.length/3;p.push(-dx,0,-dz,dx,0,dz,dx,height,dz,-dx,height,-dz);uv.push(0,0,1,0,1,1,0,1);ix.push(k,k+1,k+2,k,k+2,k+3);}const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return g;}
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

export function buildDistrict(scene,world,track,tex,nodeMaterials=false,forestAsset=null){
 const forest=track.fixed||track.mapId==='forest';
 scene.userData.forestMap=forest;
 if(forest)scene.userData.forestSurface={get wet(){return track.weather.cover>.035;},mask(v){terrainQuality.ssrMask=v?1:0;}};
 if(forest&&!forestAsset)throw Error('Missing Northwood assets');
 const models=forest?buildForestModels(forestAsset,nodeMaterials):null;
 const forestTrees=forest?createForestTreeBatches(scene,models.trees,forestAsset.mobile,track):null;
 let grassDistance=forest?(forestAsset.mobile?50:75):175;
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
 const scenery=createSceneryBatches(scene,forest?track:null);
 const visibility=track.bake?createValeVisibility():null;
 // Three updates camera matrices before this hook, including in review mode.
 const eye=new T.Vector3(),lastView=new T.Matrix4(),lastProjection=new T.Matrix4();let cullCamera=null,cullFrame=-1,renderSerial=0;
 function beginRenderFrame(){renderSerial++;}
 scene.onBeforeRender=(_renderer,_scene,camera)=>{
  if(!camera.layers.isEnabled(0)||camera.layers.isEnabled(4)||camera===sun.shadow.camera)return;
  // Reuse culling across passes of one game frame only when camera and both
  // matrices are identical (cube cameras and jittered projections differ).
  const frame=renderSerial||_renderer.info.render.frame;
  if(cullCamera===camera&&cullFrame===frame&&lastView.equals(camera.matrixWorld)&&lastProjection.equals(camera.projectionMatrix))return;
  cullCamera=camera;cullFrame=frame;lastView.copy(camera.matrixWorld);lastProjection.copy(camera.projectionMatrix);
  const anchors=Array.from(activePositions());
  visibility?.begin(camera,chunks);
  const frustum=scenery.update(camera,anchors,visibility);
  forestTrees?.update(camera,frustum,anchors);
  eye.setFromMatrixPosition(camera.matrixWorld);
  for(const chunk of chunks.values())chunk.updateTerrain(frustum,eye,visibility);
 };
 const trees=forest?models.trees:['PSX_Tree1','PSX_Tree2','PSX_Tree3','PSX_Tree4'].map(k=>makeMeshParts(meshData[k],tex,sceneryMaterial));
 // Keep the original close-up material; distant cutouts retain alpha, UVs and fog.
 if(!forest)for(const parts of trees)for(const part of parts){
  const m=part.m,crown=m.alphaTest>0;
  part.tree={crown,far:false};
  const cheap=new T.MeshBasicMaterial({map:m.map,color:new T.Color().setRGB(.60,.65,.76),side:m.side,alphaTest:m.alphaTest,fog:true});
  part.far={g:part.g,m:cheap,tree:{crown,far:true}};
 }
 const rock=forest?models.rocks:makeMeshParts(meshData.PSX_Rock,tex,sceneryMaterial),log=forest?[]:makeMeshParts(meshData.PSX_Treetrunk,tex,sceneryMaterial);
 if(forest)for(const [i,parts] of rock.entries())for(const [j,p] of parts.entries()){p.maxDistance=forestAsset.mobile?95:145;p.forestRock=true;p.shadowPart=models.rockProxies[i][j]??p;}
 const pebblesParts=forest?models.rockProxies.map(l=>l.map(p=>({...p,forestRock:false,forestPebble:true,maxDistance:forestAsset.mobile?15:24,shadowPart:null}))):[];
 const oldPlants=forest?[]:[['GrassMeadow',1.45,.64],['GrassShort',1.7,.30],['GrassTall',.85,.94],['GrassDry',1.3,.76],['meadowAtlas',1.15,.84],['flowerAtlas',1.1,.69],['longAtlas',1.05,.95],['Daisy',.65,.62],['Hazel',1.6,1.05],['Fern',.9,.55],['Buttercup',.68,.64]].map(([k,w,h])=>({g:plantGeometry(w,h),m:sceneryMaterial(0xffffff,{map:tex[k],alphaTest:.36,side:T.DoubleSide,emissive:0xffffff,emissiveMap:tex[k],emissiveIntensity:.13})}));
 const plants=forest?[...models.ferns.map(parts=>parts[0]),...Array.from({length:3},(_,i)=>{
  const random=seeded(916+i*31),positions=[],colors=[],indices=[];
  for(let j=0;j<7+i*2;j++){
   const a=random()*TAU,r=random()*.48,x=Math.cos(a)*r,z=Math.sin(a)*r,b=a+1.57,w=.024+random()*.028,h=(.09+random()*.25)*(1+i*.22),base=positions.length/3,dx=Math.cos(b)*w,dz=Math.sin(b)*w;
   positions.push(x-dx,0,z-dz,x+dx,0,z+dz,x-dx*.65+Math.cos(a)*.09,h*.55,z-dz*.65+Math.sin(a)*.09,x+dx*.65+Math.cos(a)*.09,h*.55,z+dz*.65+Math.sin(a)*.09,x+Math.cos(a)*.25,h,z+Math.sin(a)*.25);
   const v=new T.Color().setRGB(.060+random()*.040,.105+random()*.065,.028+random()*.030);
   for(const k of [.52,.52,.9,.9,1.3])colors.push(v.r*k,v.g*k,v.b*k);
   indices.push(base,base+1,base+2,base+1,base+3,base+2,base+2,base+3,base+4);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setAttribute('forestRoadDistance',new T.BufferAttribute(new Float32Array(positions.length/3),1));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
  const M=nodeMaterials?MeshStandardNodeMaterial:T.MeshStandardMaterial,m=new M({color:0xffffff,vertexColors:true,side:T.DoubleSide,roughness:.96});m.name='Northwood grass tuft '+i;return {g,m};
 })]:oldPlants;
 if(forest)for(const p of plants){p.maxDistance=()=>grassDistance>0?grassDistance*(northQuality?.distanceFade==='on'?1.05:1):0;p.m.color.multiplyScalar(.94);p.forestPlant=true;}
 if(forest)for(const p of plants.slice(models.ferns.length))decorateVegetation(p.m,models.state,nodeMaterials,{leaf:true,grass:true});
 const bake=track.bake;scene.userData.valeBake=bake;
 const applyLeaves=bake?prepareValeGeometry(models,plants):null;
 if(bake){
  bake.bind(groundMat,'ground');
  for(const mat of [...models.materials,...plants.map(p=>p.m)])bake.bind(mat,'prop');
 }
 const wood=sceneryMaterial(0xa6a09a,{map:forest?null:tex[meshData.PSX_Treetrunk[0].texture]}),box=new T.BoxGeometry(1,1,1);
 const wall=sceneryMaterial(0xb3a38b,{map:forest?null:tex[meshData.PSX_Treetrunk[0].texture]}),roof=sceneryMaterial(0x76504a,{map:forest?null:tex.Gravel}),hayMat=sceneryMaterial(0xb7a06a,{map:forest?null:tex.DryGround}),hayGeo=new T.CylinderGeometry(.68,.68,1.35,12).rotateZ(Math.PI/2),windowMat=Standard({color:0xffc182,emissive:0xffad59,emissiveIntensity:1.0}),doorMat=sceneryMaterial(0x4b4239,{map:forest?null:tex[meshData.PSX_Treetrunk[0].texture]});
 const lampMat=Standard({color:0xffd5a2,emissive:0xffa65e,emissiveIntensity:2.1});
 const sun=new T.DirectionalLight(forest?0xd4e3ec:0xb1c8f2,forest?1.14:1.25);
 sun.position.set(...(forest?[67,66,-34]:[-80,100,60]));
 const hemi=new T.HemisphereLight(forest?0xc2d1d9:0xa7b9df,forest?0x525743:0x69734d,forest?1.22:1.3);scene.add(sun,hemi);
 scene.fog=new T.FogExp2(forest?0x9aafb1:0x282e40,forest?(forestAsset.mobile?.012:.0095):.006);
 const {mesh:dome,prepareSky,probeSky}=forest?createForestSky(scene):sky(scene,nodeMaterials);
 const distant=new T.Group();scene.add(distant);
 const environment=forest?createForestEnvironment(scene,sun,hemi,dome,nodeMaterials):null;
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
  const bg=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,fog:true}));bg.name='Northwood distant forest silhouettes';bg.frustumCulled=false;bg.renderOrder=80;distant.add(bg);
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
  terrainQuality.shadowStrength=q.shadows==='off'?0:1;
  forestTrees.setQuality(bake?'off':q.shadows,q.distanceFade==='on');
  distant.visible=q.distanceFade==='on'&&forestTrees.treeSettings.distance>0&&forestTrees.treeSettings.mode!=='noTrees';
  state.billboardDistance=state.treeDistance+(state.treeDistance&&state.fade?40:0);
  const env=environment.set(q,weather);
  if(q.reflections!=='off'&&env&&!scene.environment){if(groundMat.envMap!==env){groundMat.envMap=env;groundMat.needsUpdate=true;}groundMat.envMapIntensity=.32;}
  else if(groundMat.envMap){groundMat.envMap=null;groundMat.needsUpdate=true;}
  scenery.setForestShadows(!bake&&q.shadows!=='off',false,q.shadows==='high'?32:q.shadows==='medium'?24:16);
  for(const m of [groundMat,...models.materials,...plants.map(p=>p.m),...distant.children.map(o=>o.material)])setForestHeightFog(m,q.atmosphere==='high');
  return env;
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
  if(track.fixed){
   // The physics worker asks for a handful of stored colliders at a time.
   // Keep the large visual archive in one place, transfer only fresh grids.
   port1.onmessage=({data:{key,id,tx,tz}})=>{
    const {grid,props}=track.tile(tx,tz,true);
    port1.postMessage({id,key,grid,props},[grid.buffer]);
   };
   collisionWorker={terminate:()=>port1.close()};
   switchOwnership(true);return port2;
  }
  const seed=Array.from(chunks,([key,{grid,props}])=>({key,grid,props}));
  onTerrainFailure=onFailure;
  try{
   collisionWorker=new Worker(new URL('./rural-worker.js?v=northwood32&physicsOnly=1&map='+track.mapId,import.meta.url),{type:'module'});
   collisionWorker.onerror=collisionWorker.onmessageerror=()=>{const fail=onTerrainFailure;if(fail)fail(Error('Collision tile worker failed'));};
   collisionWorker.postMessage({type:'connect',port:port1,seed},[port1]);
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
 const chunks=new Map(),dummy=new T.Object3D(),lights=track.fixed?[]:Array.from({length:3},()=>{const l=new T.PointLight(0xffbb79,0,25,1.8);scene.add(l);return l;});
 const shared=new Set([box,hayGeo,...trees.flat(2).map(p=>p.g),...rock.flat().map(p=>p.g),...log.map(p=>p.g),...plants.map(p=>p.g)]);
 const propsParts=[wood,lampMat,wall,doorMat,windowMat].map(m=>({g:box,m}));
 propsParts.push({g:hayGeo,m:hayMat});
 function batch(part,list,sources,cells){
  if(!list.length||!part.g.attributes.position.count)return;
  const packed=list instanceof Float32Array;
  const mesh=new T.InstancedMesh(part.g,part.m,packed?list.length/16:list.length);
  if(packed)mesh.instanceMatrix.array.set(list);
  else list.forEach(([x,y,z,sx,sy,sz,a],i)=>{
   dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);
   dummy.rotation.set(0,a||0,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
  });
  mesh.computeBoundingSphere();
  sources.push(mesh);scenery.add(part,mesh,cells);
  return mesh;}
 // Interpolate the actual two triangles of the streamed road for projected
 // lights and shadows. The Rapier heightfield shares the same grid.
 let cachedTile;
 function groundHeight(x,z){
  const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE);
  if(!cachedTile||cachedTile.tx!==tx||cachedTile.tz!==tz)cachedTile=chunks.get(tx+','+tz);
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
  g.setAttribute('position',new T.BufferAttribute(p,3));
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  g.setAttribute('surfaceBlend',new T.BufferAttribute(bl,3));
  g.setAttribute('normal',new T.BufferAttribute(norm,3));
  if(forest)g.setAttribute('forestShade',new T.BufferAttribute(data.shade,1));
  g.computeBoundingSphere();
  if(bake){
   // Store the lateral coordinate on terrain vertices. This leaves the
   // fragment shader at 16 samplers on minimum-spec WebGL 2 hardware.
   const cross=new Float32Array(p.length/3);
   for(let j=0;j<=SEG;j++){
    const start=j*(SEG+1),centre=track.center(p[3*start+2]);
    for(let i=start;i<=start+SEG;i++)cross[i]=p[3*i]-centre;
   }
   g.setAttribute('valeCross',new T.BufferAttribute(cross,1));
  }
  const ground=new T.Mesh(g,groundMat);ground.receiveShadow=true;if(bake)ground.renderOrder=2;group.add(ground);
  const updateTerrain=createTerrainLOD(ground,forest?{distances:[42,105],preserveRoad:true}:undefined);
  yield;
  for(const [x,y,z,length,angle] of roofs){
   const m=new T.Mesh(box,roof);m.scale.set(3.05,.17,length);
   m.position.set(x,y,z);m.rotation.z=angle;group.add(m);
  }
  for(const args of signs){sign(group,posts,...args);yield;}
  const sources=[],cells=new Map(),treeCells=new Map(),forestSources=[];
  if(forest){
   for(let i=0;i<trees.length;i++){if(treeLists[i].length)forestSources.push(forestTrees.add(i,treeLists[i]));yield;}
   const lists=rock.map(()=>[]);
   for(let i=0;i<rocks.length;i++)lists[i%rock.length].push(rocks[i]);
   const rockCells=new Map();
   for(let i=0;i<rock.length;i++)for(const p of rock[i]){batch(p,lists[i],sources,rockCells);yield;}
   const small=pebblesParts.map(()=>[]),smallCells=new Map();
   for(const [i,p] of (data.pebbles??[]).entries())small[i%small.length].push(p);
   for(let i=0;i<small.length;i++)for(const p of pebblesParts[i]){batch(p,small[i],sources,smallCells);yield;}
  }else{
   for(let i=0;i<trees.length;i++){for(const p of trees[i]){batch(p,treeLists[i],sources,treeCells);yield;batch(p.far,treeLists[i],sources,treeCells);yield;}}
   for(const p of rock){batch(p,rocks,sources);yield;}for(const p of log){batch(p,logs,sources);yield;}
  }
  const detail=[];for(let i=0;i<plants.length;i++){const m=batch(plants[i],plantLists[i],sources,cells);if(m){detail.push(m);m.visible=false;}yield;}
  const lists=[posts.concat(fences),heads,barns,doors,windows,hay];
  for(let i=0;i<lists.length;i++){batch(propsParts[i],lists[i],sources);yield;}
  group.updateMatrixWorld(true);
  group.traverse(o=>{o.matrixAutoUpdate=o.matrixWorldAutoUpdate=false;});
  scene.add(group);
  const chunk={group,updateTerrain,lights:localLights,tx,tz,detail,sources,forestSources,positions:p,grid,props};
  chunks.set(key,chunk);
  if(!remote)install(key,chunk);
 }
 function* removeChunk(key,c){
  if(cachedTile===c)cachedTile=null;
  chunks.delete(key);
  scene.remove(c.group);
  if(!remote)yield* physics.removeTile(key);
  for(const remove of c.forestSources)remove();
  for(const source of c.sources)retireRenderObject(source);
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
 if(!track.fixed&&typeof Worker!=='undefined'){
  try{
   worker=new Worker(new URL('./rural-worker.js?v=northwood32&map='+track.mapId,import.meta.url),{type:'module'});
   worker.onerror=worker.onmessageerror=stopWorker;
   worker.onmessage=({data})=>{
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
  let key=tx+','+tz;
  if(protect)for(const a of physics.anchors)key+=';'+Math.floor(a.x/TILE)+','+Math.floor(a.z/TILE);
  if(key===last)return;
  last=key;wanted=new Set();pending=[];retire=[];
  function want(i,j){
   const k=i+','+j;
   if(wanted.has(k)||(track.fixed&&!track.hasTile(i,j)))return;
   wanted.add(k);
   if(!chunks.has(k)&&job?.key!==k)pending.push({key:k,tx:i,tz:j});
  }
  for(let j=tz-2;j<=tz+3;j++)for(let i=tx-2;i<=tx+2;i++)want(i,j);
  // A widely separated pack can put a car at the edge of the visual area.
  if(protect)for(const a of physics.anchors){
   const u=Math.floor(a.x/TILE),v=Math.floor(a.z/TILE);
   for(let j=v-1;j<=v+1;j++)for(let i=u-1;i<=u+1;i++)want(i,j);
  }
  if(ready&&!wanted.has(ready.key))ready=null;
  for(const k of chunks.keys())if(!wanted.has(k))retire.push(k);
 }
 function distance(p){
  const x=(p.tx+.5)*TILE,z=(p.tz+.5)*TILE;
  let d=(x-focusX)**2+(z-focusZ)**2;
  for(const a of physics.anchors)d=Math.min(d,(x-a.x)**2+(z-a.z)**2);
  return d;
 }
 function stepJob(sync){
  if(cleanup){if(cleanup.next().done)cleanup=null;return true;}
  if(!remote&&!sync&&physics.pumpProps())return true;
  if(job){
   if(job.it.next().done){
    if(!wanted.has(job.key))retire.push(job.key);
    job=null;stats.completed++;
   }
   return true;
  }
  if(retire.length&&(!pending.length||chunks.size>36)){
   const key=retire.shift(),c=chunks.get(key);
   if(c&&!wanted.has(key)){cleanup=removeChunk(key,c);cleanup.next();}
   return true;
  }
  if(!pending.length){ready=null;return false;}
  pending.sort((a,b)=>distance(a)-distance(b));
  let data;
  if(ready&&(!sync||ready.key===pending[0].key)){
   const i=pending.findIndex(p=>p.key===ready.key);
   if(i>=0){pending.unshift(...pending.splice(i,1));data=ready.tile;stats.workerTiles++;}
   ready=null;
  }
  if(!sync&&!data&&worker){
   if(!inFlight){
    inFlight={wait:0};
    try{worker.postMessage({...pending[0],treeCount:trees.length,plantCount:plants.length});}
    catch{stopWorker();}
   }
   // A stalled worker or a synchronous replay must never starve terrain.
   if(inFlight&&++inFlight.wait<=12)return false;
  }
  const p=pending.shift();
  job={key:p.key,it:createChunk(p.tx,p.tz,data)};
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
 // Only startup, teleport and explicit resets drain the queue synchronously.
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
  detailX=x;detailZ=z;
  for(const c of chunks.values()){
   const d=Math.hypot((c.tx+.5)*TILE-x,(c.tz+.5)*TILE-z);
   for(const m of c.detail)m.visible=d<grassDistance+(forest&&grassDistance>0?TILE*.72:0);
  }
 }
 function setGrassDistance(m){grassDistance=m;if(forest)models.state.grassDistance=m;refreshDetail(detailX,detailZ);}
 function updateStreaming(p,vel){
  physics.updateAnchors(activePositions(),p);
  plan(p.z,p.x,true);
  if(vel){focusX=p.x+vel.x*1.8;focusZ=p.z+vel.z*1.8;}
  pump();
 }
 function updateLights(p,replan=true){if(replan)plan(p.z,p.x,true);refreshDetail(p.x,p.z);dome.position.copy(p);distant.position.set(p.x,forest?p.y:0,p.z);if(!lights.length)return;const a=[...chunks.values()].flatMap(c=>c.lights).sort((a,b)=>(a.x-p.x)**2+(a.z-p.z)**2-((b.x-p.x)**2+(b.z-p.z)**2));lights.forEach((l,i)=>{if(!a[i]){l.intensity=0;return;}l.position.set(a[i].x,a[i].y,a[i].z);l.intensity=83;});}
 stream(track.spawn.z,track.spawn.x);return {mapId:track.mapId,beginRenderFrame,keyLight:sun,setForestQuality,setForestDebug(mode){if(forest)terrainQuality.debug=mode==='shadow'?2:0;},
  setValeProbe(texture){
   if(bake&&groundMat.envMap!==texture){
    groundMat.envMap=texture;groundMat.envMapIntensity=.38;groundMat.needsUpdate=true;
   }
  },
  setShadowLodDistance(m){forestTrees?.setShadowLodDistance(m);},
 updateForestFrame(p,dt,camera=null){if(forest){forestTrees.advance(dt);models.state.roadActive=northQuality?.roadFocus!=='off'&&track.roadInfo(camera?.position.x??p.x,camera?.position.z??p.z).distance<12?1:0;if(models.state.wind)models.state.clock+=dt;if(northQuality?.reflections!=='off'&&track.weather.cover>.01)terrainQuality.clock+=dt;if(!bake)forestTrees.updateShadows(p,camera);}},
  get forestQuality(){return northQuality;},get forestEnvironment(){return environment;},setWorldStyle,prepareSky,probeSky,connectPhysics,disconnectPhysics,setRacers,setGrassDistance,setTrees(options){if(forest){forestTrees.setTrees(options);models.state.treeDistance=options.distance;models.state.billboardDistance=options.distance+(options.distance&&models.state.fade?40:0);distant.visible=!!(models.state.fade&&options.distance&&options.mode!=='noTrees');}else scenery.setTrees(options);},get treeSettings(){return (forest?forestTrees:scenery).treeSettings;},get treeStats(){return (forest?forestTrees:scenery).treeStats;},get shadowStats(){return forestTrees?{...forestTrees.shadowStats,rockTriangles:scenery.treeStats.rockShadowTriangles??0}:null;},groundHeight,updateLights,updateStreaming,stream,plan,pump,get streaming(){return {...stats,remote,activeProps:physics.activeProps,grassDistance,worker:!!worker,collisionWorker:!!collisionWorker,pending:pending.length+(job?1:0)+(cleanup?1:0)+retire.length+(!remote&&physics.pending?1:0),retiring:retire.length,loaded:chunks.size};},chunkCount:()=>chunks.size,assetInfo:{trees:trees.length,plants:plants.length,textures:Object.keys(tex).length},get sceneInfo(){return {tiles:chunks.size,objects:[...chunks.values()].reduce((s,c)=>s+c.group.children.length+c.sources.length,0)}}};
}
