import * as T from 'three';
import {PMREMGenerator as NodePMREMGenerator} from 'three/webgpu';
import {attribute,texture,vec2,vec3,vec4,ivec2,int,float,uniform,uniformArray,Fn,If,positionWorld,cameraPosition,mix,smoothstep,diffuseColor,output} from 'three/tsl';
import {localLighting} from './lighting-nodes.js';
import {prepareValeAsset} from './vale-assets.js';
import {captureSceneHDR} from './scene-hdr.js';
import {loadUltraLight,ULTRA_LIGHT,ULTRA_BANDS,ULTRA_AMBIENT_PAGE_HEIGHT} from './vale-ultra-light.js?v=filtered2';

export {resolveLight} from './vale-light-data.js';
const layers=82;
function atlas(bytes,w,h,format){
 const t=new T.DataArrayTexture(bytes,w,h,layers);
 t.format=format;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
 t.generateMipmaps=true;t.needsUpdate=true;
 return t;
}
// Apply the same projected sun, ambient visibility and reflected ground light
// to the node lighting model. Cover instances use the CPU's cached samples.
function bindNodeLight(material,kind,uniforms,ultra){
 const ground=kind==='ground',cover=kind==='cover';
 const debug=uniforms.nodeDebug;
 const span=ultra?ULTRA_LIGHT.span:48;
 const cameraFade=ultra?smoothstep(135,150,cameraPosition.sub(positionWorld).length()).oneMinus():null;
 const coverSample=cover?attribute('valeCoverLight','vec3'):null;
 const lightSample=cover?(ultra?mix(vec3(1,1,0),coverSample,cameraFade):coverSample):Fn(()=>{
  const route=texture(uniforms.pvRoute.value),sun=texture(uniforms.pvSun.value),ambient=texture(uniforms.pvAmbient.value);
  let coord,above=float(0);
  if(ground)coord=vec2(attribute('valeCross','float').div(span).add(.5),positionWorld.z.add(96).div(96));
  else{
   const segment=z=>z.add(96).mul(.5).clamp(0,4094);
   const f=segment(positionWorld.z).toVar(),a=route.load(ivec2(int(f),0)).toVar();
   above=positionWorld.y.sub(mix(a.y,a.w,f.fract())).max(0).toVar();
   const q=positionWorld.xz.sub(vec2(67/66,-34/66).mul(above.min(3))).toVar();
   const g=segment(q.y).toVar();
   If(int(g).notEqual(int(f)),()=>{a.assign(route.load(ivec2(int(g),0)));});
   coord=vec2(q.x.sub(mix(a.x,a.z,g.fract())).div(span).add(.5),q.y.add(96).div(96));
  }
  coord=coord.toVar();
  // Ground has no height attenuation. Avoid an all-literal smoothstep in
  // WGSL: Firefox/Naga rejects its abstract-float runtime expression.
  const sector=int(coord.y.floor().clamp(0,81)),layer=ultra?sector.mod(ULTRA_LIGHT.resident):sector;
  let stripFade=smoothstep(ultra?.45:.38,.4999,coord.x.sub(.5).abs()).oneMinus()
   .mul(coord.y.greaterThanEqual(0).and(coord.y.lessThan(82)).select(1,0));
  if(ultra)stripFade=stripFade.mul(cameraFade);
  const fade=(ground?stripFade:stripFade.mul(smoothstep(2,13,above).oneMinus())).toVar();
  const dx=coord.dFdx().toVar(),dy=coord.dFdy().toVar(),light=vec3(1,1,0).toVar();
  If(fade.greaterThan(0),()=>{
   const uv=vec2(coord.x,coord.y.fract());
   if(ultra){
    const coarseWidth=ULTRA_LIGHT.ambientWidth-2,coarseHeight=ULTRA_AMBIENT_PAGE_HEIGHT-2;
    const coarseUV=vec2(uv.x.mul(coarseWidth).add(1).div(ULTRA_LIGHT.ambientWidth),uv.y.mul(coarseHeight).add(1).div(ULTRA_AMBIENT_PAGE_HEIGHT));
    const fallback=ambient.sample(coarseUV).depth(sector.add(ULTRA_LIGHT.resident*ULTRA_BANDS)).level(0).rgb.toVar(),ids=uniformArray(uniforms.pvSlots.value,'float');
    const footprint=dx.mul(vec2(ULTRA_LIGHT.width,ULTRA_LIGHT.height)).length().max(dy.mul(vec2(ULTRA_LIGHT.width,ULTRA_LIGHT.height)).length());
    const detail=smoothstep(2,14,footprint).oneMinus().mul(uniformArray(uniforms.pvSlotWeights.value,'float').element(layer));
    If(ids.element(layer).equal(float(sector)).and(detail.greaterThan(0)),()=>{
     const band=uv.y.mul(ULTRA_BANDS).floor().min(ULTRA_BANDS-1),local=uv.y.mul(ULTRA_BANDS).sub(band),page=layer.mul(ULTRA_BANDS).add(int(band));
     const coord=rows=>vec2(uv.x,local.mul(rows).add(1).div(rows+2));
     const direct=sun.sample(coord(ULTRA_LIGHT.height/ULTRA_BANDS)).depth(page).level(0).r;
     const indirect=ambient.sample(vec2(uv.x,local.mul(ULTRA_LIGHT.ambientHeight/ULTRA_BANDS).add(1).div(ULTRA_AMBIENT_PAGE_HEIGHT))).depth(page).level(0).rg;
     fallback.assign(mix(fallback,vec3(direct,indirect),detail));
    });
    light.assign(mix(vec3(1,1,0),vec3(fallback.r.mul(.955).add(.045),fallback.gb),fade));
   }else{
    const direct=sun.sample(uv).depth(layer).grad(dx,dy).r.mul(.955).add(.045);
    const indirect=ambient.sample(uv).depth(layer).grad(dx,dy).rg;
    light.assign(mix(vec3(1,1,0),vec3(direct,indirect),fade));
   }
  });
  return light;
 })();
 const light=lightSample.toVar();
 if(material.pinevaleTransmission)material.emissiveNode=material.pinevaleTransmission(light.x);
 const original=material.setupLightingModel.bind(material),key=material.customProgramCacheKey.bind(material);
 material.customProgramCacheKey=()=>key()+'|pinevale-node-light-'+kind;
 material.setupLightingModel=builder=>{
  const baseModel=original(builder),model=ground||kind==='vehicle'?baseModel:localLighting(baseModel),direct=model.direct.bind(model),indirect=model.indirect.bind(model);
  model.direct=(data,b)=>direct(data.lightNode?.light?.userData.pinevaleSun?{...data,lightColor:data.lightColor.mul(light.x)}:data,b);
  model.indirect=b=>{
   indirect(b);
   const reflected=b.context.reflectedLight;
   reflected.indirectDiffuse.mulAssign(light.y);
   reflected.indirectDiffuse.addAssign(diffuseColor.rgb.mul(vec3(.057,.048,.032)).mul(light.z).mul(light.y));
   reflected.indirectSpecular.mulAssign(mix(kind==='vehicle'?.82:.65,1,light.y));
  };
  return model;
 };
 const base=material.outputNode??output;
 material.outputNode=debug.greaterThan(.5).select(vec4(vec3(debug.greaterThan(1.5).select(light.x,light.y)),base.a),base);
 material.needsUpdate=true;
}

