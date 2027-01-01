import * as T from 'three';
import {MeshBasicNodeMaterial,QuadMesh} from 'three/webgpu';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {Fn,If,Loop,Break,uniform,uniformTexture,texture,texture3D,uv,vec2,vec3,vec4,float,positionLocal,varying,normalize,atan,asin,clamp,mix,smoothstep} from 'three/tsl';

const TAU=2*Math.PI,PI=Math.PI;
const quadVertex='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const skyVertex='varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const options={depthTest:false,depthWrite:false,toneMapped:false,fog:false,blending:T.NoBlending};
const directionGLSL=`vec3 direction(vec2 uv){float theta=(uv.x-.5)*6.2831853,phi=(uv.y-.5)*3.14159265;return vec3(cos(theta)*cos(phi),sin(phi),sin(theta)*cos(phi));}`;
const uvGLSL=`vec2 skyUV(vec3 d){return vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);}`;
const direction=Fn(([v])=>{
 const theta=v.x.sub(.5).mul(TAU),phi=v.y.sub(.5).mul(PI);
 return vec3(theta.cos().mul(phi.cos()),phi.sin(),theta.sin().mul(phi.cos()));
});
const skyUV=Fn(([d])=>vec2(atan(d.z,d.x).div(TAU).add(.5),asin(clamp(d.y,-1,1)).div(PI).add(.5)));

