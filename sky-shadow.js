import * as T from 'three';
import {Fn,If,uniform,texture,texture3D,positionWorld,vec3,float,smoothstep} from 'three/tsl';

// A broad cloud shadow uses the same weather and low-frequency density field
// as the distant cloud renderer. Project along the sun ray in world metres.
// This is deliberately a cheaper approximation to integration through the cloud.
export function createSkyShadows(scene,light,assets,node){
 const holder=node?uniform:value=>({value});
 const values={wind:holder(new T.Vector2()),sun:holder(new T.Vector3(0,1,0)),coverage:holder(0),height:holder(1750),strength:holder(0)};
 const weather=texture(assets.weather),shape=texture3D(assets.farShape),bound=new WeakSet();
 const shadowNode=Fn(()=>{
  const result=float(1).toVar();
  If(values.strength.greaterThan(.001),()=>{
   const p=positionWorld,d=values.sun;
   const height=values.height.sub(p.y).max(0).div(d.y.max(.13));
   const xz=p.xz.add(d.xz.mul(height)).sub(values.wind);
   const regional=weather.sample(xz.div(32000)).level(0).r;
   const q=vec3(xz.x,values.height.mul(2.7),xz.y).div(6700);
   const threshold=float(.99).sub(values.coverage.mul(.40)).add(float(.35).sub(regional).mul(.26));
   const density=smoothstep(threshold,threshold.add(.10),shape.sample(q).level(0).r.sub(.04)).mul(smoothstep(.42,.63,regional.add(values.coverage.mul(.62))));
   result.assign(density.mul(values.strength).oneMinus());
  });return result;
 });
 const directional='getDirectionalLightInfo( directionalLight, directLight );';
 const shaderUniforms={nsCloudWeather:{value:assets.weather},nsCloudShape:{value:assets.farShape},nsCloudWind:values.wind,nsCloudSun:values.sun,nsCloudCoverage:values.coverage,nsCloudHeight:values.height,nsCloudStrength:values.strength};
 function bind(m){
  if(!m||bound.has(m)||!(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial||m.isMeshStandardNodeMaterial||m.isMeshLambertNodeMaterial))return;
  bound.add(m);
  const key=m.customProgramCacheKey.bind(m);m.customProgramCacheKey=()=>key()+'|sky-cloud-shadow';
  if(m.isNodeMaterial){
   const original=m.setupLightingModel.bind(m);
   m.setupLightingModel=builder=>{
    const model=original(builder),direct=model.direct.bind(model);
    model.direct=(data,b)=>direct(data.lightNode?.light===light?{...data,lightColor:data.lightColor.mul(shadowNode())}:data,b);
    return model;
   };
  }else{
   const previous=m.onBeforeCompile;
   m.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    if(shader.fragmentShader.includes('nsCloudShadow()'))return;
    Object.assign(shader.uniforms,shaderUniforms);
    shader.vertexShader='varying vec3 nsCloudWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
     vec4 nsCloudP=vec4(transformed,1.);
     #ifdef USE_BATCHING
      nsCloudP=batchingMatrix*nsCloudP;
     #endif
     #ifdef USE_INSTANCING
      nsCloudP=instanceMatrix*nsCloudP;
     #endif
     nsCloudWorld=(modelMatrix*nsCloudP).xyz;`);
    const source=`varying vec3 nsCloudWorld;uniform sampler2D nsCloudWeather;uniform highp sampler3D nsCloudShape;
     uniform vec2 nsCloudWind;uniform vec3 nsCloudSun;uniform float nsCloudCoverage,nsCloudHeight,nsCloudStrength;
     float nsCloudShadow(){
      if(nsCloudStrength<=0.)return 1.;
      float height=max(0.,nsCloudHeight-nsCloudWorld.y)/max(nsCloudSun.y,.13);
      vec2 xz=nsCloudWorld.xz+nsCloudSun.xz*height-nsCloudWind;
      float regional=texture2D(nsCloudWeather,xz/32000.).r;
      vec3 q=vec3(xz.x,nsCloudHeight*2.7,xz.y)/6700.;
      float threshold=.99-nsCloudCoverage*.40+(.35-regional)*.26;
      float density=smoothstep(threshold,threshold+.10,textureLod(nsCloudShape,q,0.).r-.04)*smoothstep(.42,.63,regional+nsCloudCoverage*.62);
      return 1.-density*nsCloudStrength;
     }\n`;
    const direct=directional+'\n if(UNROLLED_LOOP_INDEX==0)directLight.color*=nsCloudShadow();';
    shader.fragmentShader=source+shader.fragmentShader.replace('#include <lights_fragment_begin>',T.ShaderChunk.lights_fragment_begin).replace(directional,direct);
   };
  }
  m.needsUpdate=true;
 }
 function refresh(){scene.traverse(o=>{if(o.isMesh)for(const m of [o.material].flat())bind(m);});}
 function update(profile,wind,enabled){
  values.wind.value.copy(wind);values.sun.value.copy(profile.direction);values.coverage.value=profile.coverage;values.height.value=1050+profile.thickness*.5;
  values.strength.value=enabled?T.MathUtils.smoothstep(profile.coverage,.025,.32)*.72:0;
 }
 return {refresh,update,disable(){values.strength.value=0;}};
}
