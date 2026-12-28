import * as T from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {attribute,uv,texture,vec2,vec3,vec4,mix,sin,smoothstep,reference,positionWorld,cameraPosition,normalMap,max} from 'three/tsl';

// Four repeatable layers. The normal data stores tangent-space R,G and
// roughness in B; texture colour space is deliberately linear for these maps.
const scales=[.29,.34,.97,1.08];
export function createForestTerrain(tex,weather,nodeMaterials,mobile=false){
 if(nodeMaterials)return nodeTerrain(tex,weather,mobile);
 const m=new T.MeshStandardMaterial({map:tex.gravel,normalMap:tex.gravel_nr,roughness:.92,metalness:0});
 m.name='Northwood terrain PBR';
 m.onBeforeCompile=s=>{
  const u=s.uniforms;
  for(const name of ['gravel','mud','ground','verge']){
   u['forest_'+name]={value:tex[name]};u['forest_'+name+'_nr']={value:tex[name+'_nr']};
  }
  u.forestCover={get value(){return weather.cover;}};
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 surfaceBlend; attribute float forestShade; varying vec3 fBlend; varying vec3 fWorld; varying float fShade;')
   .replace('#include <begin_vertex>','#include <begin_vertex>\nfBlend=surfaceBlend; fShade=forestShade; fWorld=(modelMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
  varying vec3 fBlend; varying vec3 fWorld; varying float fShade; uniform float forestCover;
  uniform sampler2D forest_gravel,forest_mud,forest_ground,forest_verge;
  uniform sampler2D forest_gravel_nr,forest_mud_nr,forest_ground_nr,forest_verge_nr;`)
  .replace('#include <map_fragment>',`
   vec2 fUV=vMapUv;
   vec2 fDx=dFdx(fUV),fDy=dFdy(fUV);
   vec4 fColor=vec4(0.);vec3 fData=vec3(0.);
   float fRoad=clamp(fBlend.r,0.,1.), fMud=clamp(fBlend.g,0.,1.), fBank=clamp(fBlend.b,0.,1.);
   // Sample only contributing surfaces; explicit gradients across mixed pixels.
   if(fRoad>0.){
    vec4 a=textureGrad(forest_gravel,fUV*.29,fDx*.29,fDy*.29);
    vec4 b=textureGrad(forest_mud,fUV*.34,fDx*.34,fDy*.34);
    vec3 an=textureGrad(forest_gravel_nr,fUV*.29,fDx*.29,fDy*.29).rgb;
    vec3 bn=textureGrad(forest_mud_nr,fUV*.34,fDx*.34,fDy*.34).rgb;
    vec4 stone=textureGrad(forest_verge,fUV*1.08,fDx*1.08,fDy*1.08);
    vec3 stoneN=textureGrad(forest_verge_nr,fUV*1.08,fDx*1.08,fDy*1.08).rgb;
    float grit=.24+.28*(1.-fMud);
    fColor+=mix(mix(a,stone,grit),b,fMud*.78)*fRoad;
    fData+=mix(mix(an,stoneN,grit),bn,fMud*.78)*fRoad;
   }
   if(fRoad<1.){
    vec4 a=textureGrad(forest_ground,fUV*.97,fDx*.97,fDy*.97);
    vec4 b=textureGrad(forest_verge,fUV*1.08,fDx*1.08,fDy*1.08);
    vec3 an=textureGrad(forest_ground_nr,fUV*.97,fDx*.97,fDy*.97).rgb;
    vec3 bn=textureGrad(forest_verge_nr,fUV*1.08,fDx*1.08,fDy*1.08).rgb;
    fColor+=mix(a,b,fBank)*(1.-fRoad);fData+=mix(an,bn,fBank)*(1.-fRoad);
   }
   // The terrain texture was photographed brown. Neutralise the saturated
   // orange cast and give the gravel/forest a cool, rain-soaked palette.
   // Actual photo texture, reused at a finer scale for small aggregate.
   // Fade with distance to avoid sparkle and unnecessary far sampling.
   float fNear=1.-smoothstep(20.,72.,length(cameraPosition-fWorld));
   if(fNear>.001){
    vec3 chips=textureGrad(forest_verge,fUV*3.1,fDx*3.1,fDy*3.1).rgb;
    float detail=dot(chips,vec3(.2126,.7152,.0722));
    fColor.rgb*=mix(1.,.55+detail*2.15,fNear*(.43+.23*fRoad));
    ${mobile?"":"vec2 chipsN=textureGrad(forest_verge_nr,fUV*3.1,fDx*3.1,fDy*3.1).rg; fData.rg=mix(fData.rg,clamp(fData.rg+(chipsN-.5)*.62,0.,1.),fNear*.62);"}
   }
   float lum=dot(fColor.rgb,vec3(.2126,.7152,.0722));
   vec3 tint=mix(vec3(.79,.88,.74),vec3(.96,1.01,1.04),fRoad);
   float macro=.87+.13*sin(fWorld.x*.17+fWorld.z*.12)*sin(fWorld.z*.15-fWorld.x*.11);
   fColor.rgb=mix(vec3(lum),fColor.rgb,.77)*tint*macro*mix(1.,fShade,.88);
   float wet=max(forestCover,0.);
   float basin=sin(.91*fWorld.x+.38*fWorld.z)+sin(.61*fWorld.z-.47*fWorld.x)+.38*sin(2.07*fWorld.x-.82*fWorld.z);
   float shore=.10*sin(fWorld.x*9.1+fWorld.z*2.7)*sin(fWorld.z*7.9-fWorld.x*3.1)+.055*sin(fWorld.x*17.+fWorld.z*13.);
   float fPool=smoothstep(-.02,.52,basin-1.86+wet*.93+shore)*fRoad*step(.01,wet);
   float fGrazing=1.-abs(normalize(cameraPosition-fWorld).y);
   fColor.rgb*=1.-.28*wet;
   vec3 fReflection=vec3(.084,.115,.124)*(.30+.70*pow(fGrazing,3.))*mix(.65,1.,fShade);
   fColor.rgb=mix(fColor.rgb,fReflection,fPool*.56);
   if(forestCover<0.)fColor.rgb=mix(fColor.rgb,vec3(.76,.83,.88)*(.75+lum*.25),sqrt(-forestCover)*.93);
   diffuseColor*=fColor;
  `)
  .replace('#include <roughnessmap_fragment>',`float roughnessFactor=mix(clamp(fData.b*(1.-.33*wet),.35,1.),.29,fPool);`)
  .replace('#include <normal_fragment_maps>',`
   vec2 fN=(fData.rg*2.-1.)*(1.08-.84*fPool);
   vec3 fMapN=vec3(fN,sqrt(max(.002,1.-dot(fN,fN))));
   normal=normalize(tbn*fMapN);
  `);
 };
 m.customProgramCacheKey=()=> 'northwood-pbr-v2-'+(mobile?'mobile':'pc');
 return m;
}
function nodeTerrain(tex,weather,mobile){
 const m=new MeshStandardNodeMaterial({roughness:.92,metalness:0});m.name='Northwood terrain PBR (TSL)';
 const blend=attribute('surfaceBlend','vec3'),p=uv(),{x,z}=positionWorld;
 const sample=(name,i)=>texture(tex[name],p.mul(scales[i]));
 const weights=(a,b,c,d)=>mix(mix(c,d,blend.b),mix(mix(a,d,blend.g.oneMinus().mul(.28).add(.24)),b,blend.g.mul(.78)),blend.r);
 const blendColor=weights(sample('gravel',0),sample('mud',1),sample('ground',2),sample('verge',3)).rgb;
 const shade=attribute('forestShade','float'),near=smoothstep(20,72,cameraPosition.sub(positionWorld).length()).oneMinus();
 const chips=texture(tex.verge,p.mul(3.1)).rgb.dot(vec3(.2126,.7152,.0722));
 const color=blendColor.mul(mix(1,chips.mul(2.15).add(.55),near.mul(blend.r.mul(.23).add(.43))));
 const data=weights(sample('gravel_nr',0),sample('mud_nr',1),sample('ground_nr',2),sample('verge_nr',3)).rgb;
 const cover=reference('cover','float',weather),wet=cover.max(0);
 const lum=color.dot(vec3(.2126,.7152,.0722));
 const tint=mix(vec3(.79,.88,.74),vec3(.96,1.01,1.04),blend.r);
 const macro=sin(x.mul(.17).add(z.mul(.12))).mul(sin(z.mul(.15).sub(x.mul(.11)))).mul(.13).add(.87);
 const basin=sin(x.mul(.91).add(z.mul(.38))).add(sin(z.mul(.61).sub(x.mul(.47)))).add(sin(x.mul(2.07).sub(z.mul(.82))).mul(.38));
 const shore=sin(x.mul(9.1).add(z.mul(2.7))).mul(sin(z.mul(7.9).sub(x.mul(3.1)))).mul(.10).add(sin(x.mul(17).add(z.mul(13))).mul(.055));
 const pool=smoothstep(-.02,.52,basin.sub(1.86).add(wet.mul(.93)).add(shore)).mul(blend.r).mul(wet.greaterThan(.01).select(1,0));
 const grazing=cameraPosition.sub(positionWorld).normalize().y.abs().oneMinus();
 const reflection=vec3(.084,.115,.124).mul(grazing.pow(3).mul(.70).add(.30)).mul(mix(.65,1,shade));
 const base=mix(vec3(lum),color,.77).mul(tint).mul(macro).mul(mix(1,shade,.88)).mul(wet.mul(-.28).add(1));
 const rainy=mix(base,reflection,pool.mul(.56));
 m.colorNode=vec4(mix(rainy,vec3(.76,.83,.88).mul(lum.mul(.25).add(.75)),cover.negate().max(0).sqrt().mul(.93)),1);
 m.roughnessNode=mix(data.b.mul(wet.mul(-.33).add(1)).clamp(.35,1),.29,pool);
 const rg=mobile?data.rg:mix(data.rg,data.rg.add(texture(tex.verge_nr,p.mul(3.1)).rg.sub(.5).mul(.62)).clamp(0,1),near.mul(.62));
 const n=rg.mul(2).sub(1).mul(pool.mul(-.84).add(1.08));
 m.normalNode=normalMap(vec3(n.mul(.5).add(.5),max(.002,n.dot(n).oneMinus()).sqrt().mul(.5).add(.5)),vec2(1));
 return m;
}
export function createForestSky(scene){
 const g=new T.SphereGeometry(720,64,32),p=g.attributes.position,colors=[];
 const horizon=new T.Color(0xa6babc),zenith=new T.Color(0x829aa5),dark=new T.Color(0x859b9a),c=new T.Color();
 for(let i=0;i<p.count;i++){
  const h=p.getY(i)/720,az=Math.atan2(p.getZ(i),p.getX(i));
  c.copy(horizon).lerp(zenith,T.MathUtils.smoothstep(h,0,.92));
  const cloud=.94+.06*Math.sin(az*5+h*8)*Math.cos(az*3-h*19);
  c.multiplyScalar(cloud);if(h<0)c.lerp(dark,T.MathUtils.smoothstep(-h,0,.25));colors.push(c.r,c.g,c.b);
 }
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide,depthWrite:false,fog:false,toneMapped:false});
 const mesh=new T.Mesh(g,mat);mesh.frustumCulled=false;mesh.renderOrder=100;scene.add(mesh);
 return {mesh,prepareSky(){},probeSky:{value:false}};
}
