import {surfaces,resolveSurface,createSurfaceWeather} from './surface-physics.js';
import * as T from 'three';
import R from 'rapier';
import {pixelMaterial} from './graphics.js?v=vfx1';
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), TAU=Math.PI*2;
function rng(seed=81){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
const rnd=rng();
const rand=(a,b)=>a+(b-a)*rnd();
function canvasTex(size,draw,repeat=1){const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');draw(g,size);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(repeat,repeat);t.magFilter=T.NearestFilter;t.minFilter=T.LinearMipmapLinearFilter;t.anisotropy=4;return t;}
function noise(g,n,base,spread){let im=g.createImageData(n,n);for(let i=0;i<im.data.length;i+=4){const a=rand(-spread,spread)+rand(-spread*.4,spread*.4);for(let j=0;j<3;j++)im.data[i+j]=Math.max(0,Math.min(255,base[j]+a));im.data[i+3]=255;}g.putImageData(im,0,0);}
function asphalt(){return canvasTex(256,(g,n)=>{noise(g,n,[63,57,57],20);for(let j=0;j<170;j++){g.fillStyle=rnd()>.5?'#b0a39738':'#100d134c';g.fillRect(rand(0,n),rand(0,n),rand(1,5),rand(1,2));}for(let j=0;j<22;j++){let x=rand(0,n),y=rand(0,n);g.strokeStyle='#1f1b1e88';g.lineWidth=rand(.5,1.4);g.beginPath();g.moveTo(x,y);for(let i=0;i<5;i++){x+=rand(-7,7);y+=rand(-7,7);g.lineTo(x,y);}g.stroke();}for(let j=0;j<14;j++){g.fillStyle='#100c172c';g.beginPath();g.ellipse(rand(0,n),rand(0,n),rand(5,31),rand(2,9),rand(0,TAU),0,TAU);g.fill();}},1);}
function brick(){return canvasTex(256,(g,n)=>{noise(g,n,[58,43,38],9);for(let y=0;y<16;y++)for(let x=-1;x<9;x++){const a=x*32+(y%2)*16,b=y*16;const t=rand(-15,15);g.fillStyle='rgb('+Math.floor(113+t)+','+Math.floor(62+t)+','+Math.floor(44+t)+')';g.fillRect(a+1,b+1,30,14);g.fillStyle='#db9a6924';g.fillRect(a+1,b+1,30,2);g.fillStyle='#21191855';g.fillRect(a+1,b+13,30,2);for(let i=0;i<35;i++){g.fillStyle=rnd()>.5?'#e4b7a225':'#21191a36';g.fillRect(a+rand(2,29),b+rand(2,13),rand(1,3),1);}}},2);}
function concrete(){return canvasTex(256,(g,n)=>{noise(g,n,[102,94,83],22);for(let i=0;i<80;i++){g.fillStyle='#261b1c25';g.fillRect(rand(0,n),rand(0,n),rand(1,4),rand(5,50));}g.fillStyle='#322d2b88';g.fillRect(0,0,256,2);g.fillRect(0,128,256,2);g.fillRect(0,0,2,128);g.fillRect(128,128,2,128);},2);}
function metal(){return canvasTex(128,(g,n)=>{noise(g,n,[78,81,75],10);for(let i=0;i<8;i++){const x=i*16;g.fillStyle='#1c232388';g.fillRect(x,0,3,n);g.fillStyle='#c1bba62c';g.fillRect(x+4,0,2,n);}for(let i=0;i<65;i++){g.fillStyle='#9c452a40';g.fillRect(rand(0,n),rand(0,n),rand(1,5),rand(4,28));}},2);}
function earth(){return canvasTex(256,(g,n)=>{noise(g,n,[64,57,43],23);for(let i=0;i<2000;i++){g.fillStyle=rnd()>.4?'#a6996a44':'#211f1a66';g.fillRect(rand(0,n),rand(0,n),rand(1,4),rand(1,3));}},1);}
function mat(color,opts={}){return pixelMaterial(new T.MeshStandardMaterial({color,roughness:.83,...opts}));}
export function makeTrack(){
 const curve=new T.CatmullRomCurve3([[-43,-67],[-44,-27],[-44,32],[-28,66],[12,73],[47,50],[55,4],[49,-41],[27,-70],[-10,-76]].map(([x,z])=>v(x,0,z)),true,'catmullrom',.42);
 const N=380,points=curve.getSpacedPoints(N).slice(0,N),normals=points.map((p,i)=>{const a=points[(i+N-1)%N],b=points[(i+1)%N],d=b.clone().sub(a).normalize();return v(-d.z,0,d.x);});
 const spawn=points[18], tangent=points[19].clone().sub(points[17]).normalize();
 function nearest(x,z){let best=1e10,index=0;for(let i=0;i<N;i++){const p=points[i],d=(p.x-x)**2+(p.z-z)**2;if(d<best){best=d;index=i;}}return {distance:Math.sqrt(best),index};}
 function height(x,z){const bump=(cx,cz,sx,sz,h)=>h*Math.exp(-(((x-cx)/sx)**2+((z-cz)/sz)**2));return .045*Math.sin(x*.29)*Math.sin(z*.27)+bump(53,18,8,2.4,.22)+bump(53,9,8,2.5,.32)+bump(52,-1,8,3,.43)+bump(-25,66,9,12,.32);}
 const weather=createSurfaceWeather();
 function surface(x,z,speed=0){const n=nearest(x,z);return resolveSurface(n.distance>6.7?surfaces.gravel:n.distance>5.65?surfaces.concrete:x>32&&z>27?surfaces.damp:surfaces.asphalt,weather.wetness,weather.override,speed);}
 return {curve,points,normals,nearest,height,surface,weather,spawn:{x:spawn.x,z:spawn.z,yaw:Math.atan2(tangent.x,tangent.z)}};
}
export function buildDistrict(scene,world,track){
 const roadTex=asphalt(),brickTex=brick();const roadBump=roadTex.clone(),brickBump=brickTex.clone();roadBump.colorSpace=T.NoColorSpace;brickBump.colorSpace=T.NoColorSpace;roadBump.needsUpdate=brickBump.needsUpdate=true;
 const road=mat(0xffffff,{map:roadTex,bumpMap:roadBump,bumpScale:.035,roughness:.57,metalness:.12}),gravel=mat(0xd0b7a2,{map:earth()}),bricks=mat(0xffffff,{map:brickTex,bumpMap:brickBump,bumpScale:.06}),cement=mat(0xb9a797,{map:concrete()}),steel=mat(0x9ca3a2,{map:metal(),metalness:.4,roughness:.69}),rust=mat(0x70513e,{map:metal()}),dark=mat(0x27252b),paint=mat(0xcbbd91,{roughness:.78}),red=mat(0x8c3d2c),glass=mat(0x344c48,{roughness:.33,metalness:.45}), amber=new T.MeshStandardMaterial({color:0xff9a4f,emissive:0xff6a21,emissiveIntensity:3}),green=new T.MeshStandardMaterial({color:0xb8de7a,emissive:0x9ecb34,emissiveIntensity:2.6}),white=new T.MeshStandardMaterial({color:0xc2cec2,emissive:0x93d8bc,emissiveIntensity:1.6});
 const batch=new Map(),unit=new T.BoxGeometry(1,1,1),dummy=new T.Object3D();
 function box(x,y,z,w,h,d,m,yaw=0,collide=false){if(!batch.has(m))batch.set(m,[]);batch.get(m).push([x,y,z,w,h,d,yaw]);if(collide){const q=new T.Quaternion().setFromAxisAngle(v(0,1,0),yaw);world.createCollider(R.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z).setRotation(q).setFriction(.65));}}
 function mesh(geo,m,x,y,z){const a=new T.Mesh(geo,m);a.position.set(x,y,z);a.castShadow=true;a.receiveShadow=true;scene.add(a);return a;}
 const ground=new T.PlaneGeometry(280,280,280,280);ground.rotateX(-Math.PI/2);const gp=ground.attributes.position,gu=ground.attributes.uv;for(let i=0;i<gp.count;i++){const x=gp.getX(i),z=gp.getZ(i);gp.setY(i,track.height(x,z));gu.setXY(i,x/7,z/7);}ground.computeVertexNormals();mesh(ground,gravel,0,0,0);world.createCollider(R.ColliderDesc.trimesh(new Float32Array(gp.array),new Uint32Array(ground.index.array)).setFriction(.9));
 function ribbon(offset,width,m,lift=.035){const p=[],uv=[],idx=[],N=track.points.length,cols=Math.max(1,Math.ceil(width/.85));for(let i=0;i<=N;i++){const j=i%N,c=track.points[j],n=track.normals[j];for(let k=0;k<=cols;k++){const a=offset+(k/cols-.5)*width,x=c.x+n.x*a,z=c.z+n.z*a;p.push(x,track.height(x,z)+lift,z);uv.push(x/5,z/5);}if(i<N)for(let k=0;k<cols;k++){const a=i*(cols+1)+k,b=a+cols+1;idx.push(a,a+1,b,a+1,b+1,b);}}const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();const obj=mesh(g,m,0,0,0);obj.castShadow=false;return obj;}
 ribbon(0,13.4,cement,.025);ribbon(0,11.3,road,.045);ribbon(-5.3,.12,paint,.06);ribbon(5.3,.12,paint,.06);
 for(let i=0;i<track.points.length;i+=7){const p=track.points[i],q=track.points[(i+1)%track.points.length],yaw=Math.atan2(q.x-p.x,q.z-p.z);box(p.x,track.height(p.x,p.z)+.065,p.z,.12,.018,2.8,paint,yaw);}
 // Pools of colored light baked into projected floor decals, plus a bounded live light pool.
 const glow=canvasTex(128,(g,n)=>{const d=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);d.addColorStop(0,'rgba(255,255,255,.62)');d.addColorStop(.35,'rgba(255,255,255,.25)');d.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=d;g.fillRect(0,0,n,n);});const lamps=[];
 function lamp(x,z,y,color=0xff8940,size=14){lamps.push({x,y,z,color});const m=new T.MeshBasicMaterial({map:glow,color,transparent:true,opacity:.36,depthWrite:false,blending:T.AdditiveBlending});const o=new T.Mesh(new T.PlaneGeometry(size,size),m);o.rotation.x=-Math.PI/2;o.position.set(x,track.height(x,z)+.085,z);scene.add(o);}
 for(let i=4;i<track.points.length;i+=17){const p=track.points[i],n=track.normals[i],s=i%3===0?-1:1,x=p.x+n.x*7.1*s,z=p.z+n.z*7.1*s,y=track.height(x,z),col=i%5===0?0xb5e74b:0xff8a3c;const yaw=Math.atan2(n.x*s,n.z*s);box(x,y+3.1,z,.19,6.2,.19,steel);box(x-n.x*s*1.1,y+6.05,z-n.z*s*1.1,.18,.18,2.3,steel,yaw);box(x-n.x*s*2.15,y+5.88,z-n.z*s*2.15,.42,.18,.65,col===0xb5e74b?green:amber,yaw);lamp(x-n.x*s*3,z-n.z*s*3,y+5.7,col,17);}
 // Industrial buildings. Window bays, lintels, drainage, doors, roof trims and ducts are separate detail.
 function factory(x,z,w,d,h,style=0){
  const y=track.height(x,z),wall=style===1?cement:bricks;box(x,y+h/2,z,w,h,d,wall,0,true);box(x,y+h+.19,z,w+.45,.38,d+.45,dark);box(x,y+.28,z,w+.12,.55,d+.12,cement);
  for(const s of [-1,1]){for(let bx=x-w/2+1.6;bx<x+w/2-1;bx+=2.9){box(bx,y+h*.63,z+s*(d/2+.03),1.85,1.3,.12,dark);box(bx,y+h*.63,z+s*(d/2+.105),1.58,1.04,.06,rnd()>.65?amber:glass);box(bx,y+h*.63,z+s*(d/2+.16),.075,1.1,.07,steel);box(bx,y+h*.63,z+s*(d/2+.16),1.66,.08,.07,steel);box(bx,y+h*.63-.72,z+s*(d/2+.16),2,.15,.28,cement);}for(let bz=z-d/2+1.6;bz<z+d/2-1;bz+=3){box(x+s*(w/2+.05),y+h*.63,bz,.12,1.45,1.9,dark);box(x+s*(w/2+.13),y+h*.63,bz,.06,1.15,1.64,rnd()>.76?green:glass);box(x+s*(w/2+.2),y+h*.63,bz,.06,1.17,.09,steel);}
  box(x+s*(w/2+.20),y+h*.88,z,.29,.29,d+.2,rust);}
  for(let j=0;j<3;j++){const bx=x+rand(-w*.35,w*.35),bz=z+rand(-d*.35,d*.35);box(bx,y+h+.6,bz,1.2,1.1,1.6,steel);box(bx,y+h+1.28,bz,1.4,.2,1.8,dark);}
  box(x,y+1.45,z+d/2+.08,3.8,2.9,.2,dark);box(x,y+1.4,z+d/2+.2,3.4,2.7,.1,steel);
 }
 for(let z=-68;z<=53;z+=19){factory(-65,z,15,16,rand(7,11));if(z<-35||z>32)factory(-25,z,12,14,rand(6,10),1);}
 for(let z=-43;z<47;z+=22){factory(78,z,16,17,rand(8,13),1);if(z<-20||z>25)factory(27,z,15,15,rand(6,11));}
 for(let x=-25;x<35;x+=21){factory(x,-96,18,13,rand(7,14),1);factory(x,96,18,13,rand(8,12));}
 // Reference-inspired brick passage; service pipes run overhead, with contrasting green exit light.
 const tx=-44,tz=-6;
 for(const side of [-1,1]){const x=tx+side*7.5;box(x,3.35,tz,1.2,6.7,30,bricks,0,true);box(x,5.25,tz,.5,.5,30,rust);box(x,5.9,tz,.42,.42,30,steel);for(let z=tz-14;z<tz+15;z+=4){box(x-side*.67,3.3,z,.35,6.6,.38,cement);box(x-side*.78,4.2,z,.17,.22,1.0,side===1?green:amber);}}
 box(tx,6.8,tz,16,.5,30,steel,0,true);
 for(let z=tz-13;z<=tz+13;z+=3.8){box(tx,6.05,z,15,.36,.42,rust);box(tx,5.75,z+.48,14,.18,.18,steel);const c=z>tz+5?0xb9e746:0xff6830;box(tx,5.68,z,1.0,.13,.43,z>tz+5?green:amber);lamp(tx,z,5.5,c,12);}
 // Service-yard foreground: layered industrial silhouettes, fencing, containers and ducts.
 for(let z=-67;z<-25;z+=7){const x=-34.7,y=track.height(x,z);box(x,y+1.05,z,.12,2.1,.12,steel);box(x,y+1.85,z+3.5,.075,.075,7,steel);box(x,y+.35,z+3.5,.075,.075,7,steel);for(let k=1;k<7;k++)box(x,y+1.1,z+k,.035,1.65,.035,rust);}
 for(let i=0;i<4;i++){const x=-27+i*3.1,z=-29,y=track.height(x,z);box(x,y+1.25,z,2.6,2.5,7.2,i%2?rust:steel,0,true);box(x,y+2.55,z,2.75,.13,7.35,dark);for(let j=0;j<7;j++)box(x,y+1.2,z-3+j,.08,2.2,.09,dark);}
 // Inner yard with obstacles, concrete dividers and scrap; leave wide driving space.
 for(let i=0;i<36;i++){const x=rand(-16,17),z=rand(-40,43);if(track.nearest(x,z).distance<11||Math.abs(x)<6)continue;const w=rand(.8,2),h=rand(.6,1.8),d=rand(.8,2);box(x,track.height(x,z)+h/2,z,w,h,d,i%3===0?rust:cement,rand(0,TAU),true);}
 for(let i=0;i<track.points.length;i+=3){const p=track.points[i],n=track.normals[i];if(p.x< -37&&p.z>-24&&p.z<13)continue;const x=p.x+n.x*6.9,z=p.z+n.z*6.9,y=track.height(x,z);if(i%2===0)box(x,y+.48,z,.14,.95,.14,rust);if(i%3===0){const next=track.points[(i+3)%track.points.length],nextN=track.normals[(i+3)%track.points.length],x2=next.x+nextN.x*6.9,z2=next.z+nextN.z*6.9;box((x+x2)/2,y+.68,(z+z2)/2,.18,.27,Math.hypot(x2-x,z2-z),steel,Math.atan2(x2-x,z2-z));}}

 function sign(text,sub,x,y,z,yaw,w=4,h=1.5,color='#f5b27b'){const c=document.createElement('canvas');c.width=512;c.height=192;const g=c.getContext('2d');g.fillStyle='#1c2221';g.fillRect(0,0,512,192);g.strokeStyle=color;g.lineWidth=7;g.strokeRect(9,9,494,174);g.fillStyle=color;g.font='bold 54px monospace';g.textAlign='center';g.fillText(text,256,86);g.font='23px monospace';g.fillText(sub,256,131);for(let i=0;i<3800;i++){g.fillStyle=i%2?'#100e1417':'#aa7b6422';g.fillRect(rand(0,512),rand(0,192),rand(1,6),1);}const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.magFilter=T.NearestFilter;const a=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map:tex,emissiveMap:tex,emissive:0xffffff,emissiveIntensity:.75,roughness:.8,side:T.DoubleSide}));a.position.set(x,y,z);a.rotation.y=yaw;scene.add(a);}
 sign('SECTOR 09','AUTHORIZED ACCESS',-44,5.55,-21,Math.PI,4.7,1.45);
 sign('EAST WORKS','NIGHT SHIFT / 24H',-57.42,3.8,-49,Math.PI/2,4.4,1.5);
 sign('SERVICE','FUEL / REPAIR',-31.1,3.3,45,-Math.PI/2,4.2,1.5,'#c7e38c');
 sign('SLOW','ROAD WORKS',59,1.7,22,-Math.PI/2,2.4,1.15,'#f9b575');

 // Industrial silhouettes and overhead cables.
 for(let i=0;i<26;i++){const a=i/26*TAU,x=Math.cos(a)*121,z=Math.sin(a)*121,h=rand(9,27);box(x,h/2,z,rand(7,16),h,rand(7,16),dark);if(i%4===0)box(x,h+7,z,1.7,14,1.7,rust);}
 for(let i=0;i<9;i++){const x=-18+i*5,z=84;box(x,5,z,.17,10,.17,steel);box(x,9.3,z,3.4,.16,.16,steel);}
 for(let i=0;i<8;i++){const points=[];for(let k=0;k<=16;k++){const t=k/16;points.push(v(-18+i*5+t*5,9.3-Math.sin(t*Math.PI)*.65,84));}scene.add(new T.Line(new T.BufferGeometry().setFromPoints(points),new T.LineBasicMaterial({color:0x242126})));}
 for(const [m,instances] of batch){const o=new T.InstancedMesh(unit,m,instances.length);instances.forEach(([x,y,z,w,h,d,yaw],i)=>{dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(0,yaw,0);dummy.updateMatrix();o.setMatrixAt(i,dummy.matrix);});o.receiveShadow=true;o.castShadow=true;scene.add(o);}
 // Distant skyline texture: small stars and industrial glow, no flat unlit black void.
 scene.background=new T.Color(0x1e1a24);scene.fog=new T.FogExp2(0x251c28,.0115);
 scene.add(new T.HemisphereLight(0xb4bddf,0x775044,1.15));const moon=new T.DirectionalLight(0x9aadd8,.85);moon.position.set(-35,70,20);scene.add(moon);
 const active=Array.from({length:6},()=>{const l=new T.PointLight(0xff9b58,0,24,1.8);scene.add(l);return l;});
 function updateLights(p){const ordered=lamps.map(l=>({l,d:(l.x-p.x)**2+(l.z-p.z)**2})).sort((a,b)=>a.d-b.d);active.forEach((l,i)=>{const a=ordered[i]?.l;if(!a){l.intensity=0;return;}l.position.set(a.x,a.y,a.z);l.color.setHex(a.color);l.intensity=105;});}
 return {updateLights};
}