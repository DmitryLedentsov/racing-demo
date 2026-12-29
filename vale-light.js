import * as T from 'three';
import {readVale} from './vale-stage.js';
import {captureSceneHDR} from './scene-hdr.js';

const layers=82;
// One bit per 4.6875 cm visibility sample on disk. Resolve the clear sky
// coverage once. The lower tier integrates every 2x2 group before filtering.
export function resolveLight(bits,indirect,high){
 const scale=high?1:2,w=1024/scale,h=w*2,N=w*h*layers;
 if(bits.length!==1024*2048*layers/8||indirect.length!==128*256*layers*2)throw Error('Incorrect Vale light archive');
 const sun=new Uint8Array(N),ao=new Uint8Array(N/32);
 if(high){
  for(let i=0,k=0;i<bits.length;i++){
   const v=bits[i];for(let b=0;b<8;b++)sun[k++]=((v>>b)&1)*255;
  }
  ao.set(indirect);
 }else{
  const sum=[0,1,1,2];
  for(let j=0,k=0;j<h*layers;j++)for(let i=0;i<128;i++){
   const a=j*256+i;
   for(let b=0;b<8;b+=2)sun[k++]=Math.round(63.75*(sum[(bits[a]>>b)&3]+sum[(bits[a+128]>>b)&3]));
  }
  for(let j=0,k=0;j<layers*128;j++)for(let i=0;i<64;i++)for(let c=0;c<2;c++){
   const a=j*512+4*i+c;
   ao[k++]=(indirect[a]+indirect[a+2]+indirect[a+256]+indirect[a+258]+2)>>2;
  }
 }
 // Fixed world-space tent kernel. Adjacent rows include the next sector.
 const row=new Uint8Array(w);
 for(let y=0;y<N;y+=w){
  for(let x=1;x<w-1;x++){const i=y+x;row[x]=(sun[i-1]+sun[i]*2+sun[i+1]+2)>>2;}
  sun.set(row,y);
 }
 const prev=sun.slice(0,w);
 for(let y=0;y<N-w;y+=w)for(let x=0;x<w;x++){
  const i=y+x,v=sun[i];sun[i]=(prev[x]+v*2+sun[i+w]+2)>>2;prev[x]=v;
 }
 return {sun,ao,w,h};
}
function atlas(bytes,w,h,format){
 const t=new T.DataArrayTexture(bytes,w,h,layers);
 t.format=format;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
 t.generateMipmaps=true;t.needsUpdate=true;
 return t;
}
export async function loadValeLight(track,mode){
 const high=mode==='high',ultra=mode==='ultra';
 const prefix=ultra?'ultra-':'';
 const [bits,indirect]=await Promise.all(['sun.bin','ambient.bin'].map(name=>readVale(prefix+name)));
 // Ultra stores fractional visibility directly. A second tent filter
 // would soften the baked contact edges and erase fine branch detail.
 const {sun,ao,w,h}=ultra?{sun:new Uint8Array(bits),ao:new Uint8Array(indirect),w:1024,h:2048}:
  resolveLight(new Uint8Array(bits),new Uint8Array(indirect),high);
 const aw=w/(ultra?4:8),ah=aw*2;
 if(sun.length!==w*h*layers||ao.length!==aw*ah*2*layers)throw Error('Incorrect Vale lightmap dimensions');
 // One RGBA fetch supplies both endpoints of a survey interval. The
 // second fetch is only needed if sun parallax crosses an interval.
 const profile=new Float32Array(4096*4);
 for(let i=0;i<4096;i++){
  const z=i*2-96,j=i*4;
  profile[j]=track.center(z);profile[j+1]=track.profile(z).elev;
  if(i){profile[j-2]=profile[j];profile[j-1]=profile[j+1];}
 }
 const survey=new T.DataTexture(profile,4096,1,T.RGBAFormat,T.FloatType);
 survey.needsUpdate=true;
 const uniforms={pvSun:{value:atlas(sun,w,h,T.RedFormat)},pvAmbient:{value:atlas(ao,aw,ah,T.RGFormat)},pvRoute:{value:survey},pvDebug:{value:0}};
 const touched=new WeakSet();
 function bind(m,kind){
  if(!m||touched.has(m)||!(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial))return;
  touched.add(m);
  const old=m.onBeforeCompile,key=m.customProgramCacheKey.bind(m),ground=kind==='ground';
  m.customProgramCacheKey=()=>key()+'|pinevale-5-'+mode+'-'+kind;
  m.onBeforeCompile=function(s,r){
   old.call(this,s,r);Object.assign(s.uniforms,uniforms);
   // Reuse vegetation's post-wind position and terrain's world Z.
   const vegetation=kind==='prop'&&s.vertexShader.includes('varying vec3 nwPosition;');
   if(ground)s.vertexShader='attribute float valeCross; varying float pvCross;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n pvCross=valeCross;');
   else if(!vegetation)s.vertexShader='varying vec3 pvWorld;\n'+s.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
    vec4 pvV=vec4(transformed,1.);
    #ifdef USE_INSTANCING
     pvV=instanceMatrix*pvV;
    #endif
    pvWorld=(modelMatrix*pvV).xyz;`);
   const direct='getDirectionalLightInfo( directionalLight, directLight );';
   let lights=T.ShaderChunk.lights_fragment_begin.replace(direct,direct+'\n if(UNROLLED_LOOP_INDEX==0) directLight.color*=pvLight.x;');
   // The stock physical shader runs the entire BRDF even for zero
   // radiance. Only skip lights with exactly zero contribution. Keep
   // all spot map derivatives uniform for projected textures.
   for(const name of ['pointLight','spotLight']){
    const start=lights.indexOf(name+' = '+name+'s[ i ];');
    const end=lights.indexOf('\n',lights.indexOf('RE_Direct(',start));
    if(start<0||end<=start)throw Error('Unsupported Three light chunk');
    const open=lights.indexOf('\n',start);
    const guard=name==='spotLight'?'NUM_SPOT_LIGHT_MAPS == 0':'1';
    lights=lights.slice(0,open)+`
    #if ${guard}
     if(pvContributes(${name}.color,${name}.position-geometryPosition,${name}.distance)){
    #endif`+lights.slice(open,end)+`
    #if ${guard}
     }
    #endif`+lights.slice(end);
   }
   // Static props never receive the moving car shadow map. Omit the
   // directional projection and PCF path on those instances altogether.
   if(kind==='prop')lights=lights.replace(/directLight\.color \*= [^\n]*getShadow\( directionalShadowMap[^\n]*;/g,'');
   const declarations=ground?'varying float pvCross;':vegetation?'':'varying vec3 pvWorld;';
   const projection=ground?'vec2 uv=vec2(pvCross/48.+.5,(fWorld.z+96.)/96.);':`
     vec3 pos=${vegetation?'nwPosition':'pvWorld'};
     float f=clamp((pos.z+96.)*.5,0.,4094.);
     vec4 seg=texelFetch(pvRoute,ivec2(int(f),0),0);
     above=max(0.,pos.y-mix(seg.y,seg.w,fract(f)));
     vec2 q=pos.xz-vec2(67.,-34.)/66.*min(above,3.);
     float g=clamp((q.y+96.)*.5,0.,4094.);
     if(int(g)!=int(f))seg=texelFetch(pvRoute,ivec2(int(g),0),0);
     vec2 uv=vec2((q.x-mix(seg.x,seg.z,fract(g)))/48.+.5,(q.y+96.)/96.);`;
   const sampling=`
    bool pvContributes(vec3 color,vec3 delta,float cutoff){
     return color!=vec3(0.) && (cutoff<=0. || dot(delta,delta)<=cutoff*cutoff);
    }
    vec3 pvSample(){
     float above=0.;
     ${projection}
     float fade=(1.-smoothstep(.38,.4999,abs(uv.x-.5)))*step(0.,uv.y)*step(uv.y,81.999);
     vec3 coord=vec3(uv.x,fract(uv.y),floor(uv.y));
     vec2 dx=dFdx(uv),dy=dFdy(uv);
     // Compute derivatives before divergent flow at the strip edge.
     if(fade==0.||above>=13.)return vec3(1.,1.,0.);
     // Preserve normal anisotropic footprint and mip selection through
     // 200 m. Then blend to a two-level coarser shadow over 40 m.
     ${ultra?`float lodScale=exp2(2.*smoothstep(200.,240.,distance(cameraPosition.xz,${ground?'fWorld':'pos'}.xz)));`:'const float lodScale=1.;'}
     float sun=textureGrad(pvSun,coord,dx*lodScale,dy*lodScale).r;
     vec2 indirect=textureGrad(pvAmbient,coord,dx,dy).rg;
     float canopy=1.-smoothstep(2.,13.,above);
     return mix(vec3(1.,1.,0.),vec3(.045+.955*sun,indirect),fade*canopy);
    }`;
   s.fragmentShader=`
    ${declarations}
    uniform highp sampler2DArray pvSun,pvAmbient;
    uniform highp sampler2D pvRoute;
    uniform float pvDebug;
   `+s.fragmentShader.replace('void main() {',sampling+'\nvoid main() {')
    .replace('#include <lights_fragment_begin>','vec3 pvLight=pvSample();\n'+lights)
    .replace('#include <aomap_fragment>',`#include <aomap_fragment>
     reflectedLight.indirectDiffuse*=pvLight.y;
     reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.057,.048,.032)*pvLight.z*pvLight.y;
     reflectedLight.indirectSpecular*=mix(.65,1.,pvLight.y);`)
    .replace('#include <opaque_fragment>',`
     if(pvDebug>.5)outgoingLight=vec3(pvDebug>1.5?pvLight.x:pvLight.y);
     #include <opaque_fragment>`);
  };
  m.needsUpdate=true;
 }
 return {mode,bind,debug(name){uniforms.pvDebug.value=name==='ao'?1:name==='shadow'?2:0;},
  stats:{mode,sun:[w,h,layers],ambient:[aw,ah,layers],shadowLod:ultra?200:null,probeSize:ultra?512:high?256:128,probes:0}};
}

// Capture different sections before cars are inserted, and prefilter all
// roughness levels now so no cube renders or PMREM conversion occur in play.
export function valeProbes(renderer,scene,district,track,bake){
 const generator=new T.PMREMGenerator(renderer),maps=[];
 const start=track.spawn.z;
 try{
  for(const z of [4,3480,6080]){
   const x=track.center(z),eye=new T.Vector3(x,track.height(x,z)+1.55,z);
   district.stream(z,x);district.updateLights(eye,false);district.beginRenderFrame();
   const target=captureSceneHDR(renderer,scene,eye,bake.stats.probeSize);
   try{maps.push(generator.fromCubemap(target.texture));}finally{target.dispose();}
  }
  bake.stats.probes=maps.length;
  return z=>maps[z<2000?0:z<5000?1:2].texture;
 }catch(error){
  for(const map of maps)map.dispose();
  console.warn('Using cached HDR sky instead of local probes',error);
  return null;
 }finally{
  generator.dispose();district.stream(start,track.center(start));
  district.updateLights(new T.Vector3(track.center(start),track.profile(start).elev+1.5,start),false);
 }
}
