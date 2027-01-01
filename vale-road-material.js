import * as T from 'three';
import {Fn,If,texture,vec2,vec3,vec4,mat3,float,int,positionWorld,cameraPosition,mix,smoothstep} from 'three/tsl';
import {prepareValeAsset} from './vale-assets.js';
import {groundLayerTexture} from './forest-ground-layers.js';
import {ROAD_MASK,VALE_SURFACES,SURFACE_TRANSITION} from './vale-surface-layout.js';

// The layer order exactly matches tools/bake-vale-road.py.
const names=['Gravel stones','Compacted gravel','Dirt','Mud','Cracked asphalt','Repaired asphalt','Stone and leaf shoulder','Dry verge','Loose snow','Packed snow','Snow tire texture','Photographic mud tire track','Photographic puddle normal and roughness'];
const weights={gravel:[1,0,0,0],dirt:[0,1,0,0],asphalt:[0,0,1,0],mud:[0,0,0,1]};
const vector=type=>`vec4(${weights[type].map(v=>v+'.').join(',')})`;
export async function loadValeRoadLayers(small){
 const size=small?512:1024,depth=names.length,{color,data}=await prepareValeAsset({kind:'road',small});
 const c=groundLayerTexture(new Uint8Array(color),size,depth,true),d=groundLayerTexture(new Uint8Array(data),size/2,depth);
 if(c.image.data.length!==size*size*4*depth||d.image.data.length!==(size/2)**2*4*depth)throw Error('Incorrect Pinevale road texture archive');
 c.name='forest/road-photo-color';d.name='forest/road-photo-data';return {valeRoadColor:c,valeRoadData:d};
}
export function valeRoadMaskTexture(bytes){
 const {width,rows,pages}=ROAD_MASK,t=new T.DataArrayTexture(bytes,width,rows+2,pages);
 t.name='forest/road-traffic-weather-decals';t.colorSpace=T.NoColorSpace;t.minFilter=t.magFilter=T.LinearFilter;t.generateMipmaps=false;t.needsUpdate=true;return t;
}
export function dummyValeRoadLayers(){
 const c=new Uint8Array(names.length*4),d=new Uint8Array(c.length);
 for(let i=0;i<names.length;i++){c.set(i>=8&&i<=10?[215,220,224,255]:i===4||i===5?[75,78,78,255]:[125,105,82,255],i*4);d.set([128,128,220,128],i*4);}
 const mask=new T.DataArrayTexture(new Uint8Array(ROAD_MASK.pages*4),1,1,ROAD_MASK.pages);mask.needsUpdate=true;
 return {valeRoadColor:groundLayerTexture(c,1,names.length,true),valeRoadData:groundLayerTexture(d,1,names.length),valeRoadMasks:mask};
}
const {width,rows,pages,xMin,xSpan,zMin,step}=ROAD_MASK;
const transitions=VALE_SURFACES.slice(1).map((s,i)=>{
 const lo=s.start-SURFACE_TRANSITION,hi=s.start+SURFACE_TRANSITION,prev=vector(VALE_SURFACES[i].type),next=vector(s.type);
 return `if(s<${lo}.)return ${prev};if(s<${hi}.)return mix(${prev},${next},smoothstep(${lo}.,${hi}.,s));`;
}).join('\n');
export const valeRoadGLSL=`
 uniform highp sampler2DArray valeRoadColor,valeRoadData,valeRoadMasks;
 struct VRMaterial{vec3 color;vec4 data;};
 VRMaterial vrMix(VRMaterial a,VRMaterial b,float w){return VRMaterial(mix(a.color,b.color,w),mix(a.data,b.data,w));}
 VRMaterial vrLayer(int layer,float period,vec2 p,vec2 dx,vec2 dy,vec2 view,float relief){
  vec2 q=p/period,a=dx/period,b=dy/period;
  vec4 data=textureGrad(valeRoadData,vec3(q,float(layer)),a,b);
  if(relief>.005){q+=clamp(view*(data.a-.5)*.022*relief/period,vec2(-.04),vec2(.04));data=textureGrad(valeRoadData,vec3(q,float(layer)),a,b);}
  return VRMaterial(textureGrad(valeRoadColor,vec3(q,float(layer)),a,b).rgb,data);
 }
 vec4 vrSurface(float z,float offset){float s=z+2.5*sin(offset*.65+z*.02)+1.2*sin(offset*1.7+z*.007);
  ${transitions}
  return ${vector(VALE_SURFACES.at(-1).type)};
 }
 vec4 vrMask(float offset,float z){
  float station=(z-(${zMin}.))/${step},page=floor(station/${rows}.);
  if(page<0.||page>=${pages}.||abs(offset)>${xSpan/2}.)return vec4(0.);
  return textureLod(valeRoadMasks,vec3((offset-(${xMin}.))/${xSpan}.,(station-page*${rows}.+1.)/${rows+2}.,page),0.);
 }
 float vrPool(float mask,float wet){return smoothstep(.18,.72,mask-(1.-wet)*.65)*smoothstep(.05,.45,wet);}
 float vrSnow(float cover,float wear){float s=clamp(-cover,0.,1.);return sqrt(s)*(1.-wear*(.52-.26*s));}
 float vrPacked(float wear,float asphalt){return max(smoothstep(.12,.70,wear),asphalt*.72);}
 VRMaterial vrRoad(vec4 types,vec4 marks,float wet,vec2 p,vec2 dx,vec2 dy,vec2 track,vec2 tdx,vec2 tdy,vec2 view,float relief,float close){
  VRMaterial r=VRMaterial(vec3(0.),vec4(0.));
  if(types.x>.001){
   VRMaterial a=vrLayer(0,2.4,p,dx,dy,view,relief),b=vrLayer(1,3.8,p,dx,dy,view,relief);
   a=vrMix(a,b,.30+.58*marks.r);r.color+=a.color*types.x;r.data+=a.data*types.x;
  }
  if(types.y>.001){
   VRMaterial a=vrLayer(2,4.4,p,dx,dy,view,relief),b=vrLayer(3,2.7,p,dx,dy,view,relief);
   a=vrMix(a,b,clamp(.18+.40*wet+.28*marks.r,0.,.95));r.color+=a.color*types.y;r.data+=a.data*types.y;
  }
  if(types.z>.001){
   VRMaterial a=vrLayer(4,4.0,p,dx,dy,view,relief*.28),b=vrLayer(5,6.6,p,dx,dy,view,relief*.28);
   a=vrMix(a,b,marks.a*.86+(1.-marks.r)*.11);r.color+=a.color*types.z;r.data+=a.data*types.z;
  }
  if(types.w>.001){VRMaterial a=vrLayer(3,2.7,p,dx,dy,view,relief);a.color*=.76;r.color+=a.color*types.w;r.data+=a.data*types.w;}
  float visible=marks.g*close;
  if(visible>.001){
   // A photograph of the muddy tread supplies actual directional detail only
   // inside the fresh, overlapping wheel paths. Asphalt receives rubber tint.
   VRMaterial tread=vrLayer(11,.78,track*vec2(2.4,.48),tdx*vec2(2.4,.48),tdy*vec2(2.4,.48),vec2(0.),0.);
   float tone=dot(tread.color,vec3(.2126,.7152,.0722));
   r.color=mix(r.color,r.color*(.46+.75*tone),visible*(.85+.15*types.z));
   r.data.rg=mix(r.data.rg,tread.data.rg,visible*.65*(1.-types.z));
   r.data.b=mix(r.data.b,tread.data.b,visible*.36*(1.-types.z));
  }
  return r;
 }
 VRMaterial vrShoulder(vec2 p,vec2 dx,vec2 dy,vec2 view,float relief,float bank){
  return vrMix(vrLayer(6,2.6,p,dx,dy,view,relief),vrLayer(7,1.8,p,dx,dy,view,relief),bank*.75);
 }
 VRMaterial vrSnowMaterial(vec2 p,vec2 dx,vec2 dy,vec2 track,vec2 tdx,vec2 tdy,vec2 view,float relief,float compactSnow,float trackAmount){
  VRMaterial a=vrLayer(8,3.5,p,dx,dy,view,relief),b=vrLayer(9,2.8,p,dx,dy,view,relief*.4);
  a=vrMix(a,b,compactSnow);
  if(trackAmount>.001)a=vrMix(a,vrLayer(10,2.2,track,tdx,tdy,vec2(0.),0.),trackAmount*.85);
  return a;
 }
`;

