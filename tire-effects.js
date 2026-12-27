import * as T from 'three';
import {createTireParticleMesh} from './tire-particle-node.js';
const N=560,MARKS=1200,V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
function smokeMap(){
 const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),im=g.createImageData(128,128);
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){const u=(x-63.5)/63.5,v=(y-63.5)/63.5,r=Math.hypot(u,v),n=.76+.13*Math.sin(u*17+v*9)+.09*Math.sin(u*29-v*21)+.08*Math.sin(u*43+v*31),a=Math.max(0,1-r)**1.55*n;const i=(y*128+x)*4;im.data.set([255,255,255,Math.round(a*255)],i);}
 g.putImageData(im,0,0);const map=new T.CanvasTexture(c);map.minFilter=map.magFilter=T.LinearFilter;map.generateMipmaps=false;return map;
}
export function createTireEffects(scene,track,vehicle,renderer,nodeMaterials=renderer.isWebGPURenderer===true){
 const p=new Float32Array(N*3),color=new Float32Array(N*3),size=new Float32Array(N),opacity=new Float32Array(N),angle=new Float32Array(N),ballistic=new Uint8Array(N),life=new Float32Array(N),total=new Float32Array(N),base=new Float32Array(N),vel=Array.from({length:N},()=>V()),g=new T.BufferGeometry();
 for(const [name,arr,k] of [['position',p,3],['tint',color,3],['radius',size,1],['opacity',opacity,1],['angle',angle,1]])g.setAttribute(name,new T.BufferAttribute(arr,k).setUsage(T.DynamicDrawUsage));
 p.fill(1e5);const tex=smokeMap(),material=nodeMaterials?null:new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{smoke:{value:tex},screen:{value:650}},vertexShader:`attribute float radius,opacity,angle;attribute vec3 tint;varying float alpha,rot;varying vec3 col;uniform float screen;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(radius*screen*projectionMatrix[1][1]/max(1.,-mv.z),1.,96.);alpha=opacity;rot=angle;col=tint;}`,fragmentShader:`uniform sampler2D smoke;varying float alpha,rot;varying vec3 col;void main(){vec2 q=gl_PointCoord-.5;float c=cos(rot),s=sin(rot);vec2 uv=mat2(c,-s,s,c)*q+.5;float a=texture2D(smoke,uv).a*alpha;if(a<.006)discard;gl_FragColor=vec4(col,a);}`});
 const particles=nodeMaterials?createTireParticleMesh(g,tex,N):new T.Points(g,material);particles.visible=false;particles.frustumCulled=false;scene.add(particles);let next=0,clock=0;
 const marks=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0x17141b,transparent:true,opacity:.38,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),MARKS);
 marks.count=0;marks.frustumCulled=false;marks.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(marks);const dummy=new T.Object3D(),last=Array.from({length:4},()=>null);let mark=0;
 function emit(w,v,dust,burnout=false){particles.visible=true;const i=next++%N;const lifetime=burnout?1.15+Math.random()*.95:dust?1.1+Math.random()*1.35:.75+Math.random()*1.15;life[i]=total[i]=lifetime;base[i]=burnout?.25+Math.random()*.21:dust?.31+Math.random()*.25:.16+Math.random()*.13;size[i]=base[i];angle[i]=Math.random()*6.28;p.set([w.point.x+(Math.random()-.5)*.11,w.point.y+.17,w.point.z+(Math.random()-.5)*.11],i*3);vel[i].set(-v.x*.035+(Math.random()-.5)*.65,.18+Math.random()*.28,-v.z*.035+(Math.random()-.5)*.65);if(burnout){vel[i].x+=(Math.random()-.5)*.8;vel[i].z+=(Math.random()-.5)*.8;vel[i].y+=.18;}const kind=w.contact?(w.groundSurface||track.surface(w.point.x,w.point.z)).particle:null;ballistic[i]=0;
 if(kind==='water'||kind==='mud'||kind==='snow'){color.set(kind==='water'?[.62,.70,.76]:kind==='mud'?[.29,.19,.12]:[.86,.90,.96],i*3);ballistic[i]=1;life[i]=total[i]=.35+Math.random()*.65;
 const speed=Math.hypot(v.x,v.z),kick=Math.min(9,1.5+speed*.25+4*(w.slip||0)),sign=Math.sign(w.mount?.x||1);
 const dx=speed>.1?v.x/speed:0,dz=speed>.1?v.z/speed:1;
 vel[i].set(-dx*kick+dz*sign*kick*.35+(Math.random()-.5)*2,1.4+Math.random()*kick*.55,-dz*kick-dx*sign*kick*.35+(Math.random()-.5)*2);
 base[i]=kind==='water'?.045+Math.random()*.055:.07+Math.random()*.12;}else color.set(burnout?[.56,.57,.60]:dust?[.39,.31,.23]:[.30,.31,.36],i*3);opacity[i]=0;}
 function markWheel(w,i){const cur=w.point.clone();if(last[i]){const prev=last[i],dx=cur.x-prev.x,dz=cur.z-prev.z,d=Math.hypot(dx,dz);if(d>.13&&d<2.1){const x=(cur.x+prev.x)*.5,z=(cur.z+prev.z)*.5;dummy.position.set(x,track.height(x,z)+.062,z);dummy.scale.set(.18,1,d+.08);dummy.rotation.set(0,Math.atan2(dx,dz),0);dummy.updateMatrix();const slot=mark++%MARKS;marks.setMatrixAt(slot,dummy.matrix);marks.instanceMatrix.addUpdateRange(slot*16,16);marks.count=Math.min(MARKS,mark);marks.instanceMatrix.needsUpdate=true;}if(d>.13)last[i]=cur;}else last[i]=cur;}
