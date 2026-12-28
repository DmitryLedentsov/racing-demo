import {nodeImpalaLamps} from './car-node-materials.js?v=drive2';
import * as T from 'three';
// Only the bundled Civil atlas gets a legible period plate. Work in its
// original UV island so it follows dents, mipmaps and rival instancing.
export function detailCivilAtlas(texture){
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=1024;
 const ctx=canvas.getContext('2d');
 ctx.drawImage(texture.image,0,0);
 // Viewed from -Z, the horizontal texture axis runs right to left.
 ctx.translate(803,169);ctx.scale(-1,1);
 ctx.fillStyle='#ded9be';ctx.fillRect(-31,-14,62,28);
 ctx.strokeStyle='#282f42';ctx.strokeRect(-29.5,-12.5,59,25);
 ctx.fillStyle='#9f3326';ctx.fillRect(-25,-10,50,2);
 ctx.fillStyle='#141e33';ctx.textAlign='center';ctx.font='bold 17px monospace';
 ctx.fillText('NS 079',0,8,53);
 for(const x of [-26,26])ctx.fillRect(x,-11,2,2);
 texture.image=canvas;texture.needsUpdate=true;
}
// Pixel-space UV rectangles measured on Civil.png (1024x1024).
// The headlamp island is also reused at the rear, so local Z gates the masks.
export function impalaLampMaterial(material,levels){
 if(material.isNodeMaterial){nodeImpalaLamps(material,levels);return material;}
 const previous=material.onBeforeCompile,key=material.customProgramCacheKey?.();
 material.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  shader.uniforms.nsLamps=levels.health;shader.uniforms.nsHead=levels.head;shader.uniforms.nsTail=levels.tail;shader.uniforms.nsReverse=levels.reverse;
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 nsLampPos;').replace('#include <begin_vertex>','#include <begin_vertex>\nnsLampPos=position;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
  varying vec3 nsLampPos;
  uniform vec4 nsLamps;
  uniform float nsHead,nsTail,nsReverse;
  float nsRect(vec2 p,vec2 a,vec2 b){vec2 q=step(a,p)*step(p,b);return q.x*q.y;}
  `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
  #ifdef USE_MAP
   vec2 px=vec2(vMapUv.x,1.0-vMapUv.y)*1024.0;
   float lensA=nsRect(px,vec2(730.,5.),vec2(837.,72.));
   float lensB=nsRect(px,vec2(748.,82.),vec2(837.,145.));
   float redA=nsRect(px,vec2(683.,82.),vec2(738.,110.));
   float redB=nsRect(px,vec2(683.,116.),vec2(738.,145.));
   float plate=nsRect(px,vec2(770.,152.),vec2(837.,186.))*step(nsLampPos.z,-1.7);
   totalEmissiveRadiance+=plate*diffuseColor.rgb*vec3(.30,.26,.19)*min(nsHead,1.);
   float headMask=max(lensA,lensB)*step(1.7,nsLampPos.z);
   float tailMask=max(redA,redB)*step(nsLampPos.z,-1.7);
   float reverseMask=lensA*step(nsLampPos.z,-1.7);
   vec2 health=nsLampPos.x<0.?nsLamps.xz:nsLamps.yw;
   float failed=headMask*(1.-health.x)+max(tailMask,reverseMask)*(1.-health.y);
   diffuseColor.rgb*=1.-.88*failed;
   headMask*=health.x;tailMask*=health.y;reverseMask*=health.y;
   float glassDetail=.18+.82*sqrt(clamp(max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b)*2.,0.,1.));
   totalEmissiveRadiance+=glassDetail*(headMask*nsHead*vec3(1.,.79,.49)+tailMask*nsTail*vec3(1.,.025,.008)+reverseMask*nsReverse*vec3(1.,.85,.61));
  #endif
  `);
 };
 material.customProgramCacheKey=()=>String(key)+'|impala-civil-lamps-v2';
 return material;
}
// Find lamp lens geometry directly from the source UVs. Coordinates remain in
// the same chassis-local space as the rendered body, after import calibration.
export function findImpalaLampPositions(body){
 const boxes={head:[new T.Box3(),new T.Box3()],tail:[new T.Box3(),new T.Box3()]};
 const p=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
 const inRect=(x,y,x0,y0,x1,y1)=>x>=x0&&x<=x1&&y>=y0&&y<=y1;
 body.traverse(o=>{if(!o.isMesh||o.name!=='Paint')return;const g=o.geometry,ps=g.attributes.position,uv=g.attributes.uv;if(!uv)return;const ix=g.index,n=ix?ix.count:ps.count;
  for(let i=0;i<n;i+=3){const ia=ix?ix.getX(i):i,ib=ix?ix.getX(i+1):i+1,ic=ix?ix.getX(i+2):i+2;
   const x=(uv.getX(ia)+uv.getX(ib)+uv.getX(ic))*1024/3,y=(1-(uv.getY(ia)+uv.getY(ib)+uv.getY(ic))/3)*1024;
   a.fromBufferAttribute(ps,ia);b.fromBufferAttribute(ps,ib);c.fromBufferAttribute(ps,ic);p.copy(a).add(b).add(c).multiplyScalar(1/3);
   let type=null;if(p.z>1.7&&(inRect(x,y,726,2,840,75)||inRect(x,y,745,79,840,148)))type='head';
   if(p.z< -1.7&&(inRect(x,y,681,80,740,112)||inRect(x,y,681,115,740,146)))type='tail';
   if(type){const box=boxes[type][p.x<0?0:1];box.expandByPoint(a).expandByPoint(b).expandByPoint(c);}
  }
 });
 const result={};for(const type of ['head','tail'])result[type]=boxes[type].map(b=>b.isEmpty()?null:b.getCenter(new T.Vector3()));
 return result;
}
