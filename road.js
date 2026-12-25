import * as T from 'three';
import R from 'rapier';
import {pixelMaterial} from './graphics.js?v=20261225g';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), TAU=Math.PI*2;
const CHUNK=80,HALF=95,ROAD=4.8;
const smooth=(a,b,x)=>T.MathUtils.smoothstep(x,a,b);
function seeded(n){let s=n|0;return ()=>{s=s+0x6d2b79f5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function hash(n){return seeded(n*7919+9431)();}
const mix=T.MathUtils.lerp;
function noise(x){const i=Math.floor(x),f=x-i;return mix(hash(i)*2-1,hash(i+1)*2-1,f*f*(3-2*f));}
export function makeTrack(){
 function center(z){return 34*Math.sin(z*.0075)+16*Math.sin(z*.015+1.4)+4*Math.sin(z*.022)+noise(z/180)*11;}
 function slope(z){return (center(z+.2)-center(z-.2))/.4;}
 function edge(x,z){return (x-center(z))/Math.sqrt(1+slope(z)**2);}
 function elevation(z){return 2.8*Math.sin(z*.006)+1.2*Math.sin(z*.019)+.55*Math.sin(z*.036);}
 function height(x,z){const d=edge(x,z),off=Math.abs(d),g=smooth(5.2,19,off);
  const road=elevation(z)+.019*Math.sin(z*.44)+.025*Math.sin(z*.17)*Math.cos(d*.48)+.055*Math.sin(z*.11)-.0036*Math.min(off,6)**2;
  const hills=1.2*Math.sin(x*.071+z*.037)+1.8*Math.sin(z*.046-x*.038)+.6*Math.sin(x*.19+z*.15);
  return road+g*(hills+smooth(27,95,off)*(6+9*Math.sin(z*.008+d*.025)**2));}
 function surface(x,z){return Math.abs(edge(x,z))<ROAD+.3?{name:'ASPHALT',grip:1}:{name:'GRAVEL',grip:.70};}
 const spawnAt=z=>({x:center(z),z,yaw:Math.atan2(slope(z),1)});
 return {center,slope,edge,height,surface,spawnAt,spawn:spawnAt(4)};
}
function texture(size,draw,seed=1){const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');draw(g,size,seeded(seed));const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.NearestFilter;t.minFilter=T.LinearMipmapLinearFilter;t.anisotropy=8;return t;}
function field(g,n,r,base,spread){const im=g.createImageData(n,n);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=4*(y*n+x),f=(r()-.5)*spread+(r()-.5)*spread*.65+Math.sin(x*.21)*Math.sin(y*.19)*3;for(let j=0;j<3;j++)im.data[i+j]=Math.max(0,Math.min(255,base[j]+f));im.data[i+3]=255;}g.putImageData(im,0,0);}
function asphalt(){return texture(512,(g,n,r)=>{field(g,n,r,[78,77,80],46);for(let i=0;i<18000;i++){g.fillStyle=r()<.5?'#bdb3a52e':'#10101447';g.fillRect(r()*n,r()*n,1+r()*3,1+r()*2);}for(let i=0;i<36;i++){let x=r()*n,y=r()*n;g.strokeStyle='#25242a6c';g.lineWidth=.6+r()*1.5;g.beginPath();g.moveTo(x,y);for(let j=0;j<8;j++){x+=(r()-.5)*23;y+=(r()-.5)*23;g.lineTo(x,y);}g.stroke();}for(let i=0;i<12;i++){const x=r()*n,y=r()*n;const a=g.createRadialGradient(x,y,0,x,y,16+r()*35);a.addColorStop(0,'#1c1e293d');a.addColorStop(1,'#1c1e2900');g.fillStyle=a;g.fillRect(0,0,n,n);}},17);}
function earth(){return texture(512,(g,n,r)=>{field(g,n,r,[66,73,65],47);for(let i=0;i<19000;i++){const x=r()*n,y=r()*n;g.fillStyle=['#a0a08345','#29332b75','#565b4755','#191f2350'][Math.floor(r()*4)];g.fillRect(x,y,1+r()*4,1+r()*3);}},28);}
function bark(){return texture(128,(g,n,r)=>{field(g,n,r,[68,59,57],32);for(let i=0;i<160;i++){g.fillStyle=r()<.5?'#211d2560':'#a48b6b40';g.fillRect(r()*n,r()*n,1+r()*3,4+r()*50);}},42);}
function needles(){return texture(128,(g,n,r)=>{field(g,n,r,[52,72,65],47);for(let i=0;i<5000;i++){g.fillStyle=r()<.4?'#a2ac7560':'#1a2c2d64';g.fillRect(r()*n,r()*n,1+r()*3,1+r()*2);}},44);}
function material(c,options={}){return pixelMaterial(new T.MeshStandardMaterial({color:c,roughness:.89,...options}),.17);}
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
 const mesh=new T.Mesh(geo,mat);mesh.frustumCulled=false;mesh.renderOrder=-100;scene.add(mesh);return mesh;
}
function makeTreeGeometry(){
 const verts=[],colors=[],indices=[],r=seeded(71);function cone(y,h,radius,phase,shade){const seg=9,base=verts.length/3;for(let j=0;j<seg;j++){const a=j/seg*TAU+phase,rr=radius*(.78+r()*.34);verts.push(Math.cos(a)*rr,y+(r()-.5)*.24,Math.sin(a)*rr);colors.push(shade,shade*(1+r()*.17),shade*.95);}verts.push(.12*Math.sin(phase),y+h,.07*Math.cos(phase));colors.push(shade*1.23,shade*1.30,shade*1.14);for(let j=0;j<seg;j++)indices.push(base+j,base+seg,base+(j+1)%seg);}
 for(let i=0;i<9;i++){const t=i/9;cone(1.15+t*5.4,1.6-t*.55,(1-t)*1.75+.13,i*1.9,.55+t*.33);}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();return g;
}
export function buildDistrict(scene,world,track){
 const roadTex=asphalt(),groundTex=earth();
 const roadMat=material(0xffffff,{map:roadTex,bumpMap:roadTex,bumpScale:.035,roughness:.73,metalness:.06});
 const dirtMat=material(0xa6afaa,{map:groundTex,bumpMap:groundTex,bumpScale:.10});
 const paint=material(0xe4ddbb,{roughness:.95});const yellow=material(0xdeb772);const metal=material(0x89979b,{metalness:.35,roughness:.55});const pole=material(0x555761);const treeMat=material(0x738a83,{vertexColors:true,side:T.DoubleSide});const trunkMat=material(0xb2a08e,{map:bark()});
 const rockMat=material(0x88868b,{map:groundTex,roughness:.97});const reflector=new T.MeshStandardMaterial({color:0xf2bd80,emissive:0xff9f46,emissiveIntensity:1.6});
 const pine=makeTreeGeometry(),trunk=new T.CylinderGeometry(.13,.22,6.6,7),rock=new T.IcosahedronGeometry(1,1),box=new T.BoxGeometry(1,1,1);
 const grassMat=material(0x72836f,{side:T.DoubleSide});const grassGeo=new T.BufferGeometry();grassGeo.setAttribute('position',new T.Float32BufferAttribute([-.17,0,0,-.045,.52,0,.03,0,0,.02,0,0,.22,.38,.07,.07,0,.07,0,0,-.11,.04,.65,.13,.10,0,.11],3));grassGeo.computeVertexNormals();
 const sun=new T.DirectionalLight(0x8db6ed,1.18);sun.position.set(-80,100,60);scene.add(sun,new T.HemisphereLight(0x94acd6,0x53543c,1.2));scene.fog=new T.FogExp2(0x272b41,.0063);const dome=sky(scene);
 const distant=new T.Group();scene.add(distant);
 // Layered silhouettes, asymmetric ridge profiles and atmospheric depth.
 for(let layer=0;layer<3;layer++){const N=180,p=[],ix=[],rad=205+layer*115,rs=seeded(555+layer);let phase=rs()*6;
  for(let i=0;i<=N;i++){const a=i/N*TAU,h=15+layer*9+13*Math.sin(a*4+phase)**2+11*Math.sin(a*9+phase)**2+rs()*7;p.push(Math.cos(a)*rad,-15,Math.sin(a)*rad,Math.cos(a)*rad,h,Math.sin(a)*rad);if(i<N){const k=i*2;ix.push(k,k+1,k+2,k+1,k+3,k+2);}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(ix);const m=new T.MeshBasicMaterial({color:[0x1b2532,0x262d43,0x34364b][layer],side:T.DoubleSide,fog:false});const mesh=new T.Mesh(g,m);mesh.renderOrder=-80+layer;distant.add(mesh);}
 const chunks=new Map(), dummy=new T.Object3D();
 const lamps=Array.from({length:4},()=>{const l=new T.PointLight(0xffb270,0,30,1.7);scene.add(l);return l;});
 const lightTex=texture(128,(g,n)=>{let a=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);a.addColorStop(0,'rgba(255,255,255,.55)');a.addColorStop(.3,'rgba(255,255,255,.21)');a.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=a;g.fillRect(0,0,n,n);});
 const lampMat=new T.MeshStandardMaterial({color:0xffbe83,emissive:0xff9949,emissiveIntensity:3.5});
 const glowMat=new T.MeshBasicMaterial({map:lightTex,color:0xff8e43,transparent:true,opacity:.32,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-1});
 function strip(z0,z1,a,b,material,raise=0,steps=80,cols=1){const p=[],uv=[],ix=[];for(let i=0;i<=steps;i++){const z=mix(z0,z1,i/steps),c=track.center(z),s=Math.sqrt(1+track.slope(z)**2);for(let j=0;j<=cols;j++){const x=c+mix(a,b,j/cols)*s;p.push(x,track.height(x,z)+raise,z);uv.push(x/5,z/5);}if(i<steps)for(let j=0;j<cols;j++){const k=i*(cols+1)+j,l=k+cols+1;ix.push(k,l,k+1,k+1,l,l+1);}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();const mesh=new T.Mesh(g,material);mesh.receiveShadow=true;return mesh;}
 function batch(group,geo,mat,list){if(!list.length)return;const mesh=new T.InstancedMesh(geo,mat,list.length);list.forEach(([x,y,z,sx,sy,sz,a],i)=>{dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);dummy.rotation.set(0,a||0,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.computeBoundingSphere();group.add(mesh);}
 function createChunk(id){const z0=id*CHUNK,z1=z0+CHUNK,r=seeded(id*2719+867),group=new T.Group(),colliders=[],lights=[];scene.add(group);
  const ground=strip(z0,z1,-HALF,HALF,dirtMat,0,80,190);group.add(ground);const g=ground.geometry;colliders.push(world.createCollider(R.ColliderDesc.trimesh(new Float32Array(g.attributes.position.array),new Uint32Array(g.index.array)).setFriction(.9)));
  group.add(strip(z0,z1,-ROAD-.45,ROAD+.45,roadMat,.028,80,14));
  for(const s of [-1,1])group.add(strip(z0,z1,s*4.45-.055,s*4.45+.055,paint,.045,80));
  for(let z=Math.ceil(z0/8)*8;z<z1;z+=8)group.add(strip(z,Math.min(z+3.1,z1),-.065,.065,yellow,.048,4));
  const trees=[],trunks=[],rocks=[],grass=[],posts=[],rails=[],ref=[],poles=[],heads=[];
  for(let i=0;i<190;i++){const z=z0+r()*CHUNK,s=r()>.5?1:-1,d=8+r()*61,x=track.center(z)+s*d,y=track.height(x,z),scale=.52+r()*1.12;
   if(d<10||r()<.10){rocks.push([x,y+.24,z,.22+r()*.8,.25+r()*.65,.35+r()*.8,r()*TAU]);continue;}
   trees.push([x,y,z,scale*(.8+r()*.4),scale,scale,r()*TAU]);trunks.push([x,y+3.3*scale,z,scale,scale,scale,0]);}
  for(let i=0;i<320;i++){const z=z0+r()*CHUNK,s=r()>.5?1:-1,x=track.center(z)+s*(5.6+r()*13),y=track.height(x,z);grass.push([x,y,z,.7+r(),.5+r()*.7,.7+r(),r()*TAU]);}
  for(let z=Math.ceil(z0/10)*10;z<z1;z+=10){const c=track.center(z),f=track.slope(z),yaw=Math.atan2(f,1);for(const s of [-1,1]){const x=c+s*5.9*Math.sqrt(1+f*f),y=track.height(x,z);posts.push([x,y+.48,z,.15,.96,.16,yaw]);ref.push([x,y+.79,z,.17,.13,.18,yaw]);}}
  // Roadside lights are sparse; stretches between them are lit by moon and headlights.
  if((id%3+3)%3!==1){const z=z0+35,s=id%2===0?1:-1,x=track.center(z)+s*6.3,y=track.height(x,z);poles.push([x,y+3.3,z,.15,6.6,.15,0],[x-s*1.1,y+6.45,z,2.3,.13,.13,0]);heads.push([x-s*2.15,y+6.28,z,.45,.17,.72,0]);lights.push({x:x-s*2.1,y:y+6.1,z});const glow=new T.Mesh(new T.PlaneGeometry(19,19),glowMat);glow.rotation.x=-Math.PI/2;glow.position.set(x-s*2.5,y+.085,z);group.add(glow);}
  batch(group,pine,treeMat,trees);batch(group,trunk,trunkMat,trunks);batch(group,rock,rockMat,rocks);batch(group,grassGeo,grassMat,grass);batch(group,box,metal,posts);batch(group,box,reflector,ref);batch(group,box,pole,poles);batch(group,box,lampMat,heads);
  if(id%4===0){const z=z0+62,s=id%8===0?1:-1,x=track.center(z)+s*11,y=track.height(x,z);const c=document.createElement('canvas');c.width=256;c.height=128;const ctx=c.getContext('2d');ctx.fillStyle='#283e42';ctx.fillRect(0,0,256,128);ctx.strokeStyle='#c9d1c5';ctx.lineWidth=5;ctx.strokeRect(6,6,244,116);ctx.font='bold 34px monospace';ctx.textAlign='center';ctx.fillStyle='#e2d8af';ctx.fillText('ROUTE 09',128,51);ctx.font='18px monospace';ctx.fillText('NIGHT ROAD',128,90);const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.magFilter=T.NearestFilter;const mat=new T.MeshStandardMaterial({map:tex,emissiveMap:tex,emissive:0xffffff,emissiveIntensity:.23,side:T.DoubleSide});const sign=new T.Mesh(new T.PlaneGeometry(3.2,1.6),mat);sign.position.set(x,y+2.7,z);sign.rotation.y=Math.PI;group.add(sign);batch(group,box,metal,[[x,y+1,z,.16,2,.16,0]]);sign.userData.ownedMat=true;}
  chunks.set(id,{group,colliders,lights});
 }
 const shared=new Set([pine,trunk,rock,box,grassGeo]);
 function removeChunk(id,c){for(const collider of c.colliders)world.removeCollider(collider,false);c.group.traverse(o=>{if(o.geometry&&!shared.has(o.geometry))o.geometry.dispose();if(o.userData.ownedMat){o.material.map.dispose();o.material.dispose();}if(o.isInstancedMesh)o.dispose();});scene.remove(c.group);chunks.delete(id);}
 let last=Infinity;
 function stream(z){const id=Math.floor(z/CHUNK);if(id===last)return;last=id;for(let n=id-3;n<=id+5;n++)if(!chunks.has(n))createChunk(n);for(const [n,c] of chunks)if(n<id-3||n>id+5)removeChunk(n,c);}
 function updateLights(p){stream(p.z);dome.position.copy(p);distant.position.set(track.center(p.z),0,p.z);const a=[...chunks.values()].flatMap(c=>c.lights).sort((a,b)=>(a.x-p.x)**2+(a.z-p.z)**2-((b.x-p.x)**2+(b.z-p.z)**2));lamps.forEach((l,i)=>{if(!a[i]){l.intensity=0;return;}l.position.set(a[i].x,a[i].y,a[i].z);l.intensity=100;});}
 stream(track.spawn.z);return {updateLights,stream,chunkCount:()=>chunks.size};
}