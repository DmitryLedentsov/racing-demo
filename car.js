import {deriveChassisHull} from './chassis-hull.js';
import {attachBodyWeather,createBodyWeather} from './body-weather.js';
import {profileFor,vehicleSpecs} from './vehicle-specs.js?v=cars2';
import {addImpalaGlass} from './racing-glass.js?v=wg1';
import {createBeamGrid,createRivalGlows} from './rival-effects.js?v=wgperf1';
import {prepareRival} from './rival-geometry.js?v=api3';
import {carStandardMaterial,nodeLamp} from './car-node-materials.js?v=drive3';
import {createBeamMaterial} from './effect-materials.js';
import {createRivalLOD} from './rival-lod.js?v=api3';
import * as T from 'three';
import {scratchMaterial} from './damage.js?v=physics-audit1';
import {readCar,modelYaw,wheelName,splitAxles,diffuseMap,importedLampPositions} from './car-import.js?v=cars2';
import {detailCivilAtlas,impalaLampMaterial,findImpalaLampPositions} from './impala-lamps.js?v=drive2';
import {pixelMaterial} from './world-shaders.js?v=native1';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
// Bind the emitting lens itself to the same channel as its light and damage.
function importedLamp(mat,levels,head){
 if(mat.isNodeMaterial){nodeLamp(mat,levels,head);return;}
 const previous=mat.onBeforeCompile,key=mat.customProgramCacheKey();
 const rgb=head?'vec3(1.,.81,.55)':'vec3(1.,.012,.003)';
 mat.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  shader.uniforms.lensLevel=head?levels.head:levels.tail;
  shader.uniforms.lensHealth=levels.health;
  shader.vertexShader='varying float lensSide;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlensSide=position.x;');
  shader.fragmentShader='varying float lensSide; uniform float lensLevel; uniform vec4 lensHealth;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
    vec2 health=lensHealth.${head?'xy':'zw'};
    totalEmissiveRadiance+=${rgb}*lensLevel*(lensSide<0.?health.x:health.y);`);
 };
 mat.customProgramCacheKey=()=>key+'|lens-'+head;
}
const frontLens=name=>/headlights?$|_head_light_|glass[LR]HL_(?:lights_)?glass_|bumperFb_detail_glass_clear_/i.test(name);
const redBrakeMesh=name=>/brakelights|_tail_light_lod0_/i.test(name);
function box(parent,m,w,h,d,x,y,z){const a=new T.Mesh(new T.BoxGeometry(w,h,d),m);a.position.set(x,y,z);a.castShadow=true;a.receiveShadow=true;parent.add(a);return a;}
function shell(parent,m,sections){
 // Outward winding keeps the shared paint material single-sided.
 const p=[],indices=[];for(const [z,y,w] of sections){for(const [x,h] of [[-w,y-.25],[-w,y],[-w*.84,y+.13],[w*.84,y+.13],[w,y],[w,y-.25]])p.push(x,h,z);}
 for(let k=0;k<sections.length-1;k++)for(let j=0;j<6;j++){const a=k*6+j,b=k*6+(j+1)%6;indices.push(a,a+6,b,b,a+6,b+6);}
 for(let i=1;i<5;i++){indices.push(0,i,i+1);const e=(sections.length-1)*6;indices.push(e,e+i+1,e+i);}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(indices);g.computeVertexNormals();const mesh=new T.Mesh(g,m);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function glassCabin(parent,paint,glass){
 const coords=[[-.84,.30,-1.15],[.84,.30,-1.15],[.84,.30,.86],[-.84,.30,.86],[-.66,.92,-.77],[.66,.92,-.77],[.62,.92,.19],[-.62,.92,.19]];
 function face(ids,mat,twoSided=false){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(ids.flatMap(i=>coords[i]),3));g.setIndex([0,2,1,0,3,2]);g.computeVertexNormals();if(twoSided)mat.side=T.DoubleSide;const m=new T.Mesh(g,mat);parent.add(m);}
 face([0,1,5,4],glass,true);face([3,7,6,2],glass,true);face([0,4,7,3],glass,true);face([1,2,6,5],glass,true);face([4,5,6,7],paint);
 for(const [a,b] of [[0,4],[1,5],[2,6],[3,7],[4,5],[5,6],[6,7],[7,4]]){const p=V(...coords[a]),q=V(...coords[b]),d=q.clone().sub(p);const mesh=box(parent,paint,.07,d.length(),.07,...p.clone().add(q).multiplyScalar(.5).toArray());mesh.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());}
 for(const s of [-1,1])box(parent,paint,.07,.63,.07,s*.73,.62,-.3).rotation.z=s*.16;
}
function reflectionSky(){const c=document.createElement('canvas');c.width=512;c.height=256;const g=c.getContext('2d');const grad=g.createLinearGradient(0,0,0,256);grad.addColorStop(0,'#536b94');grad.addColorStop(.38,'#3b4e6a');grad.addColorStop(.52,'#242a3b');grad.addColorStop(.65,'#131822');grad.addColorStop(1,'#141920');g.fillStyle=grad;g.fillRect(0,0,512,256);for(const x of [105,385]){const a=g.createRadialGradient(x,65,0,x,65,90);a.addColorStop(0,'rgba(215,230,252,.63)');a.addColorStop(.2,'rgba(146,177,223,.2)');a.addColorStop(1,'rgba(146,177,223,0)');g.fillStyle=a;g.fillRect(0,0,512,256);}const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.mapping=T.EquirectangularReflectionMapping;return t;}
// Reuse the terrain-following contact plane. The canvas is generated only
// once per model, with the tire positions taken from its wheel pivots.
function contactMap(width,length,wheels){
 const canvas=document.createElement('canvas');
 canvas.width=128;canvas.height=256;
 const ctx=canvas.getContext('2d');
 ctx.translate(64,128);ctx.scale(128/width,256/length);
 function shade(x,z,rx,rz,opacity){
  ctx.save();ctx.translate(x,z);ctx.scale(rx,rz);
  const g=ctx.createRadialGradient(0,0,.14,0,0,1);
  g.addColorStop(0,'rgba(0,0,0,'+opacity+')');
  g.addColorStop(.58,'rgba(0,0,0,'+opacity*.68+')');
  g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
 }
 for(const z of [-.21,0,.21])shade(0,z*length,width*.42,length*.275,.86);
 for(const {mount} of wheels)shade(mount.x,mount.z,.42,.49,.98);
 return new T.CanvasTexture(canvas);
}
export function createCar(scene,vehicle,groundHeight=vehicle.track.height,nodeMaterials=false){
 const standard=parameters=>{const m=new T.MeshStandardMaterial(parameters);return nodeMaterials?carStandardMaterial(m):m;};
 const M=(color,roughness=.5,metalness=.2)=>pixelMaterial(standard({color,roughness,metalness}));
 const emissive=(c,i)=>standard({color:c,emissive:c,emissiveIntensity:i,roughness:.5});
 const root=new T.Group();scene.add(root);const shellGroup=new T.Group();root.add(shellGroup);let custom=null;const env=reflectionSky();
 const paint=M(0x9d322d,.38,.35), trim=M(0x252229,.8,.15), chrome=M(0x8e8b81,.36,.66), glass=M(0x152328,.23,.55),head=emissive(0xffe6bc,2.1),tail=emissive(0xda1b10,2.3),reverse=emissive(0xffd7ab,.02);
 shell(shellGroup,paint,[[-2.06,.12,.76],[-1.88,.27,.87],[-1.20,.34,.92],[.7,.32,.91],[1.68,.22,.85],[2.04,.12,.77]]);
 glassCabin(shellGroup,paint,glass);
 box(shellGroup,trim,1.78,.17,4.0,0,-.17,0);box(shellGroup,chrome,1.81,.12,.17,0,-.07,-2.07);box(shellGroup,chrome,1.74,.12,.15,0,-.07,2.07);
 for(const s of [-1,1]){
  box(shellGroup,head,.47,.18,.09,s*.56,.16,2.066);box(shellGroup,tail,.47,.19,.09,s*.57,.17,-2.085);box(shellGroup,reverse,.13,.14,.10,s*.22,.16,-2.085);
  box(shellGroup,trim,.08,.07,2.4,s*.92,.05,-.10);box(shellGroup,trim,.055,.05,.22,s*.92,.24,-.26);
  box(shellGroup,paint,.26,.12,.21,s*1.01,.48,.56);box(shellGroup,glass,.09,.08,.17,s*1.14,.48,.56);
 }
 for(let i=0;i<5;i++)box(shellGroup,trim,.74,.018,.05,0,.14+i*.03,2.10);
 box(shellGroup,trim,.65,.16,.03,0,.09,-2.11);box(shellGroup,chrome,.53,.105,.04,0,.09,-2.14);
 const wheels=[],wheelGeo=new T.CylinderGeometry(.34,.34,.22,28,2);wheelGeo.rotateZ(Math.PI/2);const tire=M(0x15141a,.95,.03),rim=M(0x908b80,.42,.8),hub=M(0x38383c,.45,.6);
 for(let i=0;i<4;i++){const steer=new T.Group();root.add(steer);const spin=new T.Group();steer.add(spin);const mesh=new T.Mesh(wheelGeo,tire);mesh.castShadow=true;spin.add(mesh);const r=new T.Mesh(new T.CylinderGeometry(.218,.218,.231,24),rim);r.rotation.z=Math.PI/2;spin.add(r);
  for(const s of [-1,1]){const rr=new T.Mesh(new T.CylinderGeometry(.165,.165,.016,24),hub);rr.rotation.z=Math.PI/2;rr.position.x=s*.125;spin.add(rr);for(let n=0;n<6;n++){const a=n*Math.PI/3,sp=box(spin,rim,.018,.145,.034,s*.135,Math.cos(a)*.078,Math.sin(a)*.078);sp.rotation.x=a;}const center=new T.Mesh(new T.CylinderGeometry(.061,.061,.018,12),rim);center.rotation.z=Math.PI/2;center.position.x=s*.145;spin.add(center);}
  wheels.push({steer,spin});
 }
 // Contact shadow independent of the global shadow map.
 const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d'),d=g.createRadialGradient(32,32,1,32,32,30);d.addColorStop(0,'rgba(0,0,0,.91)');d.addColorStop(.55,'rgba(0,0,0,.70)');d.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=d;g.fillRect(0,0,64,64);const shadowGeo=new T.PlaneGeometry(3.1,5.4,8,12).rotateX(-Math.PI/2),shadowLocal=shadowGeo.attributes.position.array.slice();const shadow=new T.Mesh(shadowGeo,new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));scene.add(shadow);let shadowWidth=1,shadowLength=1;
 // The projected shadows have world-space vertex positions. Refresh their
 // bounds along with the deformation so both renderers can frustum-cull them.
 function updateContactSurface(geometry,local,pose,yaw,sx=1,sz=1){
  const cs=Math.cos(yaw),sn=Math.sin(yaw),positions=geometry.attributes.position;
  let minY=Infinity,maxY=-Infinity;
  for(let i=0;i<positions.count;i++){
   const a=local[i*3]*sx,b=local[i*3+2]*sz,x=pose.p.x+a*cs+b*sn,z=pose.p.z-a*sn+b*cs,y=groundHeight(x,z)+.085;
   positions.setXYZ(i,x,y,z);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  positions.needsUpdate=true;
  const sphere=geometry.boundingSphere??=new T.Sphere();
  sphere.center.set(pose.p.x,(minY+maxY)/2,pose.p.z);
  sphere.radius=Math.hypot(geometry.parameters.width*sx*.5,geometry.parameters.height*sz*.5,(maxY-minY)*.5)+.01;
 }
 const originalContact=shadow.material.map;
 const contacts=[];
 let contactEnabled=false;
 function registerContact(mesh,owner,width,length){
  const entry={mesh,owner,width,length,mask:null};
  contacts.push(entry);
  return entry;
 }
 const playerContact=registerContact(shadow,vehicle,3.1,5.4);
 function refreshContact(entry){
  const {mesh,owner,width,length}=entry;
  entry.mask?.dispose();entry.mask=null;
  if(contactEnabled)entry.mask=contactMap(width,length,owner.wheels.filter(w=>!w.detached));
  mesh.material.map=entry.mask||originalContact;
 }
 function setContact(on){
  if(on===contactEnabled)return;
  contactEnabled=on;
  contacts.forEach(refreshContact);
 }
 const lamps=[];for(const s of [-1,1]){const l=new T.SpotLight(0xffe5b6,145,44,.30,.68,1.65);l.position.set(s*.58,.19,2.02);l.target.position.set(s*.85,-.65,19);root.add(l,l.target);lamps.push(l);}
 const brakeLight=new T.PointLight(0xff200c,14,7,2);brakeLight.position.set(0,.15,-2.0);root.add(brakeLight);
 const rearLamps=[-1,1].map(()=>{const l=new T.PointLight(0xff1808,0,6.5,2);root.add(l);return l;});
 const rivalSpots=Array.from({length:4},()=>{const l=new T.SpotLight(0xffe6b9,0,32,.37,.77,1.7);scene.add(l,l.target);return l;});
 const visualHealth=vehicle.lampHealth.clone(),visualScars=vehicle.scars.map(s=>s.clone());
 const lampLevels={health:{value:visualHealth},head:{value:0},tail:{value:0},reverse:{value:0}};let lights=!vehicle.track?.fixed&&vehicle.track?.mapId!=='forest',rivalLights=!vehicle.track?.fixed&&vehicle.track?.mapId!=='forest';
 function update(pose,input,state=vehicle){visualHealth.copy(state.lampHealth);state.scars.forEach((s,i)=>visualScars[i].copy(s));root.position.copy(pose.p);root.quaternion.copy(pose.q);for(let i=0;i<4;i++){
   const w=state.wheels[i],steer=custom?custom.wheels[i]:wheels[i].steer;
   steer.position.copy(w.mount);steer.position.y-=pose.lengths[i];
   steer.rotation.y=w.angle;
   if(custom)steer.rotation.z=Math.sign(w.mount.x)*.23*w.wear;
   steer.children[0].rotation.x=pose.rotations[i];
  }
  const yaw=new T.Euler().setFromQuaternion(pose.q,'YXZ').y;updateContactSurface(shadowGeo,shadowLocal,pose,yaw,shadowWidth,shadowLength);shadow.material.opacity=state.wheels.some(w=>w.contact)?1:.35;
  const vel=state.velocity??vehicle.body.linvel(),forward=V(0,0,1).applyQuaternion(pose.q);const speed=vel.x*forward.x+vel.y*forward.y+vel.z*forward.z;const braking=!!(input.hand||(input.reverse&&speed>1.2)||(input.gas&&speed< -1.2));const reversing=state.gear<0;tail.emissiveIntensity=braking?3.5:1.4;reverse.emissiveIntensity=reversing?1.8:.02;brakeLight.intensity=custom?0:(braking?26:lights?7:0);for(let i=0;i<2;i++){
   rearLamps[i].intensity=custom?.lens?.tail[i]?(braking?.95:lights?.18:0)*state.lampHealth.getComponent(i+2):0;
   lamps[i].intensity=lights?145*state.lampHealth.getComponent(i):0;
   if(vehicle.track?.fixed||vehicle.track?.mapId==='forest')lamps[i].visible=lights;
  }head.emissiveIntensity=lights?2.1:.04;lampLevels.head.value=lights?3.2:0;lampLevels.tail.value=braking?4:lights?1.1:0;lampLevels.reverse.value=reversing?1.8:0;}
 async function loadModel(files,beforeReplace,bundled=false,modelId=null){
  const {fbx,obj,tex,emit,missing,missingFiles}=await readCar(files);
  const profile=profileFor(modelId??fbx.name,files),spec=vehicleSpecs[profile],impala=profile==='impala';
  const aabb=new T.Box3().setFromObject(obj,true),size=aabb.getSize(V()),center=aabb.getCenter(V());
  if(!Number.isFinite(size.length())||size.length()<.001)throw Error('Invalid FBX bounds');
  const length=spec?.length??4.2,scale=length/Math.max(size.x,size.z),turn=new T.Quaternion().setFromAxisAngle(V(0,1,0),modelYaw(obj,size));
  const newBody=new T.Group(),newWheels=[],wheelMeshes=[];newBody.name=impala?'1979 Chevrolet Impala':'Imported FBX / source UV atlas';
  obj.traverse(o=>{if(!o.isMesh)return;const geometry=o.geometry.clone().applyMatrix4(o.matrixWorld);if(o.matrixWorld.determinant()<0){if(geometry.index){const a=geometry.index.array;for(let i=0;i<a.length;i+=3){const t=a[i+1];a[i+1]=a[i+2];a[i+2]=t;}geometry.index.needsUpdate=true;}else{for(const attr of Object.values(geometry.attributes)){const a=attr.array,k=attr.itemSize;for(let i=0;i<attr.count;i+=3)for(let j=0;j<k;j++){const b=(i+1)*k+j,c=(i+2)*k+j,t=a[b];a[b]=a[c];a[c]=t;}attr.needsUpdate=true;}}}geometry.translate(-center.x,-aabb.min.y,-center.z);geometry.scale(scale,scale,scale);geometry.applyQuaternion(turn);geometry.translate(0,-.69,0);
   if(!geometry.attributes.normal)geometry.computeVertexNormals();
   const wheel=wheelName(o.name);
   const materials=(Array.isArray(o.material)?o.material:[o.material]).map(old=>{
    const map=diffuseMap(old);
    if(map){map.anisotropy=8;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;}
    const sourceName=old?.name||'';
    // Identify cabin glass, not a headlight lens, coloured indicator, or frame.
    const lamp=/light|lamp|reflector|signal|f_glass|rear_glass|glass_(?:orange|red)|stopari|povorot/i.test(sourceName+' '+o.name);
    const frame=/frame|strip|weatherstrip/i.test(sourceName);
    const glass=old.userData.assetGlass||(!lamp&&!frame&&(/window|windshield|glass|steclo|steklo|transp/i.test(sourceName)||/window|windshield|glass/i.test(o.name)));
    const tinted=old?.color&&(/bodymat/i.test(sourceName)||old.userData.assetTint);
    const color=map?(tinted?old.color:0xffffff):old?.color||0x999999;
    const normalMap=old?.normalMap||null,bumpMap=old?.bumpMap||null;
    const roughnessMap=old?.roughnessMap||null,metalnessMap=old?.metalnessMap||null;
    const alphaMap=old?.alphaMap||null,aoMap=old?.aoMap||null;
    const reflective=/chrome|hrom|cromo|mirror|zerkalo|alloy|rim/i.test(sourceName);
    const paint=/paint|body|kuzov|ext$|carpaint/i.test(sourceName);
    const cutout=old.userData.alphaCutout&&!glass;
    const sourceOpacity=Number.isFinite(old.opacity)?old.opacity:1;
    const translucent=glass||(!cutout&&sourceOpacity<.995&&!impala);
    const emissiveMap=old.emissiveMap||null;
    const options={
     name:glass?'Original FBX glass':impala?'Impala Civil / '+(sourceName||'atlas'):'Original FBX / '+(sourceName||'atlas'),
     color,map,normalMap,bumpMap,bumpScale:.002,roughnessMap,metalnessMap,alphaMap,aoMap,
     alphaTest:cutout?.35:0,transparent:translucent,
     opacity:glass?(alphaMap?1:sourceOpacity<.995?sourceOpacity:.40):cutout||impala?1:sourceOpacity,
     depthWrite:!translucent,side:T.FrontSide,
     roughness:roughnessMap?1:impala?.68:glass?.30:reflective?.30:paint?.43:.63,
     metalness:metalnessMap?1:impala?.02:glass?.12:reflective?.65:.035,
     envMap:env,envMapIntensity:impala?.32:glass?.65:.55,
     emissive:emissiveMap?0xffffff:old.emissive||0x000000,emissiveMap,
     emissiveIntensity:emissiveMap?(profile==='retro'?1.3:old.emissiveIntensity||.25):old.emissiveIntensity??0
    };
    return glass?standard(options):pixelMaterial(standard(options));
   });
   const m=new T.Mesh(geometry,Array.isArray(o.material)?materials:materials[0]);
   m.name=o.name;m.castShadow=true;m.receiveShadow=true;geometry.computeBoundingBox();
   if(wheel)wheelMeshes.push(m);else newBody.add(m);
  });
  if(bundled&&impala&&tex)detailCivilAtlas(tex);
  if(impala&&fbx.name==='1979 Chevrolet Impala.fbx')addImpalaGlass(newBody,obj,center,aabb,scale,turn);
  if(wheelMeshes.length===2)wheelMeshes.splice(0,2,...splitAxles(wheelMeshes));
  if(wheelMeshes.length!==4)throw Error('FBX needs four wheels or two separable axle meshes.');
  const width=spec?.width??Math.min(size.x,size.z)*scale;
  if(spec){
   const roof=spec.roofMesh&&newBody.children.find(m=>spec.roofMesh.test(m.name));
   const sourceHeight=roof?roof.geometry.boundingBox.max.y+.69:size.y*scale;
   const sx=width/(Math.min(size.x,size.z)*scale),sy=spec.height/sourceHeight;
   for(const {geometry:g} of newBody.children){
    g.translate(0,.69,0).scale(sx,sy,1).translate(0,-.69,0);
   }
   // Keep the tires round when normalizing the shell. Preserve the axle
   // midpoint so the unequal front/rear overhangs survive import.
   const centers=wheelMeshes.map(m=>m.geometry.boundingBox.getCenter(V()));
   const middle=centers.reduce((sum,c)=>sum+c.z,0)/4;
   wheelMeshes.forEach(({geometry:g},i)=>{
    const c=centers[i],k=2*spec.radius/g.boundingBox.getSize(V()).y;
    g.translate(-c.x,-c.y,-c.z).scale(sx,k,k)
     .translate(c.x*sx,spec.radius-.69,middle+Math.sign(c.z-middle)*spec.wheelbase*.5);
   });
  }
  const mean=wheelMeshes.reduce((s,m)=>s+m.geometry.boundingBox.getCenter(V()).y,0)/4,offset=vehicle.wheelYForMass(spec?.mass,spec??null)-mean;
  const radii=wheelMeshes.map(m=>m.geometry.boundingBox.getSize(V()).y*.5);const radius=radii.reduce((a,b)=>a+b,0)/4;if(!Number.isFinite(radius)||radius<.15||radius>.6)throw Error('Wheel size outside supported range');
  for(const m of [...newBody.children,...wheelMeshes]){m.geometry.translate(0,offset,0);m.geometry.computeBoundingBox();}
  // Determine axles by the actual geometry, not by guessing based on the old car's mounts.
  const sorted=wheelMeshes.map(m=>({m,c:m.geometry.boundingBox.getCenter(V())})).sort((a,b)=>b.c.z-a.c.z);
  const ordered=[...sorted.slice(0,2).sort((a,b)=>a.c.x-b.c.x),...sorted.slice(2).sort((a,b)=>a.c.x-b.c.x)];
  // Only release the old player car after the new model has passed validation.
  if(custom)beforeReplace?.(custom);
  for(let i=0;i<4;i++){const {m,c}=ordered[i];m.geometry.translate(-c.x,-c.y,-c.z);const pivot=new T.Group(),spin=new T.Group();spin.add(m);pivot.add(spin);newWheels.push(pivot);}
  const wheelBottom=Math.min(...ordered.map(({m,c})=>c.y-radii[wheelMeshes.indexOf(m)]));
  const hull=deriveChassisHull(newBody.children,wheelBottom);
  vehicle.configureGeometry({profile,width,length,radius,hull,wheels:ordered.map(({c})=>({x:c.x,z:c.z}))});
  // Match real lens positions, never the number plate or bumper.
  const lens=impala?findImpalaLampPositions(newBody):importedLampPositions(newBody);
  // Atlas-only imports still need headlights for night driving. Place the
  // actual light sources at a conservative bumper location, but do not add
  // fake illuminated boxes outside the imported geometry.
  for(const kind of ['head','tail'])for(const i of [0,1]){
   if(lens[kind][i])continue;
   const front=kind==='head',side=i?1:-1;
   lens[kind][i]=V(side*width*.34,.02,(front?1:-1)*length*.46);
  }
  if(impala){for(const m of newBody.children){if(m.name!=='Paint')continue;for(const mat of Array.isArray(m.material)?m.material:[m.material])if(mat.map)impalaLampMaterial(mat,lampLevels);}}
  for(const mesh of newBody.children)if(!mesh.userData.generatedGlass)for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){if(redBrakeMesh(mesh.name)||frontLens(mesh.name))importedLamp(m,lampLevels,frontLens(mesh.name));scratchMaterial(m,{scars:visualScars});}
  const surfaceWeather=createBodyWeather(newBody,width,length);
  for(const mesh of newBody.children)for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])attachBodyWeather(mesh,m,surfaceWeather);
  lamps.forEach((l,i)=>{const s=i===0?-1:1;l.position.copy(lens.head[i]);l.position.z+=.035;l.target.position.copy(l.position).add(V(s*.22,-.72,17));});
  rearLamps.forEach((l,i)=>{l.position.copy(lens.tail[i]);l.position.z-=.06;});
  shadowWidth=width/1.75;shadowLength=length/4.2;
  playerContact.width=3.1*shadowWidth;playerContact.length=5.4*shadowLength;
  refreshContact(playerContact);

  // Invisible fallback meshes still incur matrix updates, lighting setup
  // and scene traversals. Once the first FBX is valid they are never reused.
  if(custom)root.remove(custom.body,...custom.wheels);
  else root.remove(shellGroup,...wheels.map(w=>w.steer));
  brakeLight.visible=false;
  custom={body:newBody,wheels:newWheels,surfaceWeather,texture:tex,emissive:emit,lens,width,length,model:impala?'1979 Chevrolet Impala':fbx.name};root.add(newBody,...newWheels);
  return {missing,missingFiles,label:spec?.label};
 }
 async function setPaint(file){if(!custom?.texture)return;const url=URL.createObjectURL(file);let tex;try{tex=await new T.TextureLoader().loadAsync(url);}finally{URL.revokeObjectURL(url);}tex.colorSpace=T.SRGBColorSpace;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.anisotropy=8;const prev=custom.texture;for(const group of [custom.body,...custom.wheels])group.traverse(o=>{if(!o.isMesh)return;for(const m of Array.isArray(o.material)?o.material:[o.material]){if(m.map===prev){m.map=tex;m.needsUpdate=true;}}});custom.texture=tex;prev?.dispose();}
 const lightOffset=V(),forwardLight=V(0,0,1);
 function updateRivalLights(views,p){
  let first,second,d1=48*48,d2=d1;
  for(const view of views){
   if(!view.root.visible)continue;
   const d=view.root.position.distanceToSquared(p);
   if(d>d2)continue;
   if(d<d1||!first){
    second=first;d2=d1;
    first=view;d1=d;
   }else if(d<d2||!second){
    second=view;d2=d;
   }
  }
  for(let i=0;i<rivalSpots.length;i++){
   const light=rivalSpots[i],view=i<2?first:second;
   // Keep the number of shader lights stable throughout the race.
   light.visible=rivalLights&&views.length>0;
   if(!view||!rivalLights){light.intensity=0;continue;}
   const {position,quaternion}=view.root;
   light.intensity=41.5*view.lampPower(i%2);
   light.position.copy(position).add(lightOffset.copy(view.parts.lens.head[i%2]).addScaledVector(forwardLight,.035).applyQuaternion(quaternion));
   light.target.position.copy(light.position).add(lightOffset.set(0,-.8,16).applyQuaternion(quaternion));
  }
 }
 // Each rival has two emissive lenses and a terrain-conforming light spill.
 // Only the nearest two also get paired spotlights, regardless of rival count.
 const sharedWheelMaterials=new WeakMap(),glowBatch=createRivalGlows(scene,nodeMaterials);
 function createRival(rival,tint){
  if(!custom)throw Error('Load player model before creating rivals');
  custom.shared=true;
  const group=new T.Group(),body=custom.body.clone(true),wheels=custom.wheels.map(w=>w.clone(true));
  const visualHealth=rival.lampHealth.clone(),visualScars=rival.scars.map(s=>s.clone());
  const surfaceWeather=createBodyWeather(body,custom.width,custom.length);
  const levels={health:{value:visualHealth},head:{value:rivalLights?3.2:0},tail:{value:rivalLights?1.45:0},reverse:{value:0}},materials=new Map();
  for(const o of [body,...wheels])o.traverse(m=>{if(!m.isMesh||m.userData.generatedGlass)return;const map=old=>{if(custom.model==='1979 Chevrolet Impala'&&o!==body&&!old.transparent&&!redBrakeMesh(m.name)&&m.name!=='Paint'){let mat=sharedWheelMaterials.get(old);if(!mat){mat=old.clone();pixelMaterial(mat);sharedWheelMaterials.set(old,mat);}m.userData.batchRivalWheel=true;return mat;}if(materials.has(old))return materials.get(old);const mat=old.clone();if(mat.isNodeMaterial){mat.colorNode=null;mat.emissiveNode=null;mat.normalNode=null;mat.roughnessNode=null;mat.metalnessNode=null;}if(/^(Paint|civilcarRemeshNew_(bonnet|trunk))$/.test(m.name)&&!mat.transparent){mat.color.multiply(new T.Color(tint));pixelMaterial(mat);if(m.name==='Paint'&&custom.model==='1979 Chevrolet Impala')impalaLampMaterial(mat,levels);}else if(!mat.transparent)pixelMaterial(mat);if(redBrakeMesh(m.name)||frontLens(m.name))importedLamp(mat,levels,frontLens(m.name));if(o===body){scratchMaterial(mat,{scars:visualScars});attachBodyWeather(m,mat,surfaceWeather);}materials.set(old,mat);return mat;};m.material=Array.isArray(m.material)?m.material.map(map):map(m.material);});
  group.add(body,...wheels);scene.add(group);
  rival.configureGeometry(vehicle.geometryConfig(custom.width,custom.length));
  const shadowBody=custom.model==='1979 Chevrolet Impala'?prepareRival(body,wheels):null;
  const updateLOD=createRivalLOD(group,body,{scars:visualScars},vehicle.track?.fixed?{near:42,far:52,wheels}:{});
  const shadeGeo=new T.PlaneGeometry(3.1*shadowWidth,5.4*shadowLength,6,10).rotateX(-Math.PI/2),shadeLocal=shadeGeo.attributes.position.array.slice();
  const shade=new T.Mesh(shadeGeo,shadow.material.clone());scene.add(shade);
  const contact=registerContact(shade,rival,3.1*shadowWidth,5.4*shadowLength);
  refreshContact(contact);
  const {geometry:beamGeo,vertices:beamVertices}=createBeamGrid(nodeMaterials);
  const {uv:beamUV,position:beamPos}=beamGeo.attributes;
  const beamMat=createBeamMaterial(nodeMaterials),beam=new T.Mesh(beamGeo,beamMat);
  beam.renderOrder=1;scene.add(beam);
  const glows=glowBatch.register(group,custom.lens);
  const lenses=custom.lens?.head?.filter(Boolean)??[];
  const beamStart=lenses.length?Math.max(...lenses.map(p=>p.z)):custom.length*.5;
  const angles=new T.Euler();
  beamGeo.boundingSphere=new T.Sphere();
  let beamClock=0;function visible(on){group.visible=shade.visible=beam.visible=on;}
  return {root:group,visible,updateLOD,shadowBody,refreshContact:()=>refreshContact(contact),parts:{body,wheels,lod:updateLOD?.group,lens:custom.lens,surfaceWeather},
   lampPower:i=>visualHealth.getComponent(i),get headPower(){return rivalLights?(visualHealth.x+visualHealth.y)*.5:0;},
   get lightInfo(){return {head:levels.head.value,tail:levels.tail.value,glows:glows.length,beam:beam.visible};},update(pose,input,state=rival){visualHealth.copy(state.lampHealth);state.scars.forEach((s,i)=>visualScars[i].copy(s));group.position.copy(pose.p);group.quaternion.copy(pose.q);for(let i=0;i<4;i++){const w=state.wheels[i],a=wheels[i];a.position.copy(w.mount);a.position.y-=pose.lengths[i];a.rotation.y=w.angle;a.rotation.z=Math.sign(w.mount.x)*.23*w.wear;a.children[0].rotation.x=pose.rotations[i];}
   shade.material.opacity=state.wheels.some(w=>w.contact)?1:.35;
   angles.setFromQuaternion(pose.q,'YXZ');
   updateContactSurface(shadeGeo,shadeLocal,pose,angles.y);
   levels.head.value=rivalLights?3.2:0;levels.tail.value=input.reverse>.1||input.hand?3.0:rivalLights?1.45:0;levels.reverse.value=state.gear<0?1.7:0;for(const g of glows)g.opacity=(g.type==='tail'?(levels.tail.value>2?.9:rivalLights?.58:0):rivalLights?.76:0)*state.lampHealth.getComponent(g.index);
   beam.visible=group.visible&&this.headPower>0;
   beamMat.uniforms.power.value=this.headPower;
   // Project a soft beam onto the actual road surface, not a floating plane.
   if(beam.visible&&(++beamClock%2===0||beamClock===1)){
    const cs=Math.cos(angles.y),sn=Math.sin(angles.y);
    let minY=Infinity,maxY=-Infinity;
    for(const i of beamVertices){
     const lx=(beamUV.getX(i)-.5)*15,lz=beamStart+beamUV.getY(i)*23;
     const x=pose.p.x+lx*cs+lz*sn,z=pose.p.z-lx*sn+lz*cs,y=groundHeight(x,z)+.12;
     minY=Math.min(minY,y);maxY=Math.max(maxY,y);
     beamPos.setXYZ(i,x,y,z);
    }
    beamPos.needsUpdate=true;
    // Bound the rotated 15 x 23 m rectangle in the same pass.
    const bounds=beamGeo.boundingSphere,mid=beamStart+11.5;
    bounds.center.set(pose.p.x+sn*mid,(minY+maxY)*.5,pose.p.z+cs*mid);
    bounds.radius=Math.hypot(7.5,11.5,(maxY-minY)*.5)+.01;
   }
  }};
 }
 return {root,refreshContact:()=>refreshContact(playerContact),get parts(){return custom;},update,loadModel,setContact,setPaint,createRival,updateRivalLights,setRivalLights(on){rivalLights=!!on;},updateGlows:glowBatch.update,get isOriginal(){return !!custom;},get assetInfo(){return custom?{model:custom.model,width:custom.texture?.image?.width,height:custom.texture?.image?.height,meshes:custom.body.children.length,wheels:custom.wheels.length,glass:custom.body.children.some(m=>m.userData.generatedGlass||(Array.isArray(m.material)?m.material:[m.material]).some(x=>x.transparent&&x.name==='Original FBX glass'))}:null;},get lightInfo(){return {on:lights,head:lampLevels.head.value,tail:lampLevels.tail.value,reverse:lampLevels.reverse.value,headPositions:custom?.lens?.head.map(p=>p?.toArray()||null),tailPositions:custom?.lens?.tail.map(p=>p?.toArray()||null),rearCenter:brakeLight.intensity};},toggleLights(){lights=!lights;}};
}