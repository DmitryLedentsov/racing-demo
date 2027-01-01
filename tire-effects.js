import * as T from 'three';
import {createTireParticleMesh} from './tire-particle-node.js?v=wgperf1';
import {particlePhotoAtlas,PHOTO} from './particle-photo-atlas.js';
import {createParticleSurfaceColor} from './particle-surface-color.js';
import {createWheelDebris} from './wheel-debris.js';
import {PARTICLE_QUALITY} from './particle-quality.js';
import {updateSpan} from './upload-ranges.js?v=gpu2';
const N=760,MARKS=1200,V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const DUST=0,SMOKE=1,WATER=2,SNOW=3,MUD=4,GRASS=5,SNOW_COLOR=new T.Color(0xe3e9ef),GRASS_COLOR=new T.Color(0x79834b);
export function createTireEffects(scene,track,vehicle,renderer,nodeMaterials=renderer.isWebGPURenderer===true,options={}){
 const sampleColor=createParticleSurfaceColor(track,options.textures),debris=createWheelDebris(scene,track,nodeMaterials),surfaceColor=new T.Color();
 const kindAt=new Uint8Array(N),sequence=new Uint8Array(N);
 const p=new Float32Array(N*3),color=new Float32Array(N*3),baseColor=new Float32Array(N*3),spriteIndex=nodeMaterials?new Float32Array(N):new Uint8Array(N),size=new Float32Array(N),opacity=new Float32Array(N),angle=new Float32Array(N),ballistic=new Uint8Array(N),life=new Float32Array(N),total=new Float32Array(N),base=new Float32Array(N),vel=Array.from({length:N},()=>V()),g=new T.BufferGeometry();
 for(const [name,arr,k] of [['position',p,3],['tint',color,3],['radius',size,1],['opacity',opacity,1],['angle',angle,1],['spriteIndex',spriteIndex,1]])g.setAttribute(name,new T.BufferAttribute(arr,k).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));
 p.fill(1e5);const tex=particlePhotoAtlas();let spriteFirst=N,spriteEnd=0;
 function dirtySprite(i){spriteFirst=Math.min(spriteFirst,i);spriteEnd=Math.max(spriteEnd,i+1);}
 const fallbackDepth=nodeMaterials?null:new T.DepthTexture(1,1,T.UnsignedIntType);
 const material=nodeMaterials?null:new T.ShaderMaterial({transparent:true,depthWrite:false,toneMapped:false,
  uniforms:{atlas:{value:tex},screen:{value:650},maxPixels:{value:96},depthEnabled:{value:false},softDepth:{value:fallbackDepth},depthSize:{value:new T.Vector2(1,1)},nearFar:{value:new T.Vector2(.1,850)}},
  vertexShader:`attribute float radius,opacity,angle,spriteIndex;attribute vec3 tint;varying float alpha,rot,frame,viewZ,softRange;varying vec3 col;uniform float screen,maxPixels;
  void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(radius*screen*projectionMatrix[1][1]/max(1.,-mv.z),1.,maxPixels);alpha=opacity;rot=angle;col=tint;frame=spriteIndex;viewZ=-mv.z;softRange=clamp(radius*.55,.08,.7);}`,
  fragmentShader:`uniform sampler2D atlas,softDepth;uniform bool depthEnabled;uniform vec2 depthSize,nearFar;
  varying float alpha,rot,frame,viewZ,softRange;varying vec3 col;
  void main(){vec2 q=gl_PointCoord-.5;float c=cos(rot),s=sin(rot);vec2 uv=mat2(c,-s,s,c)*q+.5;
   vec2 tile=vec2(mod(floor(frame),8.),floor(frame/8.));
   vec2 atlasUV=(tile+clamp(uv,0.,1.)*(127./128.)+.5/128.)*.125;
   vec4 photo=texture2D(atlas,atlasUV);float a=photo.a*alpha;
   if(depthEnabled){float d=texture2D(softDepth,gl_FragCoord.xy/depthSize).r;
    float z=nearFar.x*nearFar.y/max(.00001,nearFar.y-d*(nearFar.y-nearFar.x));
    a*=clamp((z-viewZ)/softRange,0.,1.);}
   if(a<.006)discard;gl_FragColor=vec4(col*photo.r,a);}`});
 const particles=nodeMaterials?createTireParticleMesh(g,tex,N):new T.Points(g,material);particles.name='Textured tire VFX';particles.visible=false;particles.frustumCulled=false;particles.layers.set(2);scene.add(particles);let next=0,clock=0,active=0,quality='high',budget=PARTICLE_QUALITY.high;debris.setQuality(budget);
 const spriteCapacity=()=>budget.capacity-budget.solids;
 function drawCount(){
  particles.visible=active>0;
  if(nodeMaterials)particles.geometry.instanceCount=active;
  else g.setDrawRange(0,active);
 }
 drawCount();
 function remove(i){
  const tail=--active;
  if(i===tail)return;
  for(const a of [p,color,baseColor])a.copyWithin(i*3,tail*3,tail*3+3);
  for(const a of [spriteIndex,size,opacity,angle,ballistic,life,total,base,ground,kindAt,sequence])a[i]=a[tail];
  if(!nodeMaterials)dirtySprite(i);
  vel[i].copy(vel[tail]);
 }
 function setQuality(name){
  if(!Object.hasOwn(PARTICLE_QUALITY,name))return;
  quality=name;budget=PARTICLE_QUALITY[name];debris.setQuality(budget);active=Math.min(active,spriteCapacity());clock=0;
  particles.material.uniforms.maxPixels.value=budget.maxPixels;drawCount();
 }
 // SceneAA provides a separate resolved depth attachment only in split mode.
 // Never sample the attachment currently being rendered to.
 function setSoftDepth(map,camera){
  const u=particles.material.uniforms;u.depthEnabled.value=!!map;
  u.softDepth.value=map||(nodeMaterials?particles.material.userData.fallbackDepth:fallbackDepth);
  if(map&&!nodeMaterials){u.depthSize.value.set(map.image.width,map.image.height);u.nearFar.value.set(camera.near,camera.far);}
 }
 scene.userData.tireParticleSoftDepth=setSoftDepth;
 const ground=new Float32Array(N),lightDir=V(),localAir=V();
 let getLightSources=()=>[];
 const lampPool=Array.from({length:6},()=>({x:0,y:0,z:0,dx:0,dz:1,power:0}));let lampCount=0;
 function refreshLights(){
  lampCount=0;
  for(const view of getLightSources()){
   if(!view?.root?.visible||lampCount>=lampPool.length)continue;
   const info=view.lightInfo,power=view.headPower??(info?.on?1:0);
   if(!(power>0)||info?.head===0)continue;
   lightDir.set(0,0,1).applyQuaternion(view.root.quaternion);
   const p=view.root.position,lamp=lampPool[lampCount++];
   lamp.x=p.x+lightDir.x*2;lamp.y=p.y+.15;lamp.z=p.z+lightDir.z*2;lamp.dx=lightDir.x;lamp.dz=lightDir.z;lamp.power=power;
  }
 }
 function illuminate(i){
  const k=i*3,x=p[k],y=p[k+1],z=p[k+2];let light=0;
  for(let j=0;j<lampCount;j++){const l=lampPool[j],dx=x-l.x,dz=z-l.z,dy=y-l.y,d2=dx*dx+dz*dz+dy*dy;
   if(d2>400||d2<.1)continue;const forward=(dx*l.dx+dz*l.dz)/Math.sqrt(d2);
   if(forward<.74)continue;light+=l.power*Math.min(1,(forward-.74)*7)*Math.max(0,1-d2/400)*Math.max(0,1-Math.abs(dy)*.4)/(1+d2*.031);
  }
  light=Math.min(1.3,light);
  let sun=T.MathUtils.clamp(.30+Math.sqrt(Math.max(0,options.keyLight?.intensity??1.5))*.62,.22,1.15),ambient=1;
  const volume=scene.userData.volumePreview;
  if(volume?.enabled&&volume.particles&&volume.strength>0){
   sun*=.40+.85*volume.sunAt(x,y,z);ambient=.85;
  }
  color[k]=baseColor[k]*(sun*ambient+light*1.35);color[k+1]=baseColor[k+1]*(sun*ambient+light*1.13);color[k+2]=baseColor[k+2]*(sun*ambient+light*.83);
 }
 const marks=track.fixed?null:new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0x17141b,transparent:true,opacity:.38,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),MARKS);
 if(marks){marks.count=0;marks.frustumCulled=false;marks.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);scene.add(marks);}const dummy=new T.Object3D(),last=Array.from({length:4},()=>null);let mark=0;
 function emit(w,v,dust,burnout=false,force=false,playerPosition=null){
  const capacity=spriteCapacity();if(!capacity||(!force&&budget.emit<1&&Math.random()>budget.emit))return -1;
  const surface=w.contact?(w.groundSurface||track.surface(w.point.x,w.point.z)):track.surface(w.point.x,w.point.z);
  const particle=surface?.particle,name=surface?.name??'',speed=Math.hypot(v.x,v.z),slip=Math.min(1,Math.abs(w.slip??0));
  sampleColor(w.point.x,w.point.z,surface,surfaceColor);
  const solid=particle==='water'?null:particle==='snow'?'snow':particle==='mud'?'mud':name==='GRAVEL'?'gravel':name==='MEADOW'?'grass':particle==='smoke'?'rubber':'dirt';
  if(w.contact&&solid&&speed>1.5){
   const chance=solid==='gravel'?.95:solid==='rubber'?(slip>.45?.23:0):solid==='mud'?.61:solid==='snow'?.63:.5;
   if(Math.random()<chance){const col=surfaceColor;if(solid==='rubber')col.multiplyScalar(.32);debris.emit(w,v,solid,col,playerPosition);if(solid==='rubber')sampleColor(w.point.x,w.point.z,surface,surfaceColor);}
  }
  // Dry dust is a fine, short plume behind solid debris. Water, snow powder
  // and wet clods have distinct motion and photographic frames.
  const kind=force?(dust?DUST:SMOKE):particle==='water'?WATER:particle==='snow'?SNOW:particle==='mud'?MUD:name==='MEADOW'&&Math.random()<.3?GRASS:particle==='smoke'?SMOKE:DUST;
  if(!force&&kind===SMOKE&&!burnout&&slip<.48)return -1;
  if(!force&&kind===DUST&&Math.random()>(name==='GRAVEL'?.46:.76))return -1;
  const i=active<capacity?active++:next%capacity;next++;particles.visible=true;kindAt[i]=kind;
  const seq=kind===WATER?PHOTO.water:kind===GRASS?PHOTO.grass+Math.floor(Math.random()*3):kind===SMOKE?PHOTO.smoke+Math.floor(Math.random()*4):kind===MUD?PHOTO.water:PHOTO.dust[Math.floor(Math.random()*PHOTO.dust.length)];
  sequence[i]=spriteIndex[i]=seq;if(!nodeMaterials)dirtySprite(i);
  const ballisticKind=kind===WATER||kind===MUD||kind===GRASS;ballistic[i]=ballisticKind?1:0;
  life[i]=total[i]=ballisticKind?.30+Math.random()*.28:kind===SMOKE?.63+Math.random()*.80:kind===SNOW?.70+Math.random()*.95:.54+Math.random()*.82;
  base[i]=kind===WATER?.085+Math.random()*.09:kind===MUD?.065+Math.random()*.06:kind===GRASS?.025+Math.random()*.035:kind===SMOKE?.12+Math.random()*.12:.15+Math.random()*.14;
  size[i]=base[i];angle[i]=(Math.random()-.5)*(kind===GRASS?6.28:.48);opacity[i]=0;ground[i]=w.point.y;
  const side=Math.sign(w.mount?.x||1),dx=speed>.1?v.x/speed:0,dz=speed>.1?v.z/speed:1;
  const kick=ballisticKind?Math.min(9,.9+speed*.15+slip*2.2):.65+speed*.035+slip*.8;
  p.set([w.point.x+dz*side*.07+(Math.random()-.5)*.15,w.point.y+(ballisticKind?.055:.12),w.point.z-dx*side*.07+(Math.random()-.5)*.15],i*3);
  vel[i].set(-dx*kick+dz*side*kick*.35+(Math.random()-.5)*.8,ballisticKind?.7+Math.random()*kick*.38:.20+Math.random()*.40,-dz*kick-dx*side*kick*.35+(Math.random()-.5)*.8);
  if(kind===WATER)surfaceColor.setRGB(.38,.47,.53);
  else if(kind===SMOKE)surfaceColor.setRGB(.31,.32,.34);
  else if(kind===SNOW)surfaceColor.lerp(SNOW_COLOR,.65);
  else if(kind===DUST)surfaceColor.multiplyScalar(1.38);
  else if(kind===GRASS)surfaceColor.lerp(GRASS_COLOR,.65);
  baseColor.set([surfaceColor.r,surfaceColor.g,surfaceColor.b],i*3);color.set(baseColor.subarray(i*3,i*3+3),i*3);return i;
 }
 let rutTrails=new WeakMap();
 function recordRuts(state,player){
  if(!track.fixed)return;
  const p=state.position??state.current?.p,q=player.position??player.current?.p;
  if(p&&q&&(p.x-q.x)**2+(p.z-q.z)**2>110**2){rutTrails.delete(state);return;}
  let trails=rutTrails.get(state);if(!trails){trails=Array(4).fill(null);rutTrails.set(state,trails);}
  state.wheels.forEach((w,i)=>{
   if(!w.contact||w.detached||!(w.rutDepth>=.006)||state.speed<1){trails[i]=null;return;}
   const cur=w.point,prev=trails[i];
   let phase=0;
   if(prev){const distance=Math.hypot(cur.x-prev.x,cur.z-prev.z);if(distance<.065)return;if(distance<8){track.stampVisualRut?.(prev.x,prev.z,cur.x,cur.z,w.rutDepth,prev.phase);phase=prev.phase+distance;}}
   trails[i]={x:cur.x,z:cur.z,phase};
  });
 }
 function markWheel(w,i){const cur=w.point.clone();
  if(last[i]){const prev=last[i],dx=cur.x-prev.x,dz=cur.z-prev.z,d=Math.hypot(dx,dz);if(d>.13&&d<2.1){const x=(cur.x+prev.x)*.5,z=(cur.z+prev.z)*.5;dummy.position.set(x,track.height(x,z)+.062,z);dummy.scale.set(.18,1,d+.08);dummy.rotation.set(0,Math.atan2(dx,dz),0);dummy.updateMatrix();const slot=mark++%MARKS;marks.setMatrixAt(slot,dummy.matrix);marks.instanceMatrix.addUpdateRange(slot*16,16);marks.count=Math.min(MARKS,mark);marks.instanceMatrix.needsUpdate=true;}if(d>.13)last[i]=cur;}else last[i]=cur;}