export function createCloudPass(renderer,assets,steps){
 const node=renderer.isWebGPURenderer===true,holder=node?uniform:value=>({value});
 const u={origin:holder(new T.Vector3()),wind:holder(new T.Vector2()),sun:holder(new T.Vector3()),sunColor:holder(new T.Color()),ambient:holder(new T.Color()),coverage:holder(.5),thickness:holder(1400),extinction:holder(.004)};
 let material;
 if(node){
  const shape=texture3D(assets.shape),farShape=texture3D(assets.farShape),detail=texture3D(assets.detail),weather=texture(assets.weather),turbulence=texture(assets.turbulence);
  const density=Fn(([p])=>{
   const h=p.y.sub(1050).div(u.thickness).toVar();
   const profile=smoothstep(0,.16,h).mul(smoothstep(.70,1,h).oneMinus());
   const xz=p.xz.sub(u.wind).toVar();
   const regional=weather.sample(xz.div(32000)).level(0).r;
   const distort=turbulence.sample(xz.div(3100)).level(0).rg.sub(.5).mul(95);
   const q=vec3(xz.x.add(distort.x),p.y.mul(2.7),xz.y.add(distort.y)).div(6700);
   const far=smoothstep(4000,14000,p.sub(u.origin).length());
   const coarse=mix(shape.sample(q).level(0).r,farShape.sample(q).level(0).r,far);
   const erosion=mix(detail.sample(q.mul(6)).level(0).r.oneMinus().mul(.16),.04,far);
   const threshold=float(.99).sub(u.coverage.mul(.40)).add(float(.35).sub(regional).mul(.26));
   const coverageMask=smoothstep(.42,.63,regional.add(u.coverage.mul(.62)));
   return smoothstep(threshold,threshold.add(.10),coarse.sub(erosion)).mul(profile).mul(coverageMask);
  });
  material=new MeshBasicNodeMaterial(options);
  material.fragmentNode=Fn(()=>{
   const d=direction(uv()).toVar(),result=vec4(0).toVar();
   If(d.y.greaterThan(.005).and(u.coverage.greaterThan(.025)),()=>{
    const entry=float(1050).sub(u.origin.y).max(0).div(d.y.max(.008)),end=float(1050).add(u.thickness).sub(u.origin.y).div(d.y.max(.008)).min(22000);
    const stride=end.sub(entry).max(0).div(steps),tr=float(1).toVar(),radiance=vec3(0).toVar();
    const phase=d.dot(u.sun).max(0).pow(10).mul(.70).add(.60);
    const jitter=turbulence.sample(uv().mul(16)).level(0).r.mul(.5).add(.25);
    Loop({start:0,end:steps},({i})=>{
     const p=u.origin.add(d.mul(entry.add(stride.mul(float(i).add(jitter))))).toVar(),rho=density(p).toVar();
     If(rho.greaterThan(.012),()=>{
      const shadow=density(p.add(u.sun.mul(330))).mul(.95).add(density(p.add(u.sun.mul(850))).mul(1.1)).negate().exp();
      const a=rho.mul(stride).mul(u.extinction).negate().exp().oneMinus();
      const light=u.ambient.mul(float(.65).add(rho.mul(.35))).add(u.sunColor.mul(shadow).mul(phase));
      radiance.addAssign(light.mul(a).mul(tr));tr.mulAssign(a.oneMinus());
     });
     If(tr.lessThan(.015),()=>Break());
    });
    const haze=smoothstep(.025,.20,d.y);
    result.assign(vec4(radiance.mul(haze),tr.oneMinus().mul(haze)));
   });return result;
  })();
 }else{
  Object.assign(u,{shape:{value:assets.shape},farShape:{value:assets.farShape},detail:{value:assets.detail},weather:{value:assets.weather},turbulence:{value:assets.turbulence}});
  material=new T.ShaderMaterial({...options,uniforms:u,vertexShader:quadVertex,fragmentShader:`
   varying vec2 vUv;uniform highp sampler3D shape,farShape,detail;uniform sampler2D weather,turbulence;
   uniform vec3 origin,sun,sunColor,ambient;uniform vec2 wind;uniform float coverage,thickness,extinction;
   ${directionGLSL}
   float density(vec3 p){
    float h=(p.y-1050.)/thickness,profile=smoothstep(0.,.16,h)*(1.-smoothstep(.70,1.,h));
    vec2 xz=p.xz-wind;float regional=textureLod(weather,xz/32000.,0.).r;
    vec2 distort=(textureLod(turbulence,xz/3100.,0.).rg-.5)*95.;
    vec3 q=vec3(xz.x+distort.x,p.y*2.7,xz.y+distort.y)/6700.;
    float far=smoothstep(4000.,14000.,length(p-origin));
    float coarse=mix(textureLod(shape,q,0.).r,textureLod(farShape,q,0.).r,far),erosion=mix((1.-textureLod(detail,q*6.,0.).r)*.16,.04,far);
    float threshold=.99-coverage*.40+(.35-regional)*.26;
    float coverageMask=smoothstep(.42,.63,regional+coverage*.62);
    return smoothstep(threshold,threshold+.10,coarse-erosion)*profile*coverageMask;
   }
   void main(){
    vec3 d=direction(vUv);gl_FragColor=vec4(0.);
    if(d.y<=.005||coverage<=.025)return;
    float entry=max(0.,1050.-origin.y)/max(d.y,.008),end=min(22000.,(1050.+thickness-origin.y)/max(d.y,.008));
    float stride=max(0.,end-entry)/float(${steps}),tr=1.,phase=.60+.70*pow(max(0.,dot(d,sun)),10.);
    vec3 radiance=vec3(0.);float jitter=.25+.5*textureLod(turbulence,vUv*16.,0.).r;
    for(int i=0;i<${steps};i++){
     vec3 p=origin+d*(entry+stride*(float(i)+jitter));float rho=density(p);
     if(rho>.012){
      float shadow=exp(-density(p+sun*330.)*.95-density(p+sun*850.)*1.1);
      float a=1.-exp(-rho*stride*extinction);
      vec3 light=ambient*(.65+rho*.35)+sunColor*shadow*phase;
      radiance+=light*a*tr;tr*=1.-a;
     }
     if(tr<.015)break;
    }
    float haze=smoothstep(.025,.20,d.y);gl_FragColor=vec4(radiance*haze,(1.-tr)*haze);
   }`});
 }
 const quad=node?new QuadMesh(material):new FullScreenQuad(material);
 return {uniforms:u,render(){quad.render(renderer);},dispose(){material.dispose();if(!node)quad.dispose();}};
}