// Small, short-lived, tapered metal sparks; a single dynamic line buffer.
 const SN=160,sp=new Float32Array(SN*6),sc=new Float32Array(SN*6),sparkLife=new Float32Array(SN),sparkTotal=new Float32Array(SN),sparkP=Array.from({length:SN},()=>V()),sparkV=Array.from({length:SN},()=>V());let sparkNext=0,impactCount=0;
 const sg=new T.BufferGeometry();sg.setAttribute('position',new T.BufferAttribute(sp,3).setUsage(T.DynamicDrawUsage));sg.setAttribute('color',new T.BufferAttribute(sc,3).setUsage(T.DynamicDrawUsage));const sm=new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.85,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false});const sparks=new T.LineSegments(sg,sm);sparks.visible=false;sparks.frustumCulled=false;scene.add(sparks);
 function impact(e){if(e.strength<.10)return;sparks.visible=true;impactCount++;const n=Math.min(13,Math.round(3+e.strength*11));for(let j=0;j<n;j++){const i=sparkNext++%SN;sparkP[i].copy(e.point);sparkV[i].set((Math.random()-.5)*5,1.3+Math.random()*2.9,(Math.random()-.5)*5).addScaledVector(e.normal,(Math.random()-.5)*3);sparkLife[i]=sparkTotal[i]=.11+Math.random()*.23;}
  // Tiny grey/brown contact puff. Do not create a huge explosion.
  for(let j=0;j<Math.ceil(e.strength*4);j++){const w={point:e.point.clone().add(V(0,-.1,0))};emit(w,V(),!e.metal,false);const i=(next-1)%N;life[i]=total[i]=.28+Math.random()*.30;base[i]=.11+Math.random()*.14;vel[i].set((Math.random()-.5)*1.8,.35+Math.random()*.55,(Math.random()-.5)*1.8);}}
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
  marks.count=mark=next=clock=sparkNext=impactCount=0;last.fill(null);
  life.fill(0);opacity.fill(0);p.fill(1e5);sparkLife.fill(0);sp.fill(0);sc.fill(0);
  particles.visible=sparks.visible=false;
  for(const attr of [g.attributes.position,g.attributes.opacity,sg.attributes.position,sg.attributes.color])attr.needsUpdate=true;
 }
 return {reset,impact,get impactCount(){return impactCount;},get emittedCount(){return next;},update(dt,rivals=[],state=vehicle){updateSparks(dt);
  clock+=dt;const v=state.velocity??vehicle.body.linvel(),speed=state.speed||0;renderer.getDrawingBufferSize(screen);particles.material.uniforms.screen.value=screen.y;
  while(clock>=.030){clock-=.030;state.wheels.forEach((w,i)=>{const surface=w.contact?(w.groundSurface||track.surface(w.point.x,w.point.z)):null,dust=surface?.loose===true||['water','mud','snow'].includes(surface?.particle);const launch=w.contact&&!w.front?(w.launchSmoke||0):0;if(w.contact&&["water","mud","snow"].includes(surface?.particle)&&(speed>1.5||launch>.12)){const count=Math.min(5,Math.ceil(speed*.16+launch*3));for(let j=0;j<count;j++)emit(w,v,true); }else if(launch>.12){const count=Math.min(4,Math.ceil(launch*4));for(let j=0;j<count;j++)emit(w,v,dust,launch>.45&&surface.name==='COUNTRY ROAD');}else if(w.contact&&speed>7&&(dust||w.slip>.28)){if(Math.random()<Math.min(1,(dust?.65:w.slip)*1.2)){emit(w,v,dust);if(w.slip>.6)emit(w,v,dust);}}if(w.contact&&dust&&(w.bump||0)>.32&&speed>9){emit(w,v,true);if(w.bump>.65)emit(w,v,true);}if(w.contact&&((w.rutDepth>.015&&speed>1)||(!dust&&speed>7&&w.slip>.38)||(speed>2&&launch>.55)||(dust&&speed>9&&w.slip>.48)))markWheel(w,i);else last[i]=null;});
   // One shared pool; rivals emit fewer particles than the player. No per-bot GPU buffers.
   for(const rival of rivals){const rv=rival.velocity??rival.body.linvel(),rs=rival.speed||0;if(rs<3&&!rival.wheels.some(w=>w.launchSmoke>.2))continue;for(const w of rival.wheels){if(!w.contact)continue;const launch=w.launchSmoke||0;if(launch>.25||rs>3&&["water","mud","snow"].includes(w.groundSurface?.particle)&&Math.random()<.55||rs>9&&Math.random()<.30)emit(w,rv,true,launch>.6);}}
  }
  if(!particles.visible)return;
  let active=0;
  const drag=Math.exp(-dt*.4);
  for(let i=0;i<N;i++){if(life[i]<=0)continue;life[i]-=dt;if(life[i]<=0){opacity[i]=0;p[i*3]=1e5;continue;}active++;const age=1-life[i]/total[i],fade=Math.min(1,age*9)*(1-age)**1.7;size[i]=base[i]*(1+age*(ballistic[i]?.35:3.1));opacity[i]=fade*(ballistic[i]?.9:.57);if(ballistic[i])vel[i].y-=9.81*dt;angle[i]+=dt*.12;for(let j=0;j<3;j++)p[i*3+j]+=vel[i].getComponent(j)*dt;vel[i].multiplyScalar(drag);if(ballistic[i]&&p[i*3+1]<track.height(p[i*3],p[i*3+2])){life[i]=0;opacity[i]=0;p[i*3]=1e5;}}
  particles.visible=active>0;
  for(const name of ['position','tint','radius','opacity','angle'])particles.geometry.attributes[nodeMaterials&&name==='position'?'particleCenter':name].needsUpdate=true;
 }};
}