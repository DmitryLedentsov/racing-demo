import * as T from 'three';
import {createPrecipitationField,MAX_PRECIPITATION,PRECIP_HALF} from './precipitation-field.js';
import {particlePhotoAtlas,PHOTO,photoUV} from './particle-photo-atlas.js';
import {createPrecipitationMaterial} from './precipitation-material.js';
import {PARTICLE_QUALITY} from './particle-quality.js';

const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cells=Array.from({length:64},(_,i)=>photoUV(i)),fullUV=[0,0,1,1],fallbackSky=new T.Color(.6,.65,.72);
function quadBuffer(capacity,nodeMaterials,slots=1){
 const position=new Float32Array(capacity*12),data=new Float32Array(capacity*12),uv=new Float32Array(capacity*8),index=new (capacity*4>65536?Uint32Array:Uint16Array)(capacity*6);
 for(let i=0;i<capacity;i++){const k=i*4;index.set([k,k+1,k+2,k,k+2,k+3],i*6);}
 const ia=new T.BufferAttribute(index,1),usage=nodeMaterials?T.StaticDrawUsage:T.StreamDrawUsage;
 const geometries=Array.from({length:slots},()=>{
  const g=new T.BufferGeometry();g.setIndex(ia);g.setAttribute('uv',new T.BufferAttribute(uv,2).setUsage(usage));
  g.setAttribute('position',new T.BufferAttribute(position,3).setUsage(usage));g.setAttribute('particleData',new T.BufferAttribute(data,3).setUsage(usage));g.setDrawRange(0,0);return g;
 });let slot=0;
 function write(i,bx,by,bz,sx,sy,sz,tx,ty,tz,alpha,light,near,cell=-1){
  const j=i*12;
  position[j]=bx-sx;position[j+1]=by-sy;position[j+2]=bz-sz;position[j+3]=bx+sx;position[j+4]=by+sy;position[j+5]=bz+sz;
  position[j+6]=bx+tx+sx;position[j+7]=by+ty+sy;position[j+8]=bz+tz+sz;position[j+9]=bx+tx-sx;position[j+10]=by+ty-sy;position[j+11]=bz+tz-sz;
  for(let k=0;k<4;k++){data[j+k*3]=alpha;data[j+k*3+1]=light;data[j+k*3+2]=near;}
  const [u0,v0,u1,v1]=cell<0?fullUV:cells[cell],o=i*8,bottom=cell<0?v0:v1,top=cell<0?v1:v0;
  uv[o]=u0;uv[o+1]=bottom;uv[o+2]=u1;uv[o+3]=bottom;uv[o+4]=u1;uv[o+5]=top;uv[o+6]=u0;uv[o+7]=top;
 }
 function upload(mesh,count){
  if(count){slot=(slot+1)%geometries.length;mesh.geometry=geometries[slot];
   for(const name of ['position','particleData','uv']){const a=mesh.geometry.attributes[name];a.clearUpdateRanges();a.addUpdateRange(0,count*4*a.itemSize);a.needsUpdate=true;}
  }
  mesh.geometry.setDrawRange(0,count*6);mesh.visible=count>0;
 }
 return {geometry:geometries[0],write,upload,dispose(){for(const g of geometries)g.dispose();}};
}
export function createWorldPrecipitation(scene,air,{random=Math.random,capacity=MAX_PRECIPITATION,nodeMaterials=false,renderer=null,track=null,keyLight=null,getSkyProfile=()=>null,getVehicle=()=>null}={}){
 const field=createPrecipitationField(air,{random,capacity}),atlas=particlePhotoAtlas(),useNodes=renderer?renderer.isWebGPURenderer===true:nodeMaterials;
 const buffer=quadBuffer(capacity,nodeMaterials,nodeMaterials?1:3),mat=createPrecipitationMaterial(atlas,useNodes);
 const mesh=new T.Mesh(buffer.geometry,mat);mesh.name='World precipitation';mesh.frustumCulled=false;mesh.visible=false;mesh.layers.set(2);mesh.renderOrder=15;scene.add(mesh);
 const splashes=Array.from({length:96},()=>({x:0,y:0,z:0,age:1,life:.4,r:.04,boost:0}));
 const splashBuffer=quadBuffer(splashes.length,nodeMaterials),splashMaterial=createPrecipitationMaterial(atlas,useNodes,true);
 const splashMesh=new T.Mesh(splashBuffer.geometry,splashMaterial);splashMesh.name='Rain ground impacts';splashMesh.layers.set(2);splashMesh.frustumCulled=false;splashMesh.visible=false;scene.add(splashMesh);
 let quality=PARTICLE_QUALITY.high,weather='off',amount=0,density=1,enabled=false,groundEnabled=true,visible=0,splashCount=0,opticalCount=0,cursor=0;
 const lampPosition=new T.Vector3(),lampDirection=new T.Vector3(),sky=new T.Vector3();let lampPower=0,ambient=1;
 const optics={mesh,get active(){return quality.rainOptics&&mesh.visible&&!field.snow&&opticalCount>0;},setSceneColor(map,w,h){mat.userData.setSceneColor(map,w,h);}};
 scene.userData.precipitationOptics=optics;
 function refresh(){field.set(weather,amount,density*quality.precipitation*(weather==='snow'?1.35:1),enabled);mat.uniforms.matte.value=field.snow;if(!field.wanted){buffer.upload(mesh,0);visible=0;}if(field.snow||!field.wanted||!groundEnabled){splashBuffer.upload(splashMesh,0);splashCount=0;for(const p of splashes)p.age=p.life;}}
 function set(mode,intensity,factor,show,ground=true){weather=mode;amount=intensity;density=factor;enabled=show;groundEnabled=ground;refresh();}
 function setQuality(name){if(PARTICLE_QUALITY[name]){quality=PARTICLE_QUALITY[name];refresh();}}
 function reset(){field.reset();buffer.upload(mesh,0);splashBuffer.upload(splashMesh,0);visible=splashCount=opticalCount=0;for(const p of splashes)p.age=p.life;}
 function lights(){
  const profile=getSkyProfile(),c=profile?.ambientColor??scene.fog?.color??fallbackSky,sun=keyLight?.intensity??1.2;
  const hemi=profile?.hemiIntensity??.85;ambient=clamp(.10+Math.sqrt(Math.max(0,sun))*.22+hemi*.48,.10,1.15);sky.set(c.r,c.g,c.b).multiplyScalar(clamp(.42+hemi*.62+sun*.16,.22,1.3));
  mat.uniforms.skyTint.value.copy(sky);splashMaterial.uniforms.skyTint.value.copy(sky);
  const car=getVehicle();lampPower=car?.root?.visible?(car.headPower??(car.lightInfo?.on?1:0)):0;
  if(lampPower){lampDirection.set(0,0,1).applyQuaternion(car.root.quaternion);lampPosition.copy(car.root.position).addScaledVector(lampDirection,1.8);lampPosition.y+=.35;}
 }
 function lighting(x,y,z){
  if(!lampPower)return ambient;const dx=x-lampPosition.x,dy=y-lampPosition.y,dz=z-lampPosition.z,d2=dx*dx+dy*dy+dz*dz;
  if(d2<.05||d2>500)return ambient;const cone=(dx*lampDirection.x+dy*lampDirection.y+dz*lampDirection.z)/Math.sqrt(d2);
  return ambient+lampPower*clamp((cone-.76)*7,0,1)*Math.max(0,1-d2/500)*1.7/(1+d2*.022);
 }
 function addSplash(x,y,z){
  const surface=track.surface(x,z),wet=surface.particle==='water',hard=surface.name==='ASPHALT'||wet;
  if(random()>(hard?.86:.25))return;
  const limit=quality.splashes;if(!limit)return;const s=splashes[cursor++%limit];s.x=x;s.y=y+.012;s.z=z;s.age=0;s.life=.25+random()*.26;s.r=(wet?.047:.028)+random()*.036;s.boost=hard?1:.6;
 }
 function update(dt,camera){
  if(!field.wanted){mesh.visible=false;splashMesh.visible=false;return;}
  camera.updateMatrixWorld();const m=camera.matrixWorld.elements,eye={x:m[12],y:m[13],z:m[14]};field.update(dt,eye);lights();
  const px=m[0],py=m[1],pz=m[2],ux=m[4],uy=m[5],uz=m[6],fx=-m[8],fy=-m[9],fz=-m[10];
  const tan=Math.tan(camera.fov*Math.PI/360)/(camera.zoom||1),width=tan*camera.aspect;
  const {position:p,velocity:v,cameraVelocity:cv,size,phase,snow,recycled}=field;visible=opticalCount=0;
  const height=renderer?.sceneRenderHeight??renderer?.domElement.height??720;
  for(let i=0;i<field.count;i++){
   const k=i*3,x=p[k],y=p[k+1],z=p[k+2],dx=x-eye.x,dy=y-eye.y,dz=z-eye.z,depth=dx*fx+dy*fy+dz*fz;
   if(depth<.35||Math.abs(dx*px+dy*py+dz*pz)>depth*width+1.6||Math.abs(dx*ux+dy*uy+dz*uz)>depth*tan+1.6)continue;
   const distance=Math.hypot(dx,dy,dz);
   if(!snow&&track&&groundEnabled&&quality.splashes&&distance<15&&dy<1.5&&!recycled[i]&&v[k+1]<0){
    const ground=track.height(x,z);if(y<=ground&&y-v[k+1]*dt>ground)addSplash(x,ground,z);
    if(y<ground-.06)continue;
   }
   const boundary=Math.min(PRECIP_HALF.x-Math.abs(x-field.center.x),PRECIP_HALF.y-Math.abs(y-field.center.y),PRECIP_HALF.z-Math.abs(z-field.center.z));
   const fade=smooth(.35,1.1,distance)*(1-smooth(27,39,distance))*smooth(0,2.7,boundary);
   if(fade<.012)continue;
   let sx,sy,sz,tx,ty,tz,bx=x,by=y,bz=z,cell=-1,near=0,alpha;
   // Subpixel width is softly compensated to keep distant millimetre-sized
   // particles visible without inflating all drops to centimetre-size quads.
   const pixelRadius=depth*tan/Math.max(1,height);
   if(snow){
    const tumble=phase[i]+field.time*(.45+(i%7)*.19)*(i%2?1:-1),r=Math.max(size[i],pixelRadius*1.15);
    const vx=v[k]-cv.x,vy=v[k+1]-cv.y,vz=v[k+2]-cv.z,screenX=vx*px+vy*py+vz*pz,screenY=vx*ux+vy*uy+vz*uz,speed=Math.hypot(screenX,screenY);
    const motion=smooth(5,16,speed),a=motion>0?Math.atan2(screenY,screenX)+.3*Math.sin(tumble):tumble,c=Math.cos(a),s=Math.sin(a);
    const tilt=.35+.65*Math.abs(Math.cos(phase[i]*1.23+field.time*(.7+(i%5)*.34))),long=r+Math.min(r*2.6,speed*.0028)*motion;
    sx=(px*c+ux*s)*long*tilt;sy=(py*c+uy*s)*long*tilt;sz=(pz*c+uz*s)*long*tilt;
    tx=(ux*c-px*s)*r;ty=(uy*c-py*s)*r;tz=(uz*c-pz*s)*r;
    bx-=tx;by-=ty;bz-=tz;tx*=2;ty*=2;tz*=2;
    cell=PHOTO.flake+(i%5);alpha=fade*.96*Math.max(.35,Math.min(1,size[i]/r));
   }else{
    const vx=v[k]-cv.x,vy=v[k+1]-cv.y,vz=v[k+2]-cv.z,speed=Math.hypot(vx,vy,vz);
    const exposure=Math.min(.010+size[i]*3.6+.006*(.5+.5*Math.sin(phase[i])),.82/Math.max(1,speed));
    tx=vx*exposure;ty=vy*exposure;tz=vz*exposure;
    sx=vy*dz-vz*dy;sy=vz*dx-vx*dz;sz=vx*dy-vy*dx;
    const len=Math.hypot(sx,sy,sz),r=Math.max(size[i]*1.5,pixelRadius*.95);
    if(len<.001){sx=px*r;sy=py*r;sz=pz*r;}else{const a=r/len;sx*=a;sy*=a;sz*=a;}
    if(Math.hypot(tx*px+ty*py+tz*pz,tx*ux+ty*uy+tz*uz)<r*.9){tx+=ux*r*1.8;ty+=uy*r*1.8;tz+=uz*r*1.8;}
    bx-=tx*.5;by-=ty*.5;bz-=tz*.5;near=1-smooth(3,14,distance);
    alpha=fade*(.34+.58*near)*Math.max(.32,Math.min(1,size[i]*1.5/r));if(near>.001)opticalCount++;
   }
   buffer.write(visible++,bx,by,bz,sx,sy,sz,tx,ty,tz,alpha,lighting(x,y,z),near,cell);
  }
  buffer.upload(mesh,visible);
  splashCount=0;
  for(let i=0;i<quality.splashes;i++){
   const p=splashes[i];p.age+=dt;if(p.age>=p.life)continue;
   const t=p.age/p.life,r=p.r*(.75+.45*t),bend=.7+.55*t;
   splashBuffer.write(splashCount++,p.x,p.y,p.z,px*r,py*r,pz*r,0,r*2*bend,0,Math.sin(t*Math.PI)*.8*p.boost,lighting(p.x,p.y,p.z),0,PHOTO.water+Math.min(15,Math.floor(t*16)));
  }
  splashBuffer.upload(splashMesh,splashCount);
 }
 return {set,setQuality,reset,update,field,mesh,get visibleCount(){return visible;},get splashCount(){return splashCount;},get opticsActive(){return optics.active;},dispose(){mesh.removeFromParent();splashMesh.removeFromParent();buffer.dispose();splashBuffer.dispose();for(const m of [mat,splashMaterial]){m.userData.disposePlaceholder();m.dispose();}if(scene.userData.precipitationOptics===optics)delete scene.userData.precipitationOptics;}};
}