export async function loadValeLight(track,mode,treeStyle='original',renderer=null){
 const ultra=mode==='ultra'?await loadUltraLight(renderer,treeStyle,track):null;
 const high=mode==='high';
 const prefix=treeStyle==='ponderosa'?'pines/':'';
 let sun,ao,w,h;
 if(ultra){w=ultra.config.width;h=ultra.config.height;}
 else ({sun,ao,w,h}=await prepareValeAsset({kind:'light',prefix,high}));
 const span=ultra?ultra.config.span:48;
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
 const uniforms={pvSun:{value:ultra?.residency.sun??atlas(sun,w,h,T.RedFormat)},pvAmbient:{value:ultra?.residency.ambient??atlas(ao,w/8,h/8,T.RGFormat)},pvRoute:{value:survey},pvDebug:{value:0},nodeDebug:uniform(0)};
 if(ultra){uniforms.pvSlots={value:ultra.residency.slotIds};uniforms.pvSlotWeights={value:ultra.residency.slotWeights};}
 // Grass and small litter keep a per-instance light value for their entire
 // lifetime. This removes the route lookup and two texture reads from every
 // alpha-tested blade/pine cone fragment. Ground and tall props retain the
 // high-resolution projected visibility shader.
 function sampleCover(x,z,target,offset){
  const u=(x-track.center(z))/span+.5,v=(z+96)/96;
  const fade=(1-T.MathUtils.smoothstep(Math.abs(u-.5),ultra?.45:.38,.4999))*(v>=0&&v<82?1:0);
  if(fade===0){target.set([1,1,0],offset);return;}
  const layer=Math.floor(v),t=v-layer;
  function channel(data,width,height,stride,c){
   const xx=T.MathUtils.clamp(u*width-.5,0,width-1),yy=T.MathUtils.clamp(t*height-.5,0,height-1);
   const i=Math.floor(xx),j=Math.floor(yy),a=xx-i,b=yy-j,nextX=Math.min(i+1,width-1),nextY=Math.min(j+1,height-1);
   const k=(layer*height+j)*width,l=(layer*height+nextY)*width;
   return ((1-b)*((1-a)*data[(k+i)*stride+c]+a*data[(k+nextX)*stride+c])+b*((1-a)*data[(l+i)*stride+c]+a*data[(l+nextX)*stride+c]))/255;
  }
  const cover=ultra?.cover,cw=ultra?.config.coverWidth,ch=ultra?.config.coverHeight;
  const direct=cover?channel(cover,cw,ch,3,0):channel(sun,w,h,1,0);
  const ambient=cover?channel(cover,cw,ch,3,1):channel(ao,w/8,h/8,2,0);
  const bounce=cover?channel(cover,cw,ch,3,2):channel(ao,w/8,h/8,2,1);
  target[offset]=1-fade*(1-(.045+.955*direct));target[offset+1]=1-fade*(1-ambient);target[offset+2]=fade*bounce;
 }
 function sampleVolume(x,z,target,offset){
  if(!ultra){
   // Volume needs direct visibility only; avoid three per-texel cover lookups.
   const u=(x-track.center(z))/span+.5,v=(z+96)/96;
   target[offset]=1;target[offset+1]=1;target[offset+2]=0;
   if(!(u>0&&u<1&&v>=0&&v<layers))return;
   const layer=Math.floor(v),xx=T.MathUtils.clamp(u*w-.5,0,w-1),yy=T.MathUtils.clamp((v-layer)*h-.5,0,h-1);
   const i=Math.floor(xx),j=Math.floor(yy),a=xx-i,b=yy-j;
   const nx=Math.min(i+1,w-1),ny=Math.min(j+1,h-1),k=(layer*h+j)*w,l=(layer*h+ny)*w;
   const direct=((1-b)*((1-a)*sun[k+i]+a*sun[k+nx])+b*((1-a)*sun[l+i]+a*sun[l+nx]))/255;
   const fade=1-T.MathUtils.smoothstep(Math.abs(u-.5),.38,.4999);
   target[offset]=1-fade*(1-(.045+.955*direct));return;
  }
  sampleCover(x,z,target,offset);
  const c=ultra.config,v=(z+96)/96,layer=Math.floor(v),u=(x-track.center(z))/c.span+.5;
  if(layer<0||layer>=c.layers||u<=0||u>=1)return;
  const direct=ultra.residency.sampleSun(layer,u,v-layer);if(direct===undefined)return;
  const fade=1-T.MathUtils.smoothstep(Math.abs(u-.5),.45,.4999);
  const high=1-fade*(1-(.045+.955*direct));
  target[offset]=T.MathUtils.lerp(target[offset],high,ultra.residency.slotWeights[layer%c.resident]);
 }
 const touched=new WeakSet();
 function bind(m,kind){
  if(!m||touched.has(m)||!(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial))return;
  touched.add(m);
  if(m.isNodeMaterial){bindNodeLight(m,kind,uniforms,ultra);return;}
  const old=m.onBeforeCompile,key=m.customProgramCacheKey.bind(m),ground=kind==='ground',cover=kind==='cover';
  m.customProgramCacheKey=()=>key()+'|pinevale-4-'+kind+'-'+mode;
  m.onBeforeCompile=function(s,r){
   old.call(this,s,r);Object.assign(s.uniforms,uniforms);
   // Reuse vegetation's post-wind position and terrain's world Z.
   const vegetation=s.vertexShader.includes('varying vec3 nwPosition;');
   const coverWorld=cover&&!!ultra&&!vegetation;
   if(cover){
    s.vertexShader='attribute vec3 valeCoverLight; varying vec3 pvCoverLight;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n pvCoverLight=valeCoverLight;');
    if(coverWorld)s.vertexShader='varying vec3 pvWorld;\n'+s.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
     vec4 pvCoverV=vec4(transformed,1.);
     #ifdef USE_INSTANCING
      pvCoverV=instanceMatrix*pvCoverV;
     #endif
     pvWorld=(modelMatrix*pvCoverV).xyz;`);
   }
   else if(ground)s.vertexShader='attribute float valeCross; varying float pvCross;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n pvCross=valeCross;');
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
   if(!ground&&kind!=='vehicle')lights=lights.replace(/directLight\.color \*= [^\n]*getShadow\( directionalShadowMap[^\n]*;/g,'');
   const declarations=cover?'varying vec3 pvCoverLight;'+(coverWorld?'varying vec3 pvWorld;':''):ground?'varying float pvCross;':vegetation?'':'varying vec3 pvWorld;';
   const projection=ground?`vec2 uv=vec2(pvCross/${span}.+.5,(fWorld.z+96.)/96.);`:`
     vec3 pos=${vegetation?'nwPosition':'pvWorld'};
     float f=clamp((pos.z+96.)*.5,0.,4094.);
     vec4 seg=texelFetch(pvRoute,ivec2(int(f),0),0);
     above=max(0.,pos.y-mix(seg.y,seg.w,fract(f)));
     vec2 q=pos.xz-vec2(67.,-34.)/66.*min(above,3.);
     float g=clamp((q.y+96.)*.5,0.,4094.);
     if(int(g)!=int(f))seg=texelFetch(pvRoute,ivec2(int(g),0),0);
     vec2 uv=vec2((q.x-mix(seg.x,seg.z,fract(g)))/${span}.+.5,(q.y+96.)/96.);`;
   const sampling=cover?'bool pvContributes(vec3 color,vec3 delta,float cutoff){return color!=vec3(0.) && (cutoff<=0. || dot(delta,delta)<=cutoff*cutoff);}':`
    bool pvContributes(vec3 color,vec3 delta,float cutoff){
     return color!=vec3(0.) && (cutoff<=0. || dot(delta,delta)<=cutoff*cutoff);
    }
    vec3 pvSample(){
     float above=0.;
     ${projection}
     float fade=(1.-smoothstep(${ultra?'.45':'.38'},.4999,abs(uv.x-.5)))*step(0.,uv.y)*step(uv.y,81.999);
     ${ultra?`fade*=1.-smoothstep(135.,150.,distance(cameraPosition,${ground?'fWorld':vegetation?'nwPosition':'pvWorld'}));`:''}
     float sector=floor(uv.y),layer=sector;
     ${ultra?'layer=mod(sector,5.);':''}
     vec3 coord=vec3(uv.x,fract(uv.y),layer);
     vec2 dx=dFdx(uv),dy=dFdy(uv);
     // Compute derivatives before divergent flow at the strip edge.
     if(fade==0.||above>=13.)return vec3(1.,1.,0.);
     ${ultra?`vec2 coarseUV=vec2((coord.x*${ULTRA_LIGHT.ambientWidth-2}.+1.)/${ULTRA_LIGHT.ambientWidth}.,(coord.y*${ULTRA_AMBIENT_PAGE_HEIGHT-2}.+1.)/${ULTRA_AMBIENT_PAGE_HEIGHT}.);
     vec3 sampleLight=textureLod(pvAmbient,vec3(coarseUV,${ULTRA_LIGHT.resident*ULTRA_BANDS}.+sector),0.).rgb;
     float footprint=max(length(dx*vec2(${ULTRA_LIGHT.width}.,${ULTRA_LIGHT.height}.)),length(dy*vec2(${ULTRA_LIGHT.width}.,${ULTRA_LIGHT.height}.)));
     float detail=(1.-smoothstep(2.,14.,footprint))*pvSlotWeights[int(layer)];
     if(pvSlots[int(layer)]==sector&&detail>0.){
      float band=min(${ULTRA_BANDS-1}.,floor(coord.y*${ULTRA_BANDS}.)),local=coord.y*${ULTRA_BANDS}.-band,page=layer*${ULTRA_BANDS}.+band;
      float direct=textureLod(pvSun,vec3(coord.x,(local*${ULTRA_LIGHT.height/ULTRA_BANDS}.+1.)/${ULTRA_LIGHT.height/ULTRA_BANDS+2}.,page),0.).r;
      vec2 indirect=textureLod(pvAmbient,vec3(coord.x,(local*${ULTRA_LIGHT.ambientHeight/ULTRA_BANDS}.+1.)/${ULTRA_AMBIENT_PAGE_HEIGHT}.,page),0.).rg;
      sampleLight=mix(sampleLight,vec3(direct,indirect),detail);
     }
     float sun=sampleLight.r;vec2 indirect=sampleLight.gb;`:`float sun=textureGrad(pvSun,coord,dx,dy).r;
     vec2 indirect=textureGrad(pvAmbient,coord,dx,dy).rg;`}
     float canopy=1.-smoothstep(2.,13.,above);
     return mix(vec3(1.,1.,0.),vec3(.045+.955*sun,indirect),fade*canopy);
    }`;
   s.fragmentShader=`
    ${declarations}
    ${cover?'':'uniform highp sampler2DArray pvSun,pvAmbient; uniform highp sampler2D pvRoute;'}
    ${ultra&&!cover?'uniform float pvSlots[5],pvSlotWeights[5];':''}
    uniform float pvDebug;
   `+s.fragmentShader.replace('void main() {',sampling+'\nvoid main() {')
    .replace('#include <lights_fragment_begin>',lights)
    .replace('#include <emissivemap_fragment>','vec3 pvLight='+ (cover?(ultra?`mix(vec3(1.,1.,0.),pvCoverLight,1.-smoothstep(135.,150.,distance(cameraPosition,${vegetation?'nwPosition':'pvWorld'})))`:'pvCoverLight'):'pvSample()') +';\n#include <emissivemap_fragment>')
    .replace('(.014+.14*nwTransmission)*nw_foliage*nw_sun','(.014+.14*nwTransmission*pvLight.x)*nw_foliage*nw_sun')
    .replace('#include <aomap_fragment>',`#include <aomap_fragment>
     reflectedLight.indirectDiffuse*=pvLight.y;
     reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.057,.048,.032)*pvLight.z*pvLight.y;
     reflectedLight.indirectSpecular*=mix(${kind==='vehicle'?'.82':'.65'},1.,pvLight.y);`)
    .replace('#include <opaque_fragment>',`
     if(pvDebug>.5)outgoingLight=vec3(pvDebug>1.5?pvLight.x:pvLight.y);
     #include <opaque_fragment>`);
  };
  m.needsUpdate=true;
 }
 const stats={mode,treeStyle,sun:[w,h,layers],ambient:[w/8,h/8,layers],probeSize:ultra||high?256:128,probes:0,...(ultra?{span,range:ultra.config.range,softness:ultra.config.softness,resident:ultra.config.resident}:{})};
 if(ultra){Object.defineProperty(stats,'residentReady',{enumerable:true,get:()=>ultra.residency.ready});stats.streaming=ultra.residency.stats;}
 return {textures:{sun:uniforms.pvSun.value,ambient:uniforms.pvAmbient.value,route:survey},mode,bind,sampleCover,sampleVolume,update(z,dt){return ultra?.residency.update(z,dt);},debug(name){uniforms.nodeDebug.value=uniforms.pvDebug.value=name==='ao'?1:name==='shadow'?2:0;},stats};
}

