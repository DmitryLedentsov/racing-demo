import * as T from 'three';
const N=400,MARKS=1200,V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
function smokeMap(){
 const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),im=g.createImageData(128,128);
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){const u=(x-63.5)/63.5,v=(y-63.5)/63.5,r=Math.hypot(u,v),n=.76+.13*Math.sin(u*17+v*9)+.09*Math.sin(u*29-v*21)+.08*Math.sin(u*43+v*31),a=Math.max(0,1-r)**1.55*n;const i=(y*128+x)*4;im.data.set([255,255,255,Math.round(a*255)],i);}
 g.putImageData(im,0,0);const map=new T.CanvasTexture(c);map.minFilter=map.magFilter=T.LinearFilter;map.generateMipmaps=false;return map;
}
export function createTireEffects(scene,track,vehicle,renderer){
 const p=new Float32Array(N*3),color=new Float32Array(N*3),size=new Float32Array(N),opacity=new Float32Array(N),angle=new Float32Array(N),life=new Float32Array(N),total=new Float32Array(N),base=new Float32Array(N),vel=Array.from({length:N},()=>V()),g=new T.BufferGeometry();
 for(const [name,arr,k] of [['position',p,3],['tint',color,3],['radius',size,1],['opacity',opacity,1],['angle',angle,1]])g.setAttribute(name,new T.BufferAttribute(arr,k).setUsage(T.DynamicDrawUsage));
 p.fill(1e5);const tex=smokeMap(),material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{smoke:{value:tex},screen:{value:650}},vertexShader:`attribute float radius,opacity,angle;attribute vec3 tint;varying float alpha,rot;varying vec3 col;uniform float screen;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(radius*screen*projectionMatrix[1][1]/max(1.,-mv.z),1.,96.);alpha=opacity;rot=angle;col=tint;}`,fragmentShader:`uniform sampler2D smoke;varying float alpha,rot;varying vec3 col;void main(){vec2 q=gl_PointCoord-.5;float c=cos(rot),s=sin(rot);vec2 uv=mat2(c,-s,s,c)*q+.5;float a=texture2D(smoke,uv).a*alpha;if(a<.006)discard;gl_FragColor=vec4(col,a);}`});
 const particles=new T.Points(g,material);particles.frustumCulled=false;scene.add(particles);let next=0,clock=0;
 const marks=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0x17141b,transparent:true,opacity:.38,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),MARKS);
 marks.count=0;marks.frustumCulled=false;marks.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(marks);const dummy=new T.Object3D(),last=Array.from({length:4},()=>null);let mark=0;
 function emit(w,v,dust){const i=next++%N;const lifetime=dust?1.1+Math.random()*1.35:.75+Math.random()*1.15;life[i]=total[i]=lifetime;base[i]=dust?.22+Math.random()*.18:.16+Math.random()*.13;size[i]=base[i];angle[i]=Math.random()*6.28;p.set([w.point.x+(Math.random()-.5)*.11,w.point.y+.17,w.point.z+(Math.random()-.5)*.11],i*3);vel[i].set(-v.x*.035+(Math.random()-.5)*.65,.18+Math.random()*.28,-v.z*.035+(Math.random()-.5)*.65);color.set(dust?[.25,.21,.17]:[.30,.31,.36],i*3);opacity[i]=0;}
 function markWheel(w,i){const cur=w.point.clone();if(last[i]){const prev=last[i],dx=cur.x-prev.x,dz=cur.z-prev.z,d=Math.hypot(dx,dz);if(d>.13&&d<2.1){const x=(cur.x+prev.x)*.5,z=(cur.z+prev.z)*.5;dummy.position.set(x,track.height(x,z)+.062,z);dummy.scale.set(.18,1,d+.08);dummy.rotation.set(0,Math.atan2(dx,dz),0);dummy.updateMatrix();marks.setMatrixAt(mark++%MARKS,dummy.matrix);marks.count=Math.min(MARKS,mark);marks.instanceMatrix.needsUpdate=true;}if(d>.13)last[i]=cur;}else last[i]=cur;}
 const screen=new T.Vector2();
 return {update(dt){
  clock+=dt;const v=vehicle.body.linvel(),speed=vehicle.speed||0;renderer.getDrawingBufferSize(screen);material.uniforms.screen.value=screen.y;
  if(clock>.030){clock=0;vehicle.wheels.forEach((w,i)=>{const dust=w.contact&&track.surface(w.point.x,w.point.z).name==='GRAVEL';if(w.contact&&speed>7&&(dust||w.slip>.28)){if(Math.random()<Math.min(1,(dust?.65:w.slip)*1.2)){emit(w,v,dust);if(w.slip>.6)emit(w,v,dust);}}if(w.contact&&speed>7&&!dust&&w.slip>.38)markWheel(w,i);else last[i]=null;});}
  for(let i=0;i<N;i++){if(life[i]<=0)continue;life[i]-=dt;if(life[i]<=0){opacity[i]=0;p[i*3]=1e5;continue;}const age=1-life[i]/total[i],fade=Math.min(1,age*9)*(1-age)**1.7;size[i]=base[i]*(1+age*3.1);opacity[i]=fade*.57;angle[i]+=dt*.12;for(let j=0;j<3;j++)p[i*3+j]+=vel[i].getComponent(j)*dt;vel[i].multiplyScalar(Math.exp(-dt*.4));}
  for(const name of ['position','tint','radius','opacity','angle'])g.attributes[name].needsUpdate=true;
 }};
}