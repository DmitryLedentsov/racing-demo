import * as T from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,If,attribute,varying,uniform,uniformTexture,vec2,vec3,vec4,uv,screenUV,viewportSize,mix,smoothstep,sqrt,max,abs,dot,refract,reflect,Discard} from 'three/tsl';
import {WATER_IOR,WATER_F0} from './lens-optics.js';

// A narrow water ribbon represents the shutter-integrated silhouette of a
// falling droplet. Its normal is the refracting cross-section of the drop.
// The framebuffer copy is shared by every visible rain ribbon in the frame.
export function createPrecipitationMaterial(atlas,nodeMaterials,photo=false){
 const placeholder=new T.DataTexture(new Uint8Array([0,0,0,255]),1,1);placeholder.needsUpdate=true;
 const sky=new T.Vector3(.36,.42,.51),viewport=new T.Vector2(1,1);
 if(nodeMaterials){
  const matte=uniform(photo),hasScene=uniform(false),skyTint=uniform(sky),sceneColor=uniformTexture(placeholder),photoMap=uniformTexture(atlas);
  const material=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,depthTest:true,side:T.DoubleSide,toneMapped:false,fog:false});
  material.fragmentNode=Fn(()=>{
   const q=uv(),data=varying(attribute('particleData','vec3')),opacity=data.x,light=data.y,near=data.z;
   const result=vec3(0).toVar(),alpha=opacity.toVar();
   If(matte,()=>{
    const tex=photoMap.sample(q);alpha.mulAssign(tex.a);result.assign(skyTint.mul(.58).add(vec3(light.mul(.76))).mul(tex.r));
   }).Else(()=>{
    const x=q.x.mul(2).sub(1),taper=smoothstep(0,.12,q.y).mul(smoothstep(.82,1,q.y).oneMinus());
    const edge=smoothstep(.77,1,abs(x)).oneMinus(),nx=x.mul(.87),ny=q.y.mul(.19).sub(.095);
    const n=vec3(nx,ny,sqrt(max(.002,nx.mul(nx).add(ny.mul(ny)).oneMinus()))),ray=vec3(0,0,-1);
    const f=n.z.oneMinus().pow(5).mul(1-WATER_F0).add(WATER_F0);
    result.assign(skyTint.mul(.58).add(vec3(light.mul(.32))));
    If(hasScene.and(near.greaterThan(.001)),()=>{
     const transmitted=refract(ray,n,1/WATER_IOR),reflected=reflect(ray,n);
     const bend=near.mul(4.5).add(1.3),offset=transmitted.xy.mul(vec2(1,-1)).mul(bend).div(viewportSize);
     const bg=sceneColor.sample(screenUV.add(offset).clamp(.001,.999)).rgb;
     const env=sceneColor.sample(screenUV.add(reflected.xy.mul(vec2(1,-1)).mul(bend).div(viewportSize)).clamp(.001,.999)).rgb;
     result.assign(mix(bg.mul(.96),mix(env,skyTint,.35),f).add(skyTint.mul(.09)).add(vec3(light.mul(.12))));
    });
    alpha.mulAssign(taper.mul(edge));
   });
   Discard(alpha.lessThan(.004));return vec4(result,alpha);
  })();
  material.uniforms={matte,hasScene,skyTint,sceneColor};
  material.userData.setSceneColor=map=>{sceneColor.value=map??placeholder;hasScene.value=!!map;};
  material.userData.disposePlaceholder=()=>placeholder.dispose();return material;
 }
 const material=new T.ShaderMaterial({transparent:true,depthWrite:false,depthTest:true,side:T.DoubleSide,toneMapped:false,fog:false,
  uniforms:{matte:{value:photo},hasScene:{value:false},skyTint:{value:sky},sceneColor:{value:placeholder},photoMap:{value:atlas},viewport:{value:viewport}},
  vertexShader:`attribute vec3 particleData;varying vec3 vParticle;varying vec2 vUv;void main(){vUv=uv;vParticle=particleData;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform sampler2D photoMap,sceneColor;uniform bool matte,hasScene;uniform vec3 skyTint;uniform vec2 viewport;varying vec3 vParticle;varying vec2 vUv;
  void main(){float a=vParticle.x,light=vParticle.y,nearDrop=vParticle.z;vec3 col;
   if(matte){vec4 tex=texture2D(photoMap,vUv);a*=tex.a;col=(skyTint*.58+vec3(light*.76))*tex.r;}
   else{float x=vUv.x*2.-1.,taper=smoothstep(0.,.12,vUv.y)*(1.-smoothstep(.82,1.,vUv.y));float edge=1.-smoothstep(.77,1.,abs(x));
    vec2 xy=vec2(.87*x,.19*vUv.y-.095);vec3 n=vec3(xy,sqrt(max(.002,1.-dot(xy,xy)))),ray=vec3(0.,0.,-1.);
    float f=${WATER_F0}+(1.-${WATER_F0})*pow(1.-n.z,5.);col=skyTint*.58+vec3(light*.32);
    if(hasScene&&nearDrop>.001){vec2 screen=gl_FragCoord.xy/viewport;float bend=1.3+4.5*nearDrop;
     vec3 transmitted=refract(ray,n,${1/WATER_IOR}),reflected=reflect(ray,n);
     vec3 bg=texture2D(sceneColor,clamp(screen+transmitted.xy*bend/viewport,.001,.999)).rgb;
     vec3 env=texture2D(sceneColor,clamp(screen+reflected.xy*bend/viewport,.001,.999)).rgb;
     col=mix(bg*.96,mix(env,skyTint,.35),f)+skyTint*.09+vec3(light*.12);
    }a*=taper*edge;
   }if(a<.004)discard;gl_FragColor=vec4(col,a);
  }`});
 material.userData.setSceneColor=(map,w,h)=>{material.uniforms.sceneColor.value=map??placeholder;material.uniforms.hasScene.value=!!map;if(map)viewport.set(w,h);};
 material.userData.disposePlaceholder=()=>placeholder.dispose();return material;
}