// Three r188 stores PMREM as six faces with a custom GGX mip chain. Preserve
// every roughness level offline and upload the finished cube, so sector changes
// require only a texture binding. No runtime cube rendering or convolution.
function probeLength(size,levels){let count=0;for(let i=0;i<levels;i++)count+=(size>>i)**2*4*6;return count;}
function probeTexture(size,levels,data){
 let offset=0;
 const faces=Array.from({length:6},()=>({width:size,height:size,mipmaps:[]}));
 for(let level=0;level<levels;level++){
  const width=size>>level,count=width*width*4;
  for(const face of faces){face.mipmaps.push({width,height:width,data:data.subarray(offset,offset+count)});offset+=count;}
 }
 // CompressedCubeTexture also accepts uncompressed RGBA mip data. Its explicit
 // mip layout includes base level, as required by the r188 PMREM sampler.
 const texture=new T.CompressedCubeTexture(faces,T.RGBAFormat,T.HalfFloatType);
 texture.colorSpace=T.LinearSRGBColorSpace;texture.isPMREMTexture=true;
 texture.minFilter=T.LinearMipmapLinearFilter;texture.magFilter=T.LinearFilter;
 texture.name='Pinevale offline HDR probe';texture.needsUpdate=true;
 return {texture,size,levels,data};
}
function probeSelector(maps,bake){
 bake.stats.probes=maps.length;
 const select=z=>maps[z<2000?0:z<5000?1:2].texture;
 select.read=index=>maps[index];
 return select;
}
export async function loadValeProbes(renderer,bake){
 const prefix=bake.stats.treeStyle==='ponderosa'?'pines/':'';
 const bytes=await prepareValeAsset({kind:'probes',prefix,high:bake.mode!=='standard'});
 const [size,levels,count]=new Uint32Array(bytes,0,3);
 if(count!==3||size!==bake.stats.probeSize||levels!==Math.log2(size)-2)throw Error('Incorrect Vale reflection archive');
 const length=probeLength(size,levels);
 if(bytes.byteLength!==12+count*length*2)throw Error('Incorrect Vale reflection archive length');
 const maps=Array.from({length:count},(_,i)=>probeTexture(size,levels,new Uint16Array(bytes,12+i*length*2,length)));
 // Upload all three now instead of stalling on a sector transition.
 for(const map of maps){
  renderer.initTexture(map.texture);
  if(typeof requestAnimationFrame==='function')await new Promise(requestAnimationFrame);
 }
 bake.stats.reflections='offline';return probeSelector(maps,bake);
}
export async function readProbePixels(renderer,map,size,levels){
 const gl=renderer.getContext(),values=new Float32Array(probeLength(size,levels));
 const previous=renderer.getRenderTarget(),cubeFace=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
 const first=Math.log2(map.width/size);
 function readFaces(packed){
  let offset=0;
  for(let level=0;level<levels;level++){
   const width=size>>level,count=width*width*4;
   for(let face=0;face<6;face++){
    renderer.setRenderTarget(map,face<2?1-face:face,first+level);
    gl.readPixels(0,0,width,width,gl.RGBA,gl.FLOAT,packed?offset*4:values.subarray(offset,offset+count));
    offset+=count;
   }
  }
  const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('HDR probe readback '+error);
 }
 const buffer=gl.createBuffer();let fence=null;
 try{
  if(!buffer)throw Error('Unable to allocate pixel pack buffer');
  const binding=gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
  try{
   gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer);
   gl.bufferData(gl.PIXEL_PACK_BUFFER,values.byteLength,gl.STREAM_READ);
   readFaces(true);
   fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
   if(!fence)throw Error('Unable to create readback fence');
   gl.flush();
  }finally{gl.bindBuffer(gl.PIXEL_PACK_BUFFER,binding);renderer.setRenderTarget(previous,cubeFace,mip);}
  let status;
  while((status=gl.clientWaitSync(fence,0,0))===gl.TIMEOUT_EXPIRED)await new Promise(resolve=>setTimeout(resolve,4));
  if(status===gl.WAIT_FAILED)throw Error('HDR probe readback fence failed');
  const current=gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
  try{
   gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer);gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,values);
   const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('HDR probe buffer transfer '+error);
  }
  finally{gl.bindBuffer(gl.PIXEL_PACK_BUFFER,current);}
 }catch(error){
  if(gl.isContextLost())throw error;
  // Keep the original FLOAT readback for drivers with incomplete PBO support.
  const binding=gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
  try{gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);readFaces(false);}
  finally{gl.bindBuffer(gl.PIXEL_PACK_BUFFER,binding);renderer.setRenderTarget(previous,cubeFace,mip);}
 }finally{if(fence)gl.deleteSync(fence);if(buffer)gl.deleteBuffer(buffer);}
 return values;
}
async function readProbe(renderer,map,size){
 const levels=Math.log2(size)-2,data=new Uint16Array(probeLength(size,levels));
 const values=await readProbePixels(renderer,map,size,levels);
 let offset=0,nonzero=0,bad=0;
 for(let level=0;level<levels;level++){
  const width=size>>level,faceSize=width*width*4;
  for(let face=0;face<6;face++){
    // Loaded cubemaps use the opposite X convention to render targets.
    // The readback swaps the two X faces; mirror each row here.
    const faceStart=offset;
    for(let y=0;y<width;y++)for(let x=0;x<width;x++)for(let c=0;c<4;c++){
     let value=values[faceStart+(y*width+width-1-x)*4+c];
     if(!Number.isFinite(value)){value=0;bad++;}
     if(value>0&&c!==3)nonzero++;
     data[offset++]=T.DataUtils.toHalfFloat(T.MathUtils.clamp(value,0,64));
    }
  }
 }
 if(!nonzero||bad>data.length*.01)throw Error('Invalid HDR reflection capture');
 return probeTexture(size,levels,data);
}
async function readNodeProbe(renderer,map,size){
 const levels=Math.log2(size)-2,data=new Uint16Array(probeLength(size,levels));
 const target=new T.RenderTarget(size,size,{type:T.HalfFloatType,format:T.RGBAFormat,depthBuffer:false});
 const first=Math.log2(map.width/size);let offset=0,nonzero=0,bad=0;
 renderer.initRenderTarget(target);
 try{
  // WebGPU uses the same cube sampling orientation for uploaded and render
  // target textures. Copy each roughness mip to a readable 2D target.
  for(let level=0;level<levels;level++){
   const width=size>>level;
   for(let face=0;face<6;face++){
    const region=new T.Box3(new T.Vector3(0,0,face),new T.Vector3(width,width,face+1));
    renderer.copyTextureToTexture(map.texture,target.texture,region,null,first+level);
    const values=await renderer.readRenderTargetPixelsAsync(target,0,0,width,width);
    for(let i=0;i<values.length;i++){
     let value=T.DataUtils.fromHalfFloat(values[i]);
     if(!Number.isFinite(value)){value=0;bad++;}
     if(value>0&&i%4!==3)nonzero++;
     data[offset++]=T.DataUtils.toHalfFloat(T.MathUtils.clamp(value,0,64));
    }
   }
  }
 }finally{target.dispose();}
 if(!nonzero||bad>data.length*.01)throw Error('Invalid HDR reflection capture');
 return probeTexture(size,levels,data);
}
export async function valeProbes(renderer,scene,district,track,bake){
 const webgpu=renderer.isWebGPURenderer, generator=new (webgpu?NodePMREMGenerator:T.PMREMGenerator)(renderer),maps=[];
 const start=track.spawn.z;
 try{
  for(const z of [4,3480,6080]){
   const x=track.center(z),eye=new T.Vector3(x,track.height(x,z)+1.55,z);
   district.stream(z,x);await bake.update?.(z);district.updateLights(eye,false);district.beginRenderFrame();
   const target=captureSceneHDR(renderer,scene,eye,bake.stats.probeSize);
   try{
    const map=generator.fromCubemap(target.texture);
    try{maps.push(await (webgpu?readNodeProbe(renderer,map,bake.stats.probeSize):readProbe(renderer,map,bake.stats.probeSize)));}finally{map.dispose();}
   }finally{target.dispose();}
  }
  for(const map of maps){
  renderer.initTexture(map.texture);
  if(typeof requestAnimationFrame==='function')await new Promise(requestAnimationFrame);
 }
  bake.stats.reflections='startup';return probeSelector(maps,bake);
 }catch(error){
  for(const map of maps)map.texture.dispose();
  console.warn('Using cached HDR sky instead of local probes',error);
  return null;
 }finally{
  generator.dispose();district.stream(start,track.center(start));await bake.update?.(start);
  district.updateLights(new T.Vector3(track.center(start),track.profile(start).elev+1.5,start),false);
 }
}