// Both the sky dome and the reflection capture sample the exact same radiance.
export function skyComposition(renderer,placeholder,cirrus){
 const node=renderer.isWebGPURenderer===true,holder=node?uniform:value=>({value});
 const tex=node?uniformTexture:value=>({value});
 const u={baseA:tex(placeholder),baseB:tex(placeholder),cloudA:tex(placeholder),cloudB:tex(placeholder),cirrus:tex(cirrus),
  photoMix:holder(1),cloudMix:holder(1),photoBrightness:holder(1),rotationA:holder(0),rotationB:holder(0),origin:holder(new T.Vector3()),wind:holder(new T.Vector2()),
  cirrusAmount:holder(0),cloudAmount:holder(0),lightning:holder(0),hazeAmount:holder(0),hazeColor:holder(new T.Color()),cloudTint:holder(new T.Color()),sun:holder(new T.Vector3()),sunGlow:holder(new T.Color())};
 const materialFor=fullscreen=>{
  const setup=fullscreen?options:{...options,side:T.BackSide,depthTest:true};
  if(node){
   const m=new MeshBasicNodeMaterial(setup);
   m.fragmentNode=Fn(()=>{
    const d=(fullscreen?direction(uv()):normalize(varying(positionLocal))).toVar(),v=skyUV(d).toVar();
    const skyA=u.baseA.sample(v.add(vec2(u.rotationA,0))).rgb,skyB=u.baseB.sample(v.add(vec2(u.rotationB,0))).rgb;
    const base=mix(skyA,skyB,u.photoMix).mul(u.photoBrightness).toVar();
    const h=d.y.max(0),airMass=h.max(.015).add(.12).reciprocal(),haze=airMass.mul(u.hazeAmount).mul(-.19).exp().oneMinus();
    const mu=d.dot(u.sun).clamp(-1,1),rayleigh=mu.mul(mu).add(1).mul(.75);
    const mie=float(1-.76*.76).div(float(1+.76*.76).sub(mu.mul(1.52)).pow(1.5));
    base.assign(mix(base,u.hazeColor,haze));
    base.addAssign(u.sunGlow.mul(rayleigh.mul(.02).add(mie.mul(.04))).mul(haze.oneMinus()));
    const coord=d.xz.mul(7000).div(d.y.max(.10)).add(u.origin.xz).sub(u.wind.mul(1.35)).div(23000);
    const upper=u.cirrus.sample(coord).toVar();
    const mask=upper.a.mul(smoothstep(.08,.3,h)).mul(u.cirrusAmount);
    base.assign(mix(base,upper.rgb.mul(u.cloudTint),mask));
    const clouds=mix(u.cloudA.sample(v),u.cloudB.sample(v),u.cloudMix).toVar();
    const flash=vec3(.28,.35,.49).mul(u.lightning).mul(float(.35).add(clouds.a.mul(.65)));
    return vec4(base.mul(float(1).sub(clouds.a.mul(u.cloudAmount))).add(clouds.rgb.mul(u.cloudAmount)).add(flash),1);
   })();return m;
  }
  const fragment=`uniform sampler2D baseA,baseB,cloudA,cloudB,cirrus;
   uniform float photoMix,cloudMix,photoBrightness,rotationA,rotationB,cirrusAmount,cloudAmount,hazeAmount,lightning;
   uniform vec3 origin,hazeColor,cloudTint,sun,sunGlow;uniform vec2 wind;
   ${fullscreen?'varying vec2 vUv;'+directionGLSL:'varying vec3 ray;'} ${uvGLSL}
   void main(){vec3 d=${fullscreen?'direction(vUv)':'normalize(ray)'};vec2 v=skyUV(d);
    vec3 base=mix(texture2D(baseA,v+vec2(rotationA,0.)).rgb,texture2D(baseB,v+vec2(rotationB,0.)).rgb,photoMix)*photoBrightness;
    float h=max(d.y,0.),haze=1.-exp(-hazeAmount*.19/(max(h,.015)+.12));
    float mu=clamp(dot(d,sun),-1.,1.),rayleigh=.75*(1.+mu*mu),mie=(1.-.76*.76)/pow(1.+.76*.76-1.52*mu,1.5);
    base=mix(base,hazeColor,haze)+sunGlow*(rayleigh*.02+mie*.04)*(1.-haze);
    vec2 coord=(d.xz*7000./max(d.y,.10)+origin.xz-wind*1.35)/23000.;
    vec4 upper=texture2D(cirrus,coord);base=mix(base,upper.rgb*cloudTint,upper.a*smoothstep(.08,.3,h)*cirrusAmount);
    vec4 clouds=mix(texture2D(cloudA,v),texture2D(cloudB,v),cloudMix);
    gl_FragColor=vec4(base*(1.-clouds.a*cloudAmount)+clouds.rgb*cloudAmount+vec3(.28,.35,.49)*lightning*(.35+.65*clouds.a),1.);
   }`;
  return new T.ShaderMaterial({...setup,uniforms:u,vertexShader:fullscreen?quadVertex:skyVertex,fragmentShader:fragment});
 };
 const material=materialFor(false),probeMaterial=materialFor(true);
 const quad=node?new QuadMesh(probeMaterial):new FullScreenQuad(probeMaterial);
 return {uniforms:u,material,renderProbe(){quad.render(renderer);},dispose(){material.dispose();probeMaterial.dispose();if(!node)quad.dispose();}};
}
