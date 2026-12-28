import * as T from 'three';
import {bumpMap,materialColor,materialNormal,materialRoughness,materialClearcoat,materialMetalness,normalLocal,positionLocal,reference,texture,vec2,vec3,vec4,mix,smoothstep} from 'three/tsl';
const clamp=T.MathUtils.clamp;
let map;
function weatherMap(){
 if(map)return map;
 // One repeatable linear-data texture: coarse stains, fine splatter and bead height.
 const S=512,data=new Uint8Array(S*S*4);let seed=54591;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const grids=[8,24,80,160].map(n=>({n,a:Float32Array.from({length:n*n},rand)}));
 const noise=({n,a},x,y)=>{
  const u=x*n/S,v=y*n/S,i=Math.floor(u),j=Math.floor(v),f=u-i,g=v-j;
  const t=f*f*(3-2*f),r=g*g*(3-2*g);
  const at=(k,l)=>a[(l%n)*n+k%n];
  return T.MathUtils.lerp(T.MathUtils.lerp(at(i,j),at(i+1,j),t),T.MathUtils.lerp(at(i,j+1),at(i+1,j+1),t),r);
 };
 for(let y=0;y<S;y++)for(let x=0;x<S;x++){
  const k=(y*S+x)*4,a=noise(grids[0],x,y),b=noise(grids[1],x,y),c=noise(grids[2],x,y),d=noise(grids[3],x,y);
  data[k]=Math.round(255*clamp(a*.37+b*.35+c*.2+d*.08,0,1));
  data[k+1]=Math.round(255*clamp(b*.15+c*.45+d*.4,0,1));data[k+3]=255;
 }
 // Dense, irregular mud splats with satellite flecks rather than a uniform tint.
 for(let i=0;i<270;i++){
  const x=Math.floor(rand()*S),y=Math.floor(rand()*S),r=1.5+Math.pow(rand(),3)*27,rx=r*(.55+rand()*.65),ry=r*(.8+rand()*.8),phase=rand()*6.28, strength=.42+rand()*.55;
  for(let dy=-Math.ceil(ry*1.25);dy<=ry*1.25;dy++)for(let dx=-Math.ceil(rx*1.25);dx<=rx*1.25;dx++){
   const u=dx/rx,v=dy/ry,angle=Math.atan2(v,u),edge=1+.17*Math.sin(angle*5+phase)+.08*Math.sin(angle*9-phase);
   const coverage=clamp((edge-Math.hypot(u,v))*r,0,1)*strength;if(coverage<=0)continue;
   const k=(((y+dy+S)%S)*S+(x+dx+S)%S)*4;
   data[k]=Math.max(data[k],Math.round(T.MathUtils.lerp(data[k],255,coverage)));
  }
 }
 for(let i=0;i<120;i++){
  const x=Math.floor(rand()*S),y=Math.floor(rand()*S),r=2+Math.pow(rand(),2)*12,rx=r*(.75+rand()*.45),ry=r*(.8+rand()*.65);
  for(let dy=-Math.ceil(ry);dy<=ry;dy++)for(let dx=-Math.ceil(rx);dx<=rx;dx++){
   const d=(dx/rx)**2+(dy/ry)**2;if(d>=1)continue;
   const k=(((y+dy+S)%S)*S+(x+dx+S)%S)*4+2;
   data[k]=Math.max(data[k],Math.round(Math.sqrt(1-d)*255));
  }
 }
 map=new T.DataTexture(data,S,S,T.RGBAFormat);map.wrapS=map.wrapT=T.RepeatWrapping;
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true;
 return map;
}
const exclude=/interior|cockpit|dashboard|seat|steer|column|pedal|carpet|underside|bottom|undercarriage|suspension|engine|headlight|brakelight|tail.light|numberplate|window|windshield|glass|mirror|badge/i;
export function isExterior(mesh,material){return material.isMeshStandardMaterial&&!material.transparent&&!mesh.userData.generatedGlass&&!exclude.test(mesh.name+' '+material.name);}
export function createBodyWeather(body,width,length){
 const bounds=new T.Box3();
 for(const mesh of body.children)if(mesh.isMesh&&(Array.isArray(mesh.material)?mesh.material:[mesh.material]).some(m=>isExterior(mesh,m))){
  if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
  bounds.union(mesh.geometry.boundingBox);
 }
 if(bounds.isEmpty())bounds.set(new T.Vector3(-width/2,-.4,-length/2),new T.Vector3(width/2,.8,length/2));
 return {amount:new T.Vector4(0,0,0,1),offset:new T.Vector2(),flow:new T.Vector2(),shape:new T.Vector4(bounds.min.y,Math.max(.5,bounds.max.y-bounds.min.y),Math.max(1,length),Math.max(.6,width)),wind:new T.Vector3(),inverse:new T.Quaternion()};
}
export function resetBodyWeather(s){if(s){s.amount.set(0,0,0,s.amount.w);s.offset.set(0,0);s.flow.set(0,0);}}
// Presentation only: a contact-weighted deposition rate, rain rinse and evaporation.
export function stepBodyWeather(s,dt,state,track,rain,enabled=true){
 if(!s)return;
 dt=clamp(dt,0,.2);const a=s.amount;a.w=enabled?1:0;
 const speed=Math.max(0,state.speed||0)/3.6;
 let dust=0,mud=0,water=0;
 for(const w of state.wheels||[]){
  if(!w.contact||w.detached)continue;
  const surface=w.groundSurface??track.surface(w.point.x,w.point.z),slip=Math.min(1,Math.abs(w.slip||0));
  const activity=Math.min(1.7,speed/15)*(1+slip*.6)*.25;
  if(surface?.particle==='mud'){mud+=activity;water+=activity*.7;}
  if(surface?.particle==='dust'){if((track.weather?.wetness||0)>.3)mud+=activity*.65;else dust+=activity;}
  if(surface?.particle==='water')water+=activity;
 }
 const r=clamp(rain,0,1);
 a.x=clamp(a.x+dt*(dust*.075*(1-a.x)-r*.024*a.x-water*.018*a.x),0,1);
 a.y=clamp(a.y+dt*(mud*.15*(1-a.y)-r*.005*a.y-water*.003*a.y),0,1);
 a.z=clamp(a.z+dt*((r*.48+water*.20)*(1-a.z)-(.018+speed*.0018)*(1-r)*a.z),0,1);
 const pos=state.position??state.current?.p??state.body?.translation(),q=state.current?.q??state.body?.rotation(),v=state.velocity??state.body?.linvel();
 if(pos&&q&&v){
  s.wind.set(0,0,0);track.air?.sample(pos.x,pos.y+s.shape.x+s.shape.y,pos.z,s.wind);
  s.wind.x-=v.x;s.wind.y-=v.y;s.wind.z-=v.z;
  s.wind.applyQuaternion(s.inverse.copy(q).invert());
  const gain=(1-Math.exp(-dt*3));
  s.flow.x+=(clamp(s.wind.x*.026,-1.8,1.8)-s.flow.x)*gain;
  s.flow.y+=(clamp(s.wind.z*.026,-1.8,1.8)-s.flow.y)*gain;
  // Droplets slide in the local relative air direction, not screen space.
  if(a.z>.015){s.offset.x=(s.offset.x+s.flow.x*dt+2)%1;s.offset.y=(s.offset.y+s.flow.y*dt+2)%1;}
 }
}
const states=new WeakMap();
function nodeFields(s){
 const a=reference('amount','vec4',s),d=reference('shape','vec4',s),p=positionLocal;
 const h=p.y.sub(d.x).div(d.y).clamp(),rear=smoothstep(.03,.52,p.z.negate().div(d.z));
 const sides=smoothstep(.25,.48,p.x.abs().div(d.w));
 const arches=smoothstep(.08,.22,p.z.abs().div(d.z).sub(.30).abs()).oneMinus().mul(sides).mul(smoothstep(.20,.75,h).oneMinus());
 const low=smoothstep(.17,.72,h).oneMinus().mul(.70).add(rear.mul(.48)).add(arches.mul(.22)).clamp();
 const coords=vec2(p.z.add(p.x.mul(.73)),p.y.add(p.x.mul(.27)));
 const stain=texture(weatherMap(),coords.mul(1.75));
 const fine=texture(weatherMap(),coords.mul(5.2));
 const pattern=stain.r.mul(.78).add(fine.g.mul(.22));
 const grime=smoothstep(floatNode(.70).sub(a.x.mul(.30)).sub(a.y.mul(.34)).min(.679),.68,pattern).mul(low).mul(a.x.max(a.y).sqrt()).mul(a.w);
 const roof=smoothstep(.60,.82,h).mul(smoothstep(.45,.85,normalLocal.normalize().y));
 const wet=roof.mul(a.z).mul(a.w);
 const bead=texture(weatherMap(),p.xz.mul(1.25).sub(reference('offset','vec2',s)));
 const tiny=texture(weatherMap(),p.xz.mul(2.65).sub(reference('offset','vec2',s).mul(.22)));
 const height=bead.b.add(tiny.b.mul(.5)).min(1);
 const drop=smoothstep(.08,.38,height).mul(wet);
 return {a,grime,wet,height,drop};
}
import {float as floatNode} from 'three/tsl';
function nodeEffects(m,s,full=true){
 const {a,grime,wet,height,drop}=nodeFields(s);
 if(full){
  const c=m.colorNode??materialColor;
  const dirtColor=mix(vec3(.24,.17,.10),vec3(.066,.034,.014),a.y);
  m.colorNode=vec4(mix(c.rgb,dirtColor,grime).mul(drop.mul(.15).oneMinus()),c.a);
  m.normalNode=bumpMap(height,wet.mul(.62),m.normalNode??materialNormal);
 }
 m.roughnessNode=mix(mix(m.roughnessNode??materialRoughness,.91,grime),.075,drop);
 m.metalnessNode=mix(m.metalnessNode??materialMetalness,0,grime);
 if((m.isMeshPhysicalMaterial||m.isMeshPhysicalNodeMaterial)){
  m.clearcoatNode=(m.clearcoatNode??materialClearcoat).mul(grime.mul(.94).oneMinus());
  // Apply droplet relief to both the paint and clearcoat lobes.
  if(full||!m.clearcoatNormalNode)m.clearcoatNormalNode=m.normalNode;
 }
}
export function restoreBodyWeatherNodeFinish(base,enhanced){
 const state=states.get(base);
 // nodeFinish replaces the atlas roughness/clearcoat nodes; keep the weather layer above them.
 if(state&&enhanced.isNodeMaterial){
  if(base.name.startsWith('Impala Civil /')&&base.map)nodeEffects(enhanced,state,false);
  else if((enhanced.isMeshPhysicalMaterial||enhanced.isMeshPhysicalNodeMaterial))enhanced.clearcoatNode=materialClearcoat.mul(nodeFields(state).grime.mul(.94).oneMinus());
 }
}
export function attachBodyWeather(mesh,m,s){
 if(!isExterior(mesh,m)||states.has(m))return;
 states.set(m,s);
 if(m.isNodeMaterial){nodeEffects(m,s);return;}
 const prior=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.customProgramCacheKey=()=>key+'|body-weather-v1';
 m.onBeforeCompile=function(sh,renderer){
  prior.call(this,sh,renderer);
  sh.uniforms.bodyWeatherMap={value:weatherMap()};sh.uniforms.bodyWeatherAmount={value:s.amount};sh.uniforms.bodyWeatherShape={value:s.shape};sh.uniforms.bodyWeatherOffset={value:s.offset};
  sh.vertexShader='varying vec3 bwPosition,bwNormal;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbwPosition=position;bwNormal=normal;');
  sh.fragmentShader=sh.fragmentShader.replace("varying vec3 vViewPosition;",`varying vec3 vViewPosition;
varying vec3 bwPosition,bwNormal;
  uniform sampler2D bodyWeatherMap;uniform vec4 bodyWeatherAmount,bodyWeatherShape;uniform vec2 bodyWeatherOffset;
  vec3 bwPerturb(vec3 n,float h){
   vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
   vec3 r1=cross(dy,n),r2=cross(n,dx);
   float det=dot(dx,r1);
   return normalize(max(abs(det),1e-8)*n-sign(det)*(dFdx(h)*r1+dFdy(h)*r2));
  }
  `).replace('#include <normal_fragment_begin>',`
   float bwGrime=0.,bwDrop=0.,bwHeight=0.;
   if(bodyWeatherAmount.w>.5&&max(max(bodyWeatherAmount.x,bodyWeatherAmount.y),bodyWeatherAmount.z)>.002){
    float h=clamp((bwPosition.y-bodyWeatherShape.x)/bodyWeatherShape.y,0.,1.);
    float rear=smoothstep(.03,.52,-bwPosition.z/bodyWeatherShape.z);
    float sides=smoothstep(.25,.48,abs(bwPosition.x)/bodyWeatherShape.w);
    float arches=(1.-smoothstep(.08,.22,abs(abs(bwPosition.z)/bodyWeatherShape.z-.30)))*sides*(1.-smoothstep(.20,.75,h));
    float low=clamp((1.-smoothstep(.17,.72,h))*.70+rear*.48+arches*.22,0.,1.);
    vec2 uv=vec2(bwPosition.z+bwPosition.x*.73,bwPosition.y+bwPosition.x*.27);
    float pat=texture2D(bodyWeatherMap,uv*1.75).r*.78+texture2D(bodyWeatherMap,uv*5.2).g*.22;
    float dust=bodyWeatherAmount.x,mud=bodyWeatherAmount.y;
    bwGrime=smoothstep(min(.679,.70-dust*.30-mud*.34),.68,pat)*low*sqrt(max(dust,mud));
    vec3 dirt=mix(vec3(.24,.17,.10),vec3(.066,.034,.014),mud);
    diffuseColor.rgb=mix(diffuseColor.rgb,dirt,bwGrime);
    roughnessFactor=mix(roughnessFactor,.91,bwGrime);metalnessFactor=mix(metalnessFactor,0.,bwGrime);
    float roof=smoothstep(.60,.82,h)*smoothstep(.45,.85,normalize(bwNormal).y);
    float wet=roof*bodyWeatherAmount.z;
    float bead=min(1.,texture2D(bodyWeatherMap,bwPosition.xz*1.25-bodyWeatherOffset).b+texture2D(bodyWeatherMap,bwPosition.xz*2.65-bodyWeatherOffset*.22).b*.5);
    bwDrop=smoothstep(.08,.38,bead)*wet;bwHeight=bead*wet*.006;
    roughnessFactor=mix(roughnessFactor,.075,bwDrop);
    diffuseColor.rgb*=1.-bwDrop*.15;
   }
   #include <normal_fragment_begin>`).replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nnormal=bwPerturb(normal,bwHeight);').replace('#include <clearcoat_normal_fragment_maps>','#include <clearcoat_normal_fragment_maps>\n#ifdef USE_CLEARCOAT\nclearcoatNormal=bwPerturb(clearcoatNormal,bwHeight);\n#endif').replace('#include <lights_physical_fragment>','#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=1.-bwGrime*.94;\n#endif');
 };
}