// Small, short-lived, tapered metal sparks; a single dynamic line buffer.
 const SN=160,sp=new Float32Array(SN*6),sc=new Float32Array(SN*6),sparkLife=new Float32Array(SN),sparkTotal=new Float32Array(SN),sparkP=Array.from({length:SN},()=>V()),sparkV=Array.from({length:SN},()=>V());let sparkNext=0,impactCount=0;
 const sg=new T.BufferGeometry();sg.setAttribute('position',new T.BufferAttribute(sp,3).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));sg.setAttribute('color',new T.BufferAttribute(sc,3).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));const sm=new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.85,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false});const sparks=new T.LineSegments(sg,sm);sparks.visible=false;sparks.frustumCulled=false;scene.add(sparks);
 function impact(e){if(e.strength<.10)return;sparks.visible=true;impactCount++;const n=Math.min(13,Math.round(3+e.strength*11));for(let j=0;j<n;j++){const i=sparkNext++%SN;sparkP[i].copy(e.point);sparkV[i].set((Math.random()-.5)*5,1.3+Math.random()*2.9,(Math.random()-.5)*5).addScaledVector(e.normal,(Math.random()-.5)*3);sparkLife[i]=sparkTotal[i]=.11+Math.random()*.23;}
  // Tiny grey/brown contact puff. Do not create a huge explosion.
  for(let j=0;j<Math.ceil(e.strength*4);j++){const w={point:e.point.clone().add(V(0,-.1,0))};const i=emit(w,V(),!e.metal,false,true);if(i<0)continue;life[i]=total[i]=.28+Math.random()*.30;base[i]=.11+Math.random()*.14;vel[i].set((Math.random()-.5)*1.8,.35+Math.random()*.55,(Math.random()-.5)*1.8);}}
 function updateSparks(dt){
  if(!sparks.visible)return;
  let active=0;
  for(let i=0;i<SN;i++){
   if(sparkLife[i]<=0)continue;
   sparkLife[i]=Math.max(0,sparkLife[i]-dt);
   if(!sparkLife[i]){sc.fill(0,i*6,i*6+6);continue;}
   active++;
   sparkP[i].addScaledVector(sparkV[i],dt);sparkV[i].y-=9.81*dt;const a=sparkLife[i]/sparkTotal[i],p=sparkP[i],q=p.clone().addScaledVector(sparkV[i],-.026*a);sp.set([...p.toArray(),...q.toArray()],i*6);sc.set([a*1.0,a*.67,a*.25,a*.16,a*.06,a*.01],i*6);}
  sparks.visible=active>0;
  sg.attributes.position.needsUpdate=sg.attributes.color.needsUpdate=true;}

 const screen=new T.Vector2();
 function reset(){
  // Retain GPU buffers and materials. Clear also the invisible slots, otherwise
  // stale marks or sparks reappear when the next particle wakes the pool.
  debris.clear();if(marks)marks.count=0;rutTrails=new WeakMap();track.clearVisualRuts?.();mark=next=clock=sparkNext=impactCount=active=0;drawCount();last.fill(null);
  life.fill(0);opacity.fill(0);p.fill(1e5);sparkLife.fill(0);sp.fill(0);sc.fill(0);spriteFirst=N;spriteEnd=0;
  particles.visible=sparks.visible=false;
  for(const attr of [g.attributes.position,g.attributes.opacity,sg.attributes.position,sg.attributes.color])attr.needsUpdate=true;
 }
 return {reset,impact,setQuality,get quality(){return quality;},get activeCount(){return active+debris.count;},get solidCount(){return debris.count;},get solidReady(){return debris.ready;},get solidCapacity(){return debris.capacity;},get capacity(){return budget.capacity;},get impactCount(){return impactCount;},get emittedCount(){return next;},get atlasReady(){return tex.userData.ready===true;},setLightSources(fn){getLightSources=fn;},update(dt,rivals=[],state=vehicle){updateSparks(dt);
  if(track.fixed){const record=()=>{recordRuts(state,state);for(const rival of rivals)recordRuts(rival,state);};if(track.batchVisualRuts)track.batchVisualRuts(record);else record();}
  clock+=dt;const v=state.velocity??vehicle.body.linvel(),speed=state.speed||0;renderer.getDrawingBufferSize(screen);particles.material.uniforms.screen.value=renderer.sceneRenderHeight??screen.y;
  const interval=1/(budget.rate||100/3);
  const playerPosition=state.position??state.current?.p;
  function wheel(w,velocity,speed,rival=false){
   if(!w.contact||w.detached)return;const surface=w.groundSurface||track.surface(w.point.x,w.point.z),dust=surface.loose||['water','mud','snow'].includes(surface.particle),launch=w.launchSmoke||0;
   const slipping=Math.abs(w.slip||0),wet=['water','mud','snow'].includes(surface.particle);
   if(rival&&Math.random()>budget.rival)return;
   let n=0;
   if(wet&&(speed>1.5||launch>.12))n=Math.min(rival?2:4,Math.ceil(speed*.09+launch*2));
   else if(dust&&speed>4)n=Math.random()<Math.min(1,.25+speed*.024+slipping*.42)?1+(slipping>.65?1:0):0;
   else if(surface.particle==='smoke'&&(launch>.16||speed>6&&slipping>.34))n=1+(launch>.48?1:0);
   if(dust&&speed>9&&(w.bump||0)>.35)n++;
   if(rival)n=Math.min(n,1);
   for(let j=0;j<n;j++)emit(w,velocity,dust,surface.particle==='smoke'&&launch>.16,false,playerPosition);
  }
  while(clock>=interval){clock-=interval;
   state.wheels.forEach((w,i)=>{wheel(w,v,speed);const surface=w.contact?(w.groundSurface||track.surface(w.point.x,w.point.z)):null,dust=surface?.loose===true||['water','mud','snow'].includes(surface?.particle),launch=w.launchSmoke||0;
    if(!track.fixed&&w.contact&&((w.rutDepth>.015&&speed>1)||(!dust&&speed>7&&w.slip>.38)||(speed>2&&launch>.55)||(dust&&speed>9&&w.slip>.48)))markWheel(w,i);else last[i]=null;});
   for(const rival of rivals){if(!budget.rival)break;const rp=rival.position??rival.current?.p;
    if(rp&&playerPosition&&((rp.x-playerPosition.x)**2+(rp.z-playerPosition.z)**2)>budget.distance**2)continue;
    const rv=rival.velocity??rival.body.linvel(),rs=rival.speed||0;for(const w of rival.wheels)wheel(w,rv,rs,true);
   }
  }
  debris.update(dt);
  if(!active){drawCount();return;}
  refreshLights();const air=track.air;
  for(let i=0;i<active;i++){
   life[i]-=dt;if(life[i]<=0){remove(i--);continue;}
   const age=1-life[i]/total[i],kind=kindAt[i],solid=ballistic[i],water=kind===WATER||kind===MUD;
   const fade=Math.min(1,age*12)*(1-age)**1.25;
   size[i]=base[i]*(1+age*(solid?.22:kind===SMOKE?1.55:1.35));opacity[i]=fade*(water?.85:kind===GRASS?.93:kind===SNOW?.42:kind===SMOKE?.27:.32);
   const frame=sequence[i]+(water?Math.min(15,Math.floor(age*16)):kind===DUST||kind===SNOW?Math.min(7,Math.floor(age*8)):0);
   if(spriteIndex[i]!==frame){spriteIndex[i]=frame;if(!nodeMaterials)dirtySprite(i);}
   if(solid)vel[i].y-=(water?7.1:9.81)*dt;angle[i]+=dt*(kind===GRASS?4:.12);
   for(let j=0;j<3;j++)p[i*3+j]+=vel[i].getComponent(j)*dt;
   if(air?.enabled){air.sample(p[i*3],p[i*3+1],p[i*3+2],localAir);const rate=kind===DUST||kind===SNOW?1.75:kind===SMOKE?1.2:water?.65:1.5;vel[i].lerp(localAir,1-Math.exp(-rate*dt));}
   else vel[i].multiplyScalar(Math.exp(-dt*(solid?.32:.85)));
   const floor=solid?track.height(p[i*3],p[i*3+2]):ground[i];
   if(solid&&p[i*3+1]<floor){remove(i--);continue;}
   opacity[i]*=Math.max(0,Math.min(1,(p[i*3+1]-floor)/Math.max(.035,size[i]*.20)));illuminate(i);
  }
  drawCount();
  if(!active)return;
  for(const name of ['position','tint','radius','opacity','angle']){const attr=particles.geometry.attributes[nodeMaterials&&name==='position'?'particleCenter':name];attr.clearUpdateRanges();attr.addUpdateRange(0,active*attr.itemSize);attr.needsUpdate=true;}
  const sprite=particles.geometry.attributes.spriteIndex;
  if(nodeMaterials){sprite.clearUpdateRanges();sprite.addUpdateRange(0,active);sprite.needsUpdate=true;}
  else{updateSpan(sprite,spriteFirst,spriteEnd);spriteFirst=N;spriteEnd=0;}
 }};
}
