import * as T from 'three';
import {createTireParticleMesh} from './tire-particle-node.js?v=wgperf1';
import {tireSprite,tireSpriteScale,tireSpriteOpacity} from './particle-vfx-layout.js';
import {PARTICLE_QUALITY} from './particle-quality.js';
import {updateSpan} from './upload-ranges.js?v=gpu2';
const N=760,MARKS=1200,V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
// The file is already baked. Start with an empty texture while it loads so
// slow networks never show white particle squares.
function particleAtlas(){
 const blank=document.createElement('canvas');blank.width=blank.height=1;
 const map=new T.CanvasTexture(blank);map.flipY=false;map.colorSpace=T.NoColorSpace;
 map.minFilter=map.magFilter=T.LinearFilter;map.generateMipmaps=false;
 new T.TextureLoader().load(new URL('./assets/vfx/tire-atlas.png',import.meta.url).href,
  loaded=>{map.image=loaded.image;map.needsUpdate=true;map.userData.ready=true;loaded.dispose();},
  undefined,error=>console.warn('Tire VFX atlas failed to load',error));
 return map;
}
export function createTireEffects(scene,track,vehicle,renderer,nodeMaterials=renderer.isWebGPURenderer===true){
 const p=new Float32Array(N*3),color=new Float32Array(N*3),baseColor=new Float32Array(N*3),spriteIndex=nodeMaterials?new Float32Array(N):new Uint8Array(N),size=new Float32Array(N),opacity=new Float32Array(N),angle=new Float32Array(N),ballistic=new Uint8Array(N),life=new Float32Array(N),total=new Float32Array(N),base=new Float32Array(N),vel=Array.from({length:N},()=>V()),g=new T.BufferGeometry();
 for(const [name,arr,k] of [['position',p,3],['tint',color,3],['radius',size,1],['opacity',opacity,1],['angle',angle,1],['spriteIndex',spriteIndex,1]])g.setAttribute(name,new T.BufferAttribute(arr,k).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));
 p.fill(1e5);const tex=particleAtlas();let spriteFirst=N,spriteEnd=0;
 function dirtySprite(i){spriteFirst=Math.min(spriteFirst,i);spriteEnd=Math.max(spriteEnd,i+1);}
 const fallbackDepth=nodeMaterials?null:new T.DepthTexture(1,1,T.UnsignedIntType);
 const material=nodeMaterials?null:new T.ShaderMaterial({transparent:true,depthWrite:false,toneMapped:false,
  uniforms:{atlas:{value:tex},screen:{value:650},maxPixels:{value:96},depthEnabled:{value:false},softDepth:{value:fallbackDepth},depthSize:{value:new T.Vector2(1,1)},nearFar:{value:new T.Vector2(.1,850)}},
  vertexShader:`attribute float radius,opacity,angle,spriteIndex;attribute vec3 tint;varying float alpha,rot,frame,viewZ,softRange;varying vec3 col;uniform float screen,maxPixels;
  void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(radius*screen*projectionMatrix[1][1]/max(1.,-mv.z),1.,maxPixels);alpha=opacity;rot=angle;col=tint;frame=spriteIndex;viewZ=-mv.z;softRange=clamp(radius*.55,.08,.7);}`,
  fragmentShader:`uniform sampler2D atlas,softDepth;uniform bool depthEnabled;uniform vec2 depthSize,nearFar;
  varying float alpha,rot,frame,viewZ,softRange;varying vec3 col;
  void main(){vec2 q=gl_PointCoord-.5;float c=cos(rot),s=sin(rot);vec2 uv=mat2(c,-s,s,c)*q+.5;
   vec2 tile=vec2(mod(floor(frame),4.),floor(frame/4.));
   vec2 atlasUV=(tile+clamp(uv,0.,1.)*(511./512.)+.5/512.)*.25;
   float a=texture2D(atlas,atlasUV).a*alpha;
   if(depthEnabled){float d=texture2D(softDepth,gl_FragCoord.xy/depthSize).r;
    float z=nearFar.x*nearFar.y/max(.00001,nearFar.y-d*(nearFar.y-nearFar.x));
    a*=clamp((z-viewZ)/softRange,0.,1.);}
   if(a<.006)discard;gl_FragColor=vec4(col,a);}`});
 const particles=nodeMaterials?createTireParticleMesh(g,tex,N):new T.Points(g,material);particles.name='Textured tire VFX';particles.visible=false;particles.frustumCulled=false;particles.layers.set(2);scene.add(particles);let next=0,clock=0,active=0,quality='high',budget=PARTICLE_QUALITY.high;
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
  for(const a of [spriteIndex,size,opacity,angle,ballistic,life,total,base,ground])a[i]=a[tail];
  if(!nodeMaterials)dirtySprite(i);
  vel[i].copy(vel[tail]);
 }
 function setQuality(name){
  if(!Object.hasOwn(PARTICLE_QUALITY,name))return;
  quality=name;budget=PARTICLE_QUALITY[name];active=Math.min(active,budget.capacity);clock=0;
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
  let sun=1,ambient=1;
  const volume=scene.userData.volumePreview;
  if(volume?.enabled&&volume.particles){
   sun=.40+.85*volume.sunAt(x,y,z);ambient=.85;
  }
  color[k]=baseColor[k]*(sun*ambient+light*1.35);color[k+1]=baseColor[k]*(sun*ambient+light*1.13);color[k+2]=baseColor[k]*(sun*ambient+light*.83);
 }
 const marks=track.fixed?null:new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0x17141b,transparent:true,opacity:.38,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),MARKS);
 if(marks){marks.count=0;marks.frustumCulled=false;marks.instanceMatrix.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);scene.add(marks);}const dummy=new T.Object3D(),last=Array.from({length:4},()=>null);let mark=0;
 function emit(w,v,dust,burnout=false,force=false){if(!budget.capacity||(!force&&budget.emit<1&&Math.random()>budget.emit))return -1;particles.visible=true;const i=active<budget.capacity?active++:next%budget.capacity;next++;const lifetime=burnout?1.15+Math.random()*.95:dust?1.1+Math.random()*1.35:.75+Math.random()*1.15;life[i]=total[i]=lifetime;base[i]=burnout?.25+Math.random()*.21:dust?.31+Math.random()*.25:.16+Math.random()*.13;size[i]=base[i];angle[i]=Math.random()*6.28;p.set([w.point.x+(Math.random()-.5)*.11,w.point.y+.17,w.point.z+(Math.random()-.5)*.11],i*3);vel[i].set(-v.x*.035+(Math.random()-.5)*.65,.18+Math.random()*.28,-v.z*.035+(Math.random()-.5)*.65);if(burnout){vel[i].x+=(Math.random()-.5)*.8;vel[i].z+=(Math.random()-.5)*.8;vel[i].y+=.18;}const kind=w.contact?(w.groundSurface||track.surface(w.point.x,w.point.z)).particle:null;ballistic[i]=0;spriteIndex[i]=tireSprite(kind,dust,burnout);ground[i]=w.point.y;
 if(kind==='water'||kind==='mud'||kind==='snow'){color.set(kind==='water'?[.62,.70,.76]:kind==='mud'?[.29,.19,.12]:[.86,.90,.96],i*3);ballistic[i]=1;life[i]=total[i]=.35+Math.random()*.65;
 const speed=Math.hypot(v.x,v.z),kick=Math.min(9,1.5+speed*.25+4*(w.slip||0)),sign=Math.sign(w.mount?.x||1);
 const dx=speed>.1?v.x/speed:0,dz=speed>.1?v.z/speed:1;
 vel[i].set(-dx*kick+dz*sign*kick*.35+(Math.random()-.5)*2,1.4+Math.random()*kick*.55,-dz*kick-dx*sign*kick*.35+(Math.random()-.5)*2);
 base[i]=kind==='water'?.045+Math.random()*.055:.07+Math.random()*.12;}else color.set(burnout?[.56,.57,.60]:dust?[.39,.31,.23]:[.30,.31,.36],i*3);baseColor.set(color.subarray(i*3,i*3+3),i*3);opacity[i]=0;if(!nodeMaterials)dirtySprite(i);return i;}
 let rutTrails=new WeakMap();
 function recordRuts(state,player){
  if(!track.fixed)return;
  const p=state.position??state.current?.p,q=player.position??player.current?.p;
  if(p&&q&&(p.x-q.x)**2+(p.z-q.z)**2>110**2){rutTrails.delete(state);return;}
  let trails=rutTrails.get(state);if(!trails){trails=Array(4).fill(null);rutTrails.set(state,trails);}
  state.wheels.forEach((w,i)=>{
   if(!w.contact||w.detached||w.rutDepth<.006||state.speed<1){trails[i]=null;return;}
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
  if(marks)marks.count=0;rutTrails=new WeakMap();track.clearVisualRuts?.();mark=next=clock=sparkNext=impactCount=active=0;drawCount();last.fill(null);
  life.fill(0);opacity.fill(0);p.fill(1e5);sparkLife.fill(0);sp.fill(0);sc.fill(0);spriteFirst=N;spriteEnd=0;
  particles.visible=sparks.visible=false;
  for(const attr of [g.attributes.position,g.attributes.opacity,sg.attributes.position,sg.attributes.color])attr.needsUpdate=true;
 }
 return {reset,impact,setQuality,get quality(){return quality;},get activeCount(){return active;},get capacity(){return budget.capacity;},get impactCount(){return impactCount;},get emittedCount(){return next;},get atlasReady(){return tex.userData.ready===true;},setLightSources(fn){getLightSources=fn;},update(dt,rivals=[],state=vehicle){updateSparks(dt);
  if(track.fixed){const record=()=>{recordRuts(state,state);for(const rival of rivals)recordRuts(rival,state);};if(track.batchVisualRuts)track.batchVisualRuts(record);else record();}
  clock+=dt;const v=state.velocity??vehicle.body.linvel(),speed=state.speed||0;renderer.getDrawingBufferSize(screen);particles.material.uniforms.screen.value=renderer.sceneRenderHeight??screen.y;
  const interval=1/(budget.rate||100/3);
  while(clock>=interval){clock-=interval;state.wheels.forEach((w,i)=>{const surface=w.contact?(w.groundSurface||track.surface(w.point.x,w.point.z)):null,dust=surface?.loose===true||['water','mud','snow'].includes(surface?.particle);const launch=w.contact&&!w.front?(w.launchSmoke||0):0;if(w.contact&&["water","mud","snow"].includes(surface?.particle)&&(speed>1.5||launch>.12)){const count=Math.min(5,Math.ceil(speed*.16+launch*3));for(let j=0;j<count;j++)emit(w,v,true); }else if(launch>.12){const count=Math.min(4,Math.ceil(launch*4));for(let j=0;j<count;j++)emit(w,v,dust,launch>.45&&surface.name==='COUNTRY ROAD');}else if(w.contact&&speed>7&&(dust||w.slip>.28)){if(Math.random()<Math.min(1,(dust?.65:w.slip)*1.2)){emit(w,v,dust);if(w.slip>.6)emit(w,v,dust);}}if(w.contact&&dust&&(w.bump||0)>.32&&speed>9){emit(w,v,true);if(w.bump>.65)emit(w,v,true);}if(!track.fixed&&w.contact&&((w.rutDepth>.015&&speed>1)||(!dust&&speed>7&&w.slip>.38)||(speed>2&&launch>.55)||(dust&&speed>9&&w.slip>.48)))markWheel(w,i);else last[i]=null;});
   // One shared pool; rivals emit fewer particles than the player. No per-bot GPU buffers.
   for(const rival of rivals){if(!budget.rival)break;
    const rp=rival.position??rival.current?.p,pp=state.position??state.current?.p;
    if(rp&&pp&&((rp.x-pp.x)**2+(rp.z-pp.z)**2)>budget.distance**2)continue;
    const rv=rival.velocity??rival.body.linvel(),rs=rival.speed||0;if(rs<3&&!rival.wheels.some(w=>w.launchSmoke>.2))continue;for(const w of rival.wheels){if(!w.contact||budget.rival<1&&Math.random()>budget.rival)continue;const launch=w.launchSmoke||0;if(launch>.25||rs>3&&["water","mud","snow"].includes(w.groundSurface?.particle)&&Math.random()<.55||rs>9&&Math.random()<.30)emit(w,rv,true,launch>.6);}}
  }
  if(!active){drawCount();return;}
  refreshLights();
  const drag=Math.exp(-dt*.4),air=track.air;
  for(let i=0;i<active;i++){life[i]-=dt;if(life[i]<=0){remove(i--);continue;}const age=1-life[i]/total[i],fade=Math.min(1,age*9)*(1-age)**1.7;size[i]=base[i]*tireSpriteScale(spriteIndex[i])*(1+age*(ballistic[i]?.35:3.1));opacity[i]=fade*(ballistic[i]?.9:.57)*tireSpriteOpacity(spriteIndex[i]);const fine=spriteIndex[i]===8||spriteIndex[i]===9||spriteIndex[i]===12||spriteIndex[i]===13;if(ballistic[i])vel[i].y-=(air?.enabled&&fine?3.2:9.81)*dt;angle[i]+=dt*.12;for(let j=0;j<3;j++)p[i*3+j]+=vel[i].getComponent(j)*dt;if(air?.enabled){
   air.sample(p[i*3],p[i*3+1],p[i*3+2],localAir);
   const rate=!ballistic[i]?1.7:fine?3.4:spriteIndex[i]>=12?1.2:spriteIndex[i]>=8?1.05:.65;
   vel[i].lerp(localAir,1-Math.exp(-rate*dt));
   }else vel[i].multiplyScalar(drag);const floor=ballistic[i]?track.height(p[i*3],p[i*3+2]):ground[i];
   if(ballistic[i]&&p[i*3+1]<floor){remove(i--);continue;}
   // Cheap contact softening in every AA mode, even without a readable depth buffer.
   const separation=p[i*3+1]-floor;
   opacity[i]*=Math.max(0,Math.min(1,separation/Math.max(.09,size[i]*.32)));
   illuminate(i);}
  drawCount();
  if(!active)return;
  for(const name of ['position','tint','radius','opacity','angle']){const attr=particles.geometry.attributes[nodeMaterials&&name==='position'?'particleCenter':name];attr.clearUpdateRanges();attr.addUpdateRange(0,active*attr.itemSize);attr.needsUpdate=true;}
  const sprite=particles.geometry.attributes.spriteIndex;
  if(nodeMaterials){sprite.clearUpdateRanges();sprite.addUpdateRange(0,active);sprite.needsUpdate=true;}
  else{updateSpan(sprite,spriteFirst,spriteEnd);spriteFirst=N;spriteEnd=0;}
 }};
}
