import {surfaces,resolveSurface,createSurfaceWeather} from './surface-physics.js';
import * as T from 'three';
import R from 'rapier';
import {pixelMaterial} from './graphics.js?v=20261226b';
import {createSceneryBatches} from './scenery-batches.js?v=20261226a';
import {meshData,images} from './assets/rural-environment-v1.js';

const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), TAU=Math.PI*2;
const TILE=72, SEG=64, PERIOD=205, ROAD=3.45;
const clamp=T.MathUtils.clamp,mix=T.MathUtils.lerp,smooth=(a,b,x)=>T.MathUtils.smoothstep(x,a,b);
function seeded(n){let s=n|0;return ()=>{s=s+0x6d2b79f5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function hash(n){return seeded(n*7919+9431)();}
function noise(x){const i=Math.floor(x),f=x-i;return mix(hash(i)*2-1,hash(i+1)*2-1,f*f*(3-2*f));}
function field(x,z){return Math.sin(x*.038+z*.017)*.44+Math.sin(z*.049-x*.021)*.33+Math.sin(x*.091+z*.065)*.23;}
export function makeTrack(){
 function center(z){return 21*Math.sin(z*.008)+11*Math.sin(z*.016+1.4)+7*noise(z/150);}
 function slope(z){return (center(z+.2)-center(z-.2))/.4;}
 // Branches are a deterministic chain of split/rejoin route pairs. Both paths
 // are continuous at segment boundaries and share the same junction elevation.
 function branch(z){const id=Math.floor((z-12)/PERIOD),t=(z-12-id*PERIOD)/PERIOD,sign=id%2===0?1:-1;const spread=(39+hash(id+81)*19)*Math.pow(Math.sin(Math.PI*t),2);return center(z)+sign*spread*(.91+.09*Math.sin(t*TAU+id));}
 function branchSlope(z){return (branch(z+.2)-branch(z-.2))/.4;}
 function edge(x,z){return (x-center(z))/Math.sqrt(1+slope(z)**2);}
 function branchEdge(x,z){return (x-branch(z))/Math.sqrt(1+branchSlope(z)**2);}
 function profile(z){return {center:center(z),branch:branch(z),invMain:1/Math.sqrt(1+slope(z)**2),invBranch:1/Math.sqrt(1+branchSlope(z)**2),width:ROAD+.42*Math.sin(z*.041)+.25*Math.sin(z*.015),branchWidth:2.65+.28*Math.sin(z*.027),elev:elevation(z),feature:feature(z)};}
 function roadInfo(x,z,p=profile(z)){const e=(x-p.center)*p.invMain,be=(x-p.branch)*p.invBranch,a=Math.abs(e)-p.width,b=Math.abs(be)-p.branchWidth;return {distance:Math.min(a,b),branch:b<a,offset:b<a?be:e};}
 function bump(z,c,w){const t=(z-c)/w;return Math.abs(t)<1?Math.pow(Math.cos(t*Math.PI*.5),2):0;}
 // Long hills and broad dips cross the route network. Local compact ramps
 // alternate between the two roads, allowing a smoother detour at the split.
 function elevation(z){const id=Math.floor(z/205),u=z-id*205;return 2.8*Math.sin(z*.006)+1.2*Math.sin(z*.019)+.55*Math.sin(z*.036)+(3.1+hash(id+113)*1.8)*bump(u,62,43)-(1.45+hash(id+19)*.9)*bump(u,174,25);}
 function feature(z){const id=Math.floor(z/205),u=z-id*205,c=130+hash(id+227)*9,t=u-c;const width=t<0?13:7.5;return {ramp:(1.25+hash(id+57)*.48)*bump(t,0,width),branch:id%2!==0};}
 function height(x,z,p=profile(z),ri=roadInfo(x,z,p)){
  const g=smooth(.2,12,ri.distance),open=field(x,z);
  const rut=-.035*Math.exp(-Math.pow((Math.abs(ri.offset)-.91)/.45,2));
  const rough=.023*Math.sin(z*.87+x*.19)+.018*Math.sin(z*1.17-x*.31)+.025*Math.sin(z*.57+x*.52);
  const rampX=p.feature.branch?p.branch:p.center,localRamp=p.feature.ramp*Math.exp(-Math.pow((x-rampX)/5.5,4));
  const road=p.elev+localRamp+rough+.047*Math.sin(z*.44)+.040*Math.sin(z*.17)*Math.cos(ri.offset*.48)+.065*Math.sin(z*.11)+rut-.0035*Math.min(Math.abs(ri.offset),4)**2;
  const hills=2.4*Math.sin(x*.033+z*.037)+2.1*Math.sin(z*.026-x*.038)+.55*Math.sin(x*.13+z*.105)+.42*open+.10*Math.sin(x*.74+z*.63)+.08*Math.sin(z*.97-x*.41)+2.5*Math.sin(x*.019+z*.024)*Math.sin(z*.017-x*.014)-2.4*Math.exp(-Math.pow((x-p.center-24*Math.sin(z*.011))/8.5,2))*Math.pow(Math.sin(z*.028),2);
  return road+g*hills;
 }
 const weather=createSurfaceWeather();
 function surface(x,z,speed=0){const r=roadInfo(x,z);return resolveSurface(r.distance<.6?(r.branch?surfaces.gravel:surfaces.dirt):surfaces.grass,weather.wetness,weather.override,speed);}
 function spawnAt(z,x){const useBranch=Number.isFinite(x)&&Math.abs(branchEdge(x,z))<Math.abs(edge(x,z));return {x:useBranch?branch(z):center(z),z,yaw:Math.atan2(useBranch?branchSlope(z):slope(z),1)};}
 return {center,slope,branch,branchSlope,profile,feature,roadInfo,edge,height,surface,weather,spawnAt,spawn:spawnAt(4),period:PERIOD};
}
function loadTexture(key){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const t=new T.Texture(image);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.NearestFilter;t.minFilter=T.LinearMipmapLinearFilter;t.anisotropy=4;t.needsUpdate=true;resolve(t);};image.onerror=()=>reject(Error('Missing rural asset '+key));image.src='data:image/webp;base64,'+images[key];});}
export async function loadRuralAssets(){const entries=await Promise.all(Object.keys(images).map(async k=>[k,await loadTexture(k)]));return Object.fromEntries(entries);}
function material(c,options={}){return pixelMaterial(new T.MeshStandardMaterial({color:c,roughness:.89,...options}),.17);}
function terrainMaterial(tex){
 const m=material(0xffffff,{map:tex.ShortForestGrass,roughness:.94});
 const prev=m.onBeforeCompile,key=m.customProgramCacheKey?.();
 m.onBeforeCompile=function(s,r){prev.call(this,s,r);
  Object.assign(s.uniforms,{nsEarth:{value:tex.DryGround},nsGravel:{value:tex.Gravel},nsWild:{value:tex.WildForestGrass},nsSoil:{value:tex.WildGround}});
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 surfaceBlend;varying vec3 vSurfaceBlend;').replace('#include <begin_vertex>','#include <begin_vertex>\nvSurfaceBlend=surfaceBlend;');
  s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vSurfaceBlend;uniform sampler2D nsEarth,nsGravel,nsWild,nsSoil;').replace('#include <map_fragment>',`
   vec4 meadow=texture2D(map,vMapUv);
   vec4 wild=texture2D(nsWild,vMapUv*.79);
   vec4 soil=texture2D(nsSoil,vMapUv*.87);
   vec4 ground=mix(meadow,mix(wild,soil,.42),vSurfaceBlend.b);
   vec4 dirt=texture2D(nsEarth,vMapUv*1.12);
   vec4 gravel=texture2D(nsGravel,vMapUv*1.25);
   vec4 road=mix(dirt,gravel,vSurfaceBlend.g*.65);
   float macro=.86+.14*sin(vMapUv.x*.38+vMapUv.y*.21)*sin(vMapUv.y*.29-vMapUv.x*.18);ground.rgb*=vec3(.88,.81,.65)*macro;road.rgb*=vec3(.96,.88,.76);diffuseColor*=mix(ground,road,vSurfaceBlend.r);
  `);
 };
 m.customProgramCacheKey=()=>String(key)+'|rural-ground-v1';return m;
}
function makeMeshParts(data,tex){
 return data.map(p=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p.p,3));g.setAttribute('normal',new T.Float32BufferAttribute(p.n,3));g.setAttribute('uv',new T.Float32BufferAttribute(p.uv,2));g.computeBoundingSphere();return {g,m:material(0xffffff,{map:tex[p.texture],side:p.cutout?T.DoubleSide:T.FrontSide,alphaTest:p.cutout?.42:0,emissive:p.cutout?0xffffff:0x000000,emissiveMap:p.cutout?tex[p.texture]:null,emissiveIntensity:p.cutout?.11:0,roughness:.95})};});
}
// Actual source grass/flower cutouts on crossed cards, not solid triangular blades.
function plantGeometry(width,height){const p=[],uv=[],ix=[];for(let i=0;i<3;i++){const a=i*Math.PI/3,dx=Math.cos(a)*width*.5,dz=Math.sin(a)*width*.5,k=p.length/3;p.push(-dx,0,-dz,dx,0,dz,dx,height,dz,-dx,height,-dz);uv.push(0,0,1,0,1,1,0,1);ix.push(k,k+1,k+2,k,k+2,k+3);}const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return g;}
function sky(scene){
 const geo=new T.SphereGeometry(720,48,32),mat=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,depthTest:true,toneMapped:false,vertexShader:'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:`
 varying vec3 dir;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
 float fb(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=mat2(1.6,-1.2,1.2,1.6)*p;a*=.5;}return v;}
 void main(){vec3 d=normalize(dir);float h=max(0.,d.y);vec2 uv=vec2(atan(d.z,d.x)/6.283185+.5,asin(clamp(d.y,-1.,1.))/3.14159+.5);
 vec3 c=mix(vec3(.12,.068,.095),vec3(.012,.023,.066),smoothstep(0.,.66,h));
 float horizon=exp(-h*8.);c+=vec3(.11,.037,.023)*horizon*(.55+.45*sin(uv.x*6.28+.5));
 float cloud=fb(uv*vec2(17.,29.));float band=exp(-pow((d.y-.37-.22*sin(uv.x*6.28+1.2))/.15,2.));float neb=fb(uv*vec2(45.,73.));
 c+=vec3(.075,.085,.15)*band*pow(neb,2.)*1.25;
 float mask=smoothstep(.43,.69,cloud)*smoothstep(.015,.20,h)*(1.-smoothstep(.42,.78,h));c=mix(c,vec3(.13,.075,.123)*(.6+.65*neb),mask*.62);
 vec2 grid=uv*vec2(910.,455.);vec2 cell=floor(grid),q=fract(grid)-.5;float r=hash(cell);float star=(1.-smoothstep(.055,.32,length(q)))*step(.989,r)*smoothstep(.025,.20,h)*(1.-mask*.85);c+=star*mix(vec3(.65,.82,1.),vec3(1.,.80,.55),hash(cell+5.))* .85;
 vec3 moonDir=normalize(vec3(-.25,.25,1.));float md=length(d-moonDir);float moon=1.-smoothstep(.027,.030,md);float cut=1.-smoothstep(.027,.030,length(d-normalize(moonDir+vec3(.012,.004,.003))));float cres=moon*(1.-cut);c+=vec3(.27,.29,.34)*exp(-md*18.)+cres*vec3(1.6,1.3,1.02);
 c=mix(c,vec3(.024,.022,.035),smoothstep(.04,.20,-d.y));gl_FragColor=vec4(c,1.);
 }`});
 const mesh=new T.Mesh(geo,mat);mesh.frustumCulled=false;
 // Draw the procedural sky after opaque geometry so hidden pixels fail depth.
 mesh.renderOrder=100;scene.add(mesh);return mesh;
}

export function buildDistrict(scene,world,track,tex){
 const groundMat=terrainMaterial(tex);
 const scenery=createSceneryBatches(scene);
 // Three updates camera matrices before this hook, including in review mode.
 scene.onBeforeRender=(_renderer,_scene,camera)=>{if(camera.layers.isEnabled(0))scenery.update(camera);};
 const trees=['PSX_Tree1','PSX_Tree2','PSX_Tree3','PSX_Tree4'].map(k=>makeMeshParts(meshData[k],tex));
 const rock=makeMeshParts(meshData.PSX_Rock,tex),log=makeMeshParts(meshData.PSX_Treetrunk,tex);
 const plants=[['GrassMeadow',1.45,.64],['GrassShort',1.7,.30],['GrassTall',.85,.94],['GrassDry',1.3,.76],['meadowAtlas',1.15,.84],['flowerAtlas',1.1,.69],['longAtlas',1.05,.95],['Daisy',.65,.62],['Hazel',1.6,1.05],['Fern',.9,.55],['Buttercup',.68,.64]].map(([k,w,h])=>({g:plantGeometry(w,h),m:material(0xffffff,{map:tex[k],alphaTest:.36,side:T.DoubleSide,emissive:0xffffff,emissiveMap:tex[k],emissiveIntensity:.13,roughness:1})}));
 const wood=material(0xa6a09a,{map:tex[meshData.PSX_Treetrunk[0].texture],roughness:1}),box=new T.BoxGeometry(1,1,1);
 const wall=material(0xb3a38b,{map:tex[meshData.PSX_Treetrunk[0].texture],roughness:1}),roof=material(0x76504a,{map:tex.Gravel,roughness:1}),hayMat=material(0xb7a06a,{map:tex.DryGround,roughness:1}),hayGeo=new T.CylinderGeometry(.68,.68,1.35,12).rotateZ(Math.PI/2),windowMat=new T.MeshStandardMaterial({color:0xffc182,emissive:0xffad59,emissiveIntensity:1.0}),doorMat=material(0x4b4239,{map:tex[meshData.PSX_Treetrunk[0].texture]});
 const lampMat=new T.MeshStandardMaterial({color:0xffd5a2,emissive:0xffa65e,emissiveIntensity:2.1});
 const sun=new T.DirectionalLight(0xb1c8f2,1.25);sun.position.set(-80,100,60);scene.add(sun,new T.HemisphereLight(0xa7b9df,0x69734d,1.3));scene.fog=new T.FogExp2(0x282e40,.006);const dome=sky(scene);
 const distant=new T.Group();scene.add(distant);
 // Low, layered rolling hills keep a broad sky and a recognizable horizon.
 for(let layer=0;layer<3;layer++){const N=180,p=[],ix=[],rad=235+layer*115,rs=seeded(555+layer);let phase=rs()*6;
  for(let i=0;i<=N;i++){const a=i/N*TAU,h=6+layer*7+9*Math.sin(a*4+phase)**2+5*Math.sin(a*9+phase)**2+rs()*1.5;p.push(Math.cos(a)*rad,-15,Math.sin(a)*rad,Math.cos(a)*rad,h,Math.sin(a)*rad);if(i<N){const k=i*2;ix.push(k,k+1,k+2,k+1,k+3,k+2);}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(ix);const m=new T.MeshBasicMaterial({color:[0x1d2b2c,0x293449,0x35384b][layer],side:T.DoubleSide,fog:false});const mesh=new T.Mesh(g,m);mesh.renderOrder=-80+layer;distant.add(mesh);}
 const chunks=new Map(),dummy=new T.Object3D(),lights=Array.from({length:3},()=>{const l=new T.PointLight(0xffbb79,0,25,1.8);scene.add(l);return l;});
 const shared=new Set([box,hayGeo,...trees.flat().map(p=>p.g),...rock.map(p=>p.g),...log.map(p=>p.g),...plants.map(p=>p.g)]);
 function batch(group,part,list,sources){if(!list.length||!part.g.attributes.position.count)return;const mesh=new T.InstancedMesh(part.g,part.m,list.length);list.forEach(([x,y,z,sx,sy,sz,a],i)=>{dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);dummy.rotation.set(0,a||0,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.computeBoundingSphere();
  if(sources){sources.push(mesh);scenery.add(part,mesh);}
  else group.add(mesh);
  return mesh;}
 // Interpolate the actual two triangles of the streamed road for projected
 // light and shadows. Physics and procedural generation still use track.height.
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
 // Every terrain tile uses the same topology. Keep a separate GPU attribute
 // per geometry so unloading a tile cannot delete another tile's index buffer.
 const indices=new Uint32Array(SEG*SEG*6);
 for(let j=0;j<SEG;j++)for(let i=0;i<SEG;i++){
  const a=j*(SEG+1)+i,b=a+SEG+1;
  indices.set([a,b,a+1,a+1,b,b+1],(j*SEG+i)*6);
 }
 function* terrain(tx,tz){
  // Sample an expanded grid once. Reuse road profiles across rows and use the
  // same neighbouring samples for normals, including the tile boundaries.
  const n=SEG+1,stride=n+2,delta=TILE/SEG,x0=tx*TILE,z0=tz*TILE;
  const heights=new Float32Array(stride*stride),p=new Float32Array(n*n*3),uv=new Float32Array(n*n*2),bl=new Float32Array(n*n*3),norm=new Float32Array(n*n*3);
  for(let j=-1;j<=SEG+1;j++){const z=z0+j*delta,pr=track.profile(z);
   for(let i=-1;i<=SEG+1;i++){const x=x0+i*delta,ri=track.roadInfo(x,z,pr),y=track.height(x,z,pr,ri);heights[(j+1)*stride+i+1]=y;
    if(i<0||j<0||i>SEG||j>SEG)continue;
    const k=j*n+i,f=field(x,z),noisy=ri.distance+.14*Math.sin(x*2.7+z*1.9)+.12*Math.sin(z*3.1);
    p.set([x,y,z],k*3);uv.set([x/2.7,z/2.7],k*2);bl.set([1-smooth(-.32,1.12,noisy),ri.branch?.84:.19+.14*Math.sin(z*.08),smooth(-.4,.62,f)],k*3);
   }
   if((j+1)%4===0)yield;
  }
  for(let j=0;j<n;j++){for(let i=0;i<n;i++){const k=(j+1)*stride+i+1,dx=heights[k-1]-heights[k+1],dz=heights[k-stride]-heights[k+stride],dy=2*delta,len=Math.hypot(dx,dy,dz);norm.set([dx/len,dy/len,dz/len],(j*n+i)*3);}if(j%12===0)yield;}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setAttribute('surfaceBlend',new T.BufferAttribute(bl,3));g.setAttribute('normal',new T.BufferAttribute(norm,3));g.setIndex(new T.BufferAttribute(indices,1));g.computeBoundingSphere();return g;
 }
 function sign(group,x,z,side){const y=track.height(x,z),c=document.createElement('canvas');c.width=256;c.height=128;const ctx=c.getContext('2d');ctx.fillStyle='#775538';ctx.fillRect(0,0,256,128);ctx.strokeStyle='#c2b297';ctx.lineWidth=5;ctx.strokeRect(5,5,246,118);ctx.fillStyle='#f0e2b9';ctx.font='bold 28px monospace';ctx.textAlign='center';ctx.fillText('FARM ROAD',128,46);ctx.font='25px monospace';ctx.fillText(side>0?'TRACK  >>>':'<<<  TRACK',128,88);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;
  const m=new T.MeshStandardMaterial({map:t,side:T.DoubleSide,roughness:1,emissiveMap:t,emissive:0xffffff,emissiveIntensity:.13});const o=new T.Mesh(new T.PlaneGeometry(1.7,.85),m);o.position.set(x,y+1.46,z);o.rotation.y=Math.PI+Math.atan(track.slope(z));o.userData.ownedMat=true;group.add(o);batch(group,{g:box,m:wood},[[x,y+.64,z,.12,1.28,.12,0]]);
 }
 function* createChunk(tx,tz){const key=tx+','+tz,r=seeded(tx*73856093^tz*19349663^867),group=new T.Group(),colliders=[],localLights=[];scene.add(group);
  const g=yield* terrain(tx,tz),ground=new T.Mesh(g,groundMat);ground.receiveShadow=true;group.add(ground);
  colliders.push(world.createCollider(R.ColliderDesc.trimesh(g.attributes.position.array,indices).setFriction(.92)));yield;
  const x0=tx*TILE,z0=tz*TILE,treeLists=trees.map(()=>[]),plantLists=plants.map(()=>[]),rocks=[],logs=[],fences=[],posts=[],heads=[],barns=[],roofs=[],doors=[],windows=[],hay=[];
  const solid=(x,y,z,rad,h)=>{colliders.push(world.createCollider(R.ColliderDesc.cylinder(h*.5,rad).setTranslation(x,y+h*.5,z).setFriction(.75)));};
  // A repeated but non-uniform sequence of roadside scenes, groves and open pasture.
  // Candidate locations are deterministic in each tile; minimum spacing avoids
  // a thicket of overlapping trunks. Roads remain clear on either branch.
  const occupied=[];
  function treeAt(x,z,s){if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE||track.roadInfo(x,z).distance<2.7||occupied.some(p=>(p[0]-x)**2+(p[1]-z)**2<8))return;const y=track.height(x,z),type=Math.floor(r()*trees.length);treeLists[type].push([x,y-.08,z,s*(.88+r()*.24),s,s,r()*TAU]);occupied.push([x,z]);solid(x,y,z,.16+s*.018,s*.8);}
  for(let i=0;i<145;i++){if(i%18===0)yield;const x=x0+r()*TILE,z=z0+r()*TILE,ri=track.roadInfo(x,z),f=field(x,z);if(ri.distance<2.7)continue;
   if(r()<.07){const y=track.height(x,z),s=.35+r()*.72;rocks.push([x,y,z,s,s,s,r()*TAU]);if(s>.73)solid(x,y,z,s*.43,s*.60);continue;}
   const grove=smooth(-.04,.65,f)*.75,verge=ri.distance<14?.36*(.65+.35*Math.sin(z*.065)**2):0;
   if(r()<Math.max(grove,verge))treeAt(x,z,5.6+r()*7.8);
  }
  // Strong silhouette clusters at irregular positions beside the road.
  for(let id=Math.floor(z0/42)-1;id<=Math.ceil((z0+TILE)/42);id++){const rr=seeded(id*1583+31),z=id*42+12+rr()*14,side=rr()>.5?1:-1,c=track.center(z)+side*(12+rr()*9);for(let n=0;n<11;n++){const a=rr()*TAU,rad=rr()*10;treeAt(c+Math.cos(a)*rad,z+Math.sin(a)*rad,5+rr()*7);}}
  for(let i=0;i<1170;i++){if(i%60===0)yield;const x=x0+r()*TILE,z=z0+r()*TILE,d=track.roadInfo(x,z).distance,f=field(x,z),patch=.5+.5*Math.sin(x*.36+z*.21)*Math.sin(z*.29-x*.22);if(d<.40||r()>(d<7?.98:.32+.34*f+.25*patch))continue;
   let type=Math.floor(r()*7);if(r()<.19)type=7+Math.floor(r()*4);if(d<1.6&&type===8)type=1;
   const y=track.height(x,z),s=.8+r()*.95;plantLists[type].push([x,y-.04,z,s,s*(d<2?.68:1),s,r()*TAU]);
  }
  if(r()<.42){const x=x0+10+r()*(TILE-20),z=z0+10+r()*(TILE-20),d=track.roadInfo(x,z).distance;if(d>8){const y=track.height(x,z),s=.8+r()*.7;logs.push([x,y,z,s,s,s,r()*TAU]);}}
  yield;
  // Short farm fences form obstacles with deliberate openings, not corridor walls.
  if(r()<.6){const z=z0+10+r()*(TILE-20),x=x0+10+r()*(TILE-20),a=r()*TAU;for(let i=0;i<6;i++){const px=x+Math.sin(a)*i*2.0,pz=z+Math.cos(a)*i*2.0;if(px>=x0+TILE-1||px<=x0+1||pz>=z0+TILE-1||pz<=z0+1||track.roadInfo(px,pz).distance<5)continue;const y=track.height(px,pz);posts.push([px,y+.53,pz,.14,1.06,.14,a]);solid(px,y,pz,.095,.85);if(i<5&&track.roadInfo(px+Math.sin(a)*2,pz+Math.cos(a)*2).distance>5){const x2=px+Math.sin(a)*2,z2=pz+Math.cos(a)*2,yy=(y+track.height(x2,z2))*.5;for(const h of [.37,.76])fences.push([(px+x2)*.5,yy+h,(pz+z2)*.5,.11,.14,2,a]);const q=new T.Quaternion().setFromAxisAngle(V(0,1,0),a);colliders.push(world.createCollider(R.ColliderDesc.cuboid(.07,.41,1).setTranslation((px+x2)*.5,yy+.48,(pz+z2)*.5).setRotation(q).setFriction(.55)));}}}
  yield;
  // Farmstead landmarks: timber outbuilding, pitched roof, lit window,
  // hay bales and a short fence. One side stays open for cross-country shortcuts.
  for(let id=Math.floor((z0-38)/116)-1;id<=Math.ceil((z0+TILE-38)/116);id++){
   const z=id*116+38,side=id%2===0?-1:1,x=track.center(z)+side*(18+hash(id+42)*5);
   if(x<x0+3||x>=x0+TILE-3||z<z0+3||z>=z0+TILE-3||track.roadInfo(x,z).distance<8)continue;
   const y=track.height(x,z),w=5.1,l=7.1,h=2.6;
   barns.push([x,y+h*.5,z,w,h,l,0]);doors.push([x,y+1.05,z-l*.5-.035,1.65,2.1,.07,0]);windows.push([x+1.62,y+1.68,z-l*.5-.045,.69,.70,.08,0]);
   // Roof pieces share a mesh and use a local pitched X/Y cross-section.
   for(const s of [-1,1]){const m=new T.Mesh(box,roof);m.scale.set(3.05,.17,l+.7);m.position.set(x+s*1.37,y+h+.57,z);m.rotation.z=-s*.39;group.add(m);}
   colliders.push(world.createCollider(R.ColliderDesc.cuboid(w*.5,h*.5,l*.5).setTranslation(x,y+h*.5,z).setFriction(.65)));
   localLights.push({x:x+1.65,y:y+2.2,z:z-l*.5-1});
   for(let j=0;j<4;j++){const hx=x+side*(4+j*1.75),hz=z+3+(j%2)*2,hy=track.height(hx,hz);if(track.roadInfo(hx,hz).distance>4){hay.push([hx,hy+.65,hz,1,1,1,r()*TAU]);solid(hx,hy,hz,.65,1.25);}}
   for(let j=0;j<7;j++){const px=x-side*4,pz=z-6+j*1.8,py=track.height(px,pz);if(track.roadInfo(px,pz).distance<2)continue;posts.push([px,py+.53,pz,.14,1.06,.14,0]);solid(px,py,pz,.09,.9);if(j<6&&j!==3)for(const h of [.37,.76])fences.push([px,py+h,pz+.9,.12,.13,1.8,0]);}
  }
  yield;
  // Utility poles stand intermittently at the verge, creating depth and scale.
  for(let id=Math.floor(z0/27)-1;id<=Math.ceil((z0+TILE)/27);id++){const z=id*27+9,x=track.center(z)-8.5;if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE||track.roadInfo(x,z).distance<2)continue;const y=track.height(x,z);posts.push([x,y+2.8,z,.18,5.6,.18,0],[x,y+5.25,z,1.65,.12,.13,0]);solid(x,y,z,.12,5.6);}
  // Sign and a warm lamp at the approach to each split.
  for(let id=Math.floor((z0-12)/PERIOD)-1;id<=Math.ceil((z0+TILE-12)/PERIOD);id++){const z=12+id*PERIOD+25,side=id%2===0?1:-1,x=track.center(z)-side*5.1;if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE)continue;sign(group,x,z,side);const y=track.height(x,z);posts.push([x-1.1,y+2.55,z,.15,5.1,.15,0]);heads.push([x-1.1,y+5.14,z,.31,.22,.35,0]);localLights.push({x:x-1.1,y:y+5,z});}
  const sources=[];
  for(let i=0;i<trees.length;i++){for(const p of trees[i]){batch(group,p,treeLists[i],sources);yield;}}
  for(const p of rock){batch(group,p,rocks,sources);yield;}for(const p of log){batch(group,p,logs,sources);yield;}
  const detail=[];for(let i=0;i<plants.length;i++){const m=batch(group,plants[i],plantLists[i],sources);if(m){detail.push(m);m.visible=false;}yield;}
  for(const [g,m,list] of [[box,wood,posts],[box,wood,fences],[box,lampMat,heads],[box,wall,barns],[box,doorMat,doors],[box,windowMat,windows],[hayGeo,hayMat,hay]]){batch(group,{g,m},list);yield;}
  chunks.set(key,{group,colliders,lights:localLights,tx,tz,detail,sources,positions:g.attributes.position.array});

 }
 function removeChunk(key,c){
  if(cachedTile===c)cachedTile=null;
  for(const source of c.sources)source.dispose();
  for(const collider of c.colliders)world.removeCollider(collider,false);c.group.traverse(o=>{if(o.geometry&&!shared.has(o.geometry))o.geometry.dispose();if(o.userData.ownedMat){o.material.map.dispose();o.material.dispose();}if(o.isInstancedMesh)o.dispose();});scene.remove(c.group);chunks.delete(key);}
 // At runtime only small resumable jobs run on the render thread. A two-tile
 // halo gives more than five seconds of lead time even at the speed limit.
 let last='',wanted=new Set(),pending=[],job=null,retire=[],focusX=0,focusZ=0,stats={slices:0,completed:0,maxSliceMs:0,maxPumpMs:0};
 function plan(z,x=track.center(z)){
  focusX=x;focusZ=z;const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE),key=tx+','+tz;if(key===last)return;last=key;wanted=new Set();pending=[];retire=[];
  for(let j=tz-2;j<=tz+3;j++)for(let i=tx-2;i<=tx+2;i++){const k=i+','+j;wanted.add(k);if(!chunks.has(k)&&job?.key!==k)pending.push({key:k,tx:i,tz:j});}
  // Keep the immediate old halo until replacement work is ready; unload
  // incrementally as well, never tear down a whole row in the same frame.
  for(const [k,c] of chunks)if(!wanted.has(k))retire.push(k);
 }
 function sortPending(){pending.sort((a,b)=>((a.tx+.5)*TILE-focusX)**2+((a.tz+.5)*TILE-focusZ)**2-(((b.tx+.5)*TILE-focusX)**2+((b.tz+.5)*TILE-focusZ)**2));}
 function stepJob(){
  if(!job){if(!pending.length)return false;sortPending();const p=pending.shift();job={key:p.key,it:createChunk(p.tx,p.tz)};}
  const done=job.it.next().done;
  if(done){if(!wanted.has(job.key))retire.push(job.key);job=null;stats.completed++;}
  return true;
 }
 function pump(budget=2.2){
  const begin=performance.now();let work=0;
  while(performance.now()-begin<budget&&work<64){
   const t=performance.now();
   if(retire.length&&(!pending.length&&!job||chunks.size>36)){const k=retire.shift(),c=chunks.get(k);if(c&&!wanted.has(k))removeChunk(k,c);}
   else if(!stepJob())break;
   stats.maxSliceMs=Math.max(stats.maxSliceMs,performance.now()-t);stats.slices++;work++;
  }
  stats.maxPumpMs=Math.max(stats.maxPumpMs,performance.now()-begin);return work;
 }
 // Only explicit loading / teleport / test paths use the synchronous drain.
 function stream(z,x=track.center(z)){plan(z,x);while(stepJob()){}for(const k of retire){const c=chunks.get(k);if(c&&!wanted.has(k))removeChunk(k,c);}retire=[];refreshDetail(x,z);}
 function refreshDetail(x,z){for(const c of chunks.values()){const d=Math.hypot((c.tx+.5)*TILE-x,(c.tz+.5)*TILE-z);for(const m of c.detail)m.visible=d<175;}}
 function updateStreaming(p,vel){plan(p.z,p.x);if(vel){focusX=p.x+vel.x*1.8;focusZ=p.z+vel.z*1.8;}pump();}
 function updateLights(p,replan=true){if(replan)plan(p.z,p.x);refreshDetail(p.x,p.z);dome.position.copy(p);distant.position.set(p.x,0,p.z);const a=[...chunks.values()].flatMap(c=>c.lights).sort((a,b)=>(a.x-p.x)**2+(a.z-p.z)**2-((b.x-p.x)**2+(b.z-p.z)**2));lights.forEach((l,i)=>{if(!a[i]){l.intensity=0;return;}l.position.set(a[i].x,a[i].y,a[i].z);l.intensity=83;});}
 stream(track.spawn.z,track.spawn.x);return {keyLight:sun,groundHeight,updateLights,updateStreaming,stream,plan,pump,get streaming(){return {...stats,pending:pending.length+(job?1:0),retiring:retire.length,loaded:chunks.size};},chunkCount:()=>chunks.size,assetInfo:{trees:trees.length,plants:plants.length,textures:Object.keys(tex).length},get sceneInfo(){return {tiles:chunks.size,objects:[...chunks.values()].reduce((s,c)=>s+c.group.children.length+c.sources.length,0)}}};
}
