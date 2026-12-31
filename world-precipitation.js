import * as T from 'three';
import {createPrecipitationField,MAX_PRECIPITATION,PRECIP_HALF} from './precipitation-field.js';

// One tiny, original, reusable RGBA atlas: soft rain streak and irregular
// snowflake. These quads live in 3D, have real perspective and depth testing.
function makeAtlas(){
 const n=64,w=n*2,data=new Uint8Array(w*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<w;x++){
  const u=((x%n+.5)/n)*2-1,v=((y+.5)/n)*2-1;
  let a;
  if(x<n)a=Math.exp(-u*u*5)*Math.max(0,1-Math.abs(v))**.45;
  else{
   const r=Math.hypot(u,v),angle=Math.atan2(v,u);
   const edge=.77+.09*Math.sin(angle*5+.6)+.06*Math.cos(angle*3);
   a=Math.max(0,Math.min(1,(edge-r)*5))*(.48+.52*Math.exp(-r*r*5));
  }
  const i=(y*w+x)*4;data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round(a*255);
 }
 const map=new T.DataTexture(data,w,n);
 map.colorSpace=T.NoColorSpace;map.minFilter=map.magFilter=T.LinearFilter;
 map.generateMipmaps=false;map.needsUpdate=true;return map;
}
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export function createWorldPrecipitation(scene,air,{random=Math.random,capacity=MAX_PRECIPITATION,nodeMaterials=false}={}){
 const field=createPrecipitationField(air,{random,capacity});
 const colorSize=nodeMaterials?4:1,colorAttribute=nodeMaterials?'color':'precipitationAlpha';
 const position=new Float32Array(capacity*12),color=new Float32Array(capacity*4*colorSize),uv=new Float32Array(capacity*8),tint=new T.Vector3();
 const index=new Uint16Array(capacity*6);
 for(let i=0;i<capacity;i++){
  const k=i*4;index.set([k,k+1,k+2,k,k+2,k+3],i*6);
 }
 const ia=new T.BufferAttribute(index,1),ua=new T.BufferAttribute(uv,2);
 // The complete visible prefix is rewritten every frame. Three separate
 // WebGL buffers let the driver consume older frames while we refill another.
 // All slots read the same CPU arrays; the indices and sprite UVs are shared.
 // WebGL retains its usual implicit synchronization if the GPU falls behind.
 const geometries=Array.from({length:nodeMaterials?1:3},()=>{
  const g=new T.BufferGeometry(),usage=nodeMaterials?T.StaticDrawUsage:T.StreamDrawUsage;
  g.setIndex(ia);g.setAttribute('uv',ua);
  g.setAttribute('position',new T.BufferAttribute(position,3).setUsage(usage));
  g.setAttribute(colorAttribute,new T.BufferAttribute(color,colorSize).setUsage(usage));
  g.setDrawRange(0,0);return g;
 });
 let slot=0;
 const map=makeAtlas(),mat=new T.MeshBasicMaterial({map,vertexColors:nodeMaterials,transparent:true,opacity:1,depthTest:true,depthWrite:false,alphaTest:.008,side:T.DoubleSide});
 if(!nodeMaterials){
  // Every drop has the same RGB for its weather mode. Keep the original
  // varying and fragment path, but supply RGB once and stream only alpha.
  mat.defines={USE_COLOR_ALPHA:1};
  mat.onBeforeCompile=shader=>{
   shader.uniforms.precipitationRGB={value:tint};
   shader.vertexShader=shader.vertexShader.replace('#include <color_pars_vertex>','#include <color_pars_vertex>\nattribute float precipitationAlpha;uniform vec3 precipitationRGB;')
    .replace('#include <color_vertex>','vColor=vec4(precipitationRGB,precipitationAlpha);');
  };
 }
 const mesh=new T.Mesh(geometries[slot],mat);mesh.name='World precipitation';mesh.frustumCulled=false;mesh.visible=false;
 mesh.layers.set(2);scene.add(mesh);
 let lastSnow=null,visible=0;
 function set(mode,amount,density,enabled){
  field.set(mode,amount,density,enabled);
  if(lastSnow!==field.snow){
   // Half-texel inset prevents interpolation into the neighbouring sprite.
   const u0=field.snow?65/128:1/128,u1=field.snow?127/128:63/128;
   const r=field.snow?.80:.55,gr=field.snow?.87:.65,b=field.snow?.98:.78;
   tint.set(r,gr,b);
   for(let i=0;i<capacity;i++){
    uv.set([u0,0,u1,0,u1,1,u0,1],i*8);
    if(nodeMaterials)for(let j=0;j<4;j++){const c=i*16+j*4;color[c]=r;color[c+1]=gr;color[c+2]=b;}
   }
   ua.needsUpdate=true;lastSnow=field.snow;
  }
  if(!field.wanted){mesh.visible=false;visible=0;mesh.geometry.setDrawRange(0,0);}
 }
 function reset(){field.reset();mesh.visible=false;visible=0;mesh.geometry.setDrawRange(0,0);}
 function update(dt,camera){
  if(!field.wanted){mesh.visible=false;return;}
  camera.updateMatrixWorld();const m=camera.matrixWorld.elements,eye={x:m[12],y:m[13],z:m[14]};
  field.update(dt,eye);
  const px=m[0],py=m[1],pz=m[2],ux=m[4],uy=m[5],uz=m[6],fx=-m[8],fy=-m[9],fz=-m[10];
  const tan=Math.tan(camera.fov*Math.PI/360)/(camera.zoom||1),width=tan*camera.aspect;
  const {position:p,velocity:v,cameraVelocity:cv,size,phase,snow}=field;visible=0;
  for(let i=0;i<field.count;i++){
   const k=i*3,x=p[k],y=p[k+1],z=p[k+2],dx=x-eye.x,dy=y-eye.y,dz=z-eye.z;
   const depth=dx*fx+dy*fy+dz*fz;
   // Cull by actual perspective, with a streak margin (not screen wrapping).
   if(depth<.42||Math.abs(dx*px+dy*py+dz*pz)>depth*width+1.6||Math.abs(dx*ux+dy*uy+dz*uz)>depth*tan+1.6)continue;
   const distance=Math.hypot(dx,dy,dz);
   const boundary=Math.min(PRECIP_HALF.x-Math.abs(x-field.center.x),PRECIP_HALF.y-Math.abs(y-field.center.y),PRECIP_HALF.z-Math.abs(z-field.center.z));
   const fade=smooth(.45,1.35,distance)*(1-smooth(24,36,distance))*smooth(0,2,boundary);
   if(fade<.012)continue;
   let sx,sy,sz,tx,ty,tz,bx=x,by=y,bz=z;
   if(snow){
    // Flakes are physical billboards, rotated in their own plane.
    const a=phase[i]+field.time*.7*(i%2?1:-1),c=Math.cos(a),s=Math.sin(a),r=size[i];
    sx=(px*c+ux*s)*r;sy=(py*c+uy*s)*r;sz=(pz*c+uz*s)*r;
    tx=(ux*c-px*s)*r;ty=(uy*c-py*s)*r;tz=(uz*c-pz*s)*r;
    bx-=tx;by-=ty;bz-=tz;tx*=2;ty*=2;tz*=2;
   }else{
    // Camera-relative shutter displacement: the droplet itself is advected
    // in world space above, but its apparent streak also includes observer
    // motion. A forward-moving observer naturally sees streaks approaching.
    const vx=v[k]-cv.x,vy=v[k+1]-cv.y,vz=v[k+2]-cv.z;
    const speed=Math.hypot(vx,vy,vz),exposure=Math.min(.028,1.35/Math.max(1,speed));
    tx=vx*exposure;ty=vy*exposure;tz=vz*exposure;
    // Keep a narrow, camera-facing ribbon even at grazing viewing angles.
    sx=vy*dz-vz*dy;sy=vz*dx-vx*dz;sz=vx*dy-vy*dx;
    const len=Math.hypot(sx,sy,sz),r=size[i];
    if(len<.001){sx=px*r;sy=py*r;sz=pz*r;}
    else{const a=r/len;sx*=a;sy*=a;sz*=a;}
    // A streak directly along the view ray would have zero projected area.
    // Retain a tiny drop footprint instead of exploding into a long quad.
    const projected=Math.hypot(tx*px+ty*py+tz*pz,tx*ux+ty*uy+tz*uz);
    if(projected<r*.8){tx+=ux*r*1.6;ty+=uy*r*1.6;tz+=uz*r*1.6;}
    bx-=tx;by-=ty;bz-=tz;
   }
   const o=visible*12;
   position[o]=bx-sx;position[o+1]=by-sy;position[o+2]=bz-sz;
   position[o+3]=bx+sx;position[o+4]=by+sy;position[o+5]=bz+sz;
   position[o+6]=bx+tx+sx;position[o+7]=by+ty+sy;position[o+8]=bz+tz+sz;
   position[o+9]=bx+tx-sx;position[o+10]=by+ty-sy;position[o+11]=bz+tz-sz;
   const alpha=fade*(snow?.78:.51);
   if(nodeMaterials)for(let j=0;j<4;j++)color[visible*16+j*4+3]=alpha;
   else color.fill(alpha,visible*4,visible*4+4);
   visible++;
  }
  if(visible){
   slot=(slot+1)%geometries.length;
   const next=geometries[slot];
   // Preserve the original mesh's transparent sort position across slots.
   next.boundingSphere=mesh.geometry.boundingSphere;
   mesh.geometry=next;
   const pa=next.attributes.position,ca=next.attributes[colorAttribute];
   pa.clearUpdateRanges();ca.clearUpdateRanges();pa.addUpdateRange(0,visible*12);ca.addUpdateRange(0,visible*4*colorSize);pa.needsUpdate=ca.needsUpdate=true;
  }
  mesh.geometry.setDrawRange(0,visible*6);mesh.visible=visible>0;
 }
 return {set,reset,update,field,mesh,get visibleCount(){return visible;},dispose(){mesh.removeFromParent();mesh.dispatchEvent({type:'dispose'});for(const g of geometries)g.dispose();mat.dispose();map.dispose();}};
}