// The TSL graph uses the identical masks, sector boundaries and height data.
export const valeSurfaceNode=Fn(([z,offset])=>{
 const s=z.add(offset.mul(.65).add(z.mul(.02)).sin().mul(2.5)).add(offset.mul(1.7).add(z.mul(.007)).sin().mul(1.2));
 let result=vec4(...weights[VALE_SURFACES[0].type]);
 for(const boundary of VALE_SURFACES.slice(1))result=mix(result,vec4(...weights[boundary.type]),smoothstep(boundary.start-SURFACE_TRANSITION,boundary.start+SURFACE_TRANSITION,s));
 return result;
});
export function valeMaskNode(tex,z,offset){return Fn(()=>{
 const global=z.sub(zMin).div(step),page=global.div(rows).floor(),out=vec4(0).toVar();
 If(page.greaterThanEqual(0).and(page.lessThan(pages)).and(offset.abs().lessThan(xSpan/2)),()=>{
  out.assign(texture(tex.valeRoadMasks,vec2(offset.sub(xMin).div(xSpan),global.sub(page.mul(rows)).add(1).div(rows+2))).depth(int(page)).level(0));
 });return out;
 })();}
export const valePoolNode=(mask,wet)=>smoothstep(.18,.72,mask.sub(wet.oneMinus().mul(.65))).mul(smoothstep(.05,.45,wet));
export const valeSnowNode=(cover,wear)=>{const s=cover.negate().clamp();return s.sqrt().mul(wear.mul(s.mul(-.26).add(.52)).oneMinus());};
export const valePackedNode=(wear,asphalt)=>smoothstep(.12,.70,wear).max(asphalt.mul(.72));
export function valeRoadNodes(tex,types,marks,wet,offset,relief,close,roadWeight){
 const p=positionWorld.xz,track=vec2(offset,positionWorld.z),dx=p.dFdx().toVar(),dy=p.dFdy().toVar(),tdx=track.dFdx().toVar(),tdy=track.dFdy().toVar();
 const view=cameraPosition.sub(positionWorld).normalize(),shift=view.xz.div(view.y.abs().max(.33)).clamp(-2,2);
 const colorSize=tex.valeRoadColor.image.width,dataSize=tex.valeRoadData.image.width;
 function layer(i,period,uv=p,du=dx,dv=dy,amp=relief){
  const q=uv.div(period).toVar(),foot=du.length().max(dv.length()).div(period),mip=foot.mul(dataSize).max(1).log2().clamp(0,10),
   d=texture(tex.valeRoadData,q).depth(int(i)).level(mip).toVar();
  q.addAssign(shift.mul(d.a.sub(.5)).mul(amp).mul(.022/period).clamp(-.04,.04));
  const color=texture(tex.valeRoadColor,q).depth(int(i)).level(mip.add(Math.log2(colorSize/dataSize))).rgb;
  return {color,data:texture(tex.valeRoadData,q).depth(int(i)).level(mip)};
 }
 // Keep color and packed normal/roughness together, evaluated exactly once.
 const roadBoth=Fn(()=>{
  const color=vec3(0).toVar(),data=vec4(0).toVar();
  function pair(weight,a,b,w){If(weight.mul(roadWeight).greaterThan(.001),()=>{const x=a(),y=b();color.addAssign(mix(x.color,y.color,w).mul(weight));data.addAssign(mix(x.data,y.data,w).mul(weight));});}
  pair(types.x,()=>layer(0,2.4),()=>layer(1,3.8),marks.r.mul(.58).add(.30));
  pair(types.y,()=>layer(2,4.4),()=>layer(3,2.7),wet.mul(.40).add(marks.r.mul(.28)).add(.18).clamp(0,.95));
  pair(types.z,()=>layer(4,4,p,dx,dy,relief.mul(.28)),()=>layer(5,6.6,p,dx,dy,relief.mul(.28)),marks.a.mul(.86).add(marks.r.oneMinus().mul(.11)));
  If(types.w.mul(roadWeight).greaterThan(.001),()=>{const a=layer(3,2.7);color.addAssign(a.color.mul(.76).mul(types.w));data.addAssign(a.data.mul(types.w));});
  const visible=marks.g.mul(close).mul(roadWeight);
  If(visible.greaterThan(.001),()=>{
   const tread=layer(11,.78,track.mul(vec2(2.4,.48)),tdx.mul(vec2(2.4,.48)),tdy.mul(vec2(2.4,.48)),float(0));
   const tone=tread.color.dot(vec3(.2126,.7152,.0722));color.assign(mix(color,color.mul(tone.mul(.75).add(.46)),visible.mul(types.z.mul(.15).add(.85))));
   data.rg.assign(mix(data.rg,tread.data.rg,visible.mul(.65).mul(types.z.oneMinus())));data.b.assign(mix(data.b,tread.data.b,visible.mul(.36).mul(types.z.oneMinus())));
  });return mat3(color,data.rgb,vec3(data.a,0,0));
 });
 return {layer,road:roadBoth,track,tdx,tdy,p,dx,dy};
}
