import {Fn,If,vec2,vec3,float,inverseSqrt,normalView,clearcoatNormalView,clearcoat,
 BRDF_GGX,EnvironmentBRDF,clearcoatRoughness,positionViewDirection,
 lightTargetDirection,interleavedGradientNoise,screenCoordinate,screenSize,texture,reference,renderGroup} from 'three/tsl';

// r188 calls direct() once for each light while it builds the material.
// Keep the original BRDF and any special mapped or shadowed light paths.
export function localLighting(model,maskedCoat=false){
 const direct=maskedCoat&&model.clearcoat?atlasLighting(model):model.direct.bind(model);
 model.direct=(data,builder)=>{
  const node=data.lightNode,light=node?.light;
  const facing=direction=>{
   const base=normalView.dot(direction).greaterThan(0);
   return model.clearcoat?base.or(clearcoat.greaterThan(0).and(clearcoatNormalView.dot(direction).greaterThan(0))):base;
  };
  // Leave the directional light unbranched. Its shadow sampling and
  // shared material expressions must also be evaluated on back-facing pixels.
  if(!(light?.isPointLight||light?.isSpotLight)||light.map||light.colorNode||light.castShadow){
   direct(data,builder);
   return;
  }
  const delta=node.getLightVector(builder).toVar(),d2=delta.dot(delta).toVar();
  const range=node.cutoffDistanceNode,decay=node.decayExponentNode;
  let active=node.colorNode.notEqual(vec3(0)).any().and(d2.greaterThan(0))
   .and(range.lessThanEqual(0).or(d2.lessThan(range.mul(range)))).and(facing(delta));
  let along;
  if(light.isSpotLight){
   along=delta.dot(lightTargetDirection(light)).toVar();
   const cos=node.coneCosNode;
   active=active.and(cos.lessThan(0).or(along.greaterThan(0).and(along.mul(along).greaterThan(cos.mul(cos).mul(d2)))));
  }
  If(active,()=>{
   const inv=inverseSqrt(d2).toVar();
   const power=decay.equal(2).select(d2,d2.pow(decay.mul(.5)));
   const attenuation=power.max(.01).reciprocal().toVar();
   If(range.greaterThan(0),()=>{
    const t=d2.div(range.mul(range));
    attenuation.mulAssign(t.mul(t).oneMinus().clamp().pow2());
   });
   if(light.isSpotLight)attenuation.mulAssign(node.getSpotAttenuation(builder,along.mul(inv)));
   direct({...data,lightDirection:delta.mul(inv),lightColor:node.colorNode.mul(attenuation)},builder);
  });
 };
 return model;
}

// The stock paint atlas mixes lacquer and uncoated trim on one mesh.
// Let r188 evaluate its base layer normally, then guard only its two coat
// contributions. The original model still owns all accumulators and finish().
function atlasLighting(model){
 const base=Object.create(model);
 base.clearcoat=false;
 const direct=model.direct,indirectSpecular=model.indirectSpecular;
 const f0=vec3(.04),f90=float(1);
 model.indirectSpecular=builder=>{
  indirectSpecular.call(base,builder);
  If(clearcoat.greaterThan(0),()=>{
   const env=EnvironmentBRDF({dotNV:clearcoatNormalView.dot(positionViewDirection).clamp(),
    specularColor:f0,specularF90:f90,roughness:clearcoatRoughness});
   model.clearcoatSpecularIndirect.addAssign(model.clearcoatRadiance.mul(env));
  });
 };
 return (data,builder)=>{
  direct.call(base,data,builder);
  If(clearcoat.greaterThan(0),()=>{
   const {lightDirection,lightColor}=data;
   const irradiance=clearcoatNormalView.dot(lightDirection).clamp().mul(lightColor);
   const brdf=BRDF_GGX({lightDirection,f0,f90,roughness:clearcoatRoughness,normalView:clearcoatNormalView});
   model.clearcoatSpecularDirect.addAssign(irradiance.mul(brdf));
  });
 };
}

// The car shadow is a directional 2D map. Rotate the five r188 PCF offsets
// together and reflect the Y component for WebGPU's texture coordinates.
export const vehiclePCF=Fn(({depthTexture,shadowCoord,shadow})=>{
 const radius=reference('radius','float',shadow).setGroup(renderGroup);
 const size=reference('mapSize','vec2',shadow).setGroup(renderGroup);
 const coord=vec2(screenCoordinate.x,screenSize.y.sub(screenCoordinate.y));
 const angle=interleavedGradientNoise(coord).mul(2*Math.PI).toVar();
 const c=angle.cos().toVar(),s=angle.sin().toVar();
 const scale=vec2(radius,radius.negate()).div(size).toVar();
 let total=float(0);
 for(let i=0;i<5;i++){
  const a=i*2.399963229728653,r=Math.sqrt((i+.5)/5);
  const x=r*Math.cos(a),y=r*Math.sin(a);
  const offset=vec2(c.mul(x).sub(s.mul(y)),s.mul(x).add(c.mul(y))).mul(scale);
  total=total.add(texture(depthTexture,shadowCoord.xy.add(offset)).compare(shadowCoord.z));
 }
 return total.mul(.2);
});

// Northwood uses the same fixed symmetric filter in WebGL and WebGPU.
export const forestPCF=Fn(({depthTexture,shadowCoord,shadow})=>{
 const radius=reference('radius','float',shadow).setGroup(renderGroup);
 const size=reference('mapSize','vec2',shadow).setGroup(renderGroup);
 const o=vec2(radius).div(size).mul(.72);
 let total=texture(depthTexture,shadowCoord.xy).compare(shadowCoord.z).mul(.36);
 for(const [x,y] of [[1,1],[-1,1],[1,-1],[-1,-1]])total=total.add(texture(depthTexture,shadowCoord.xy.add(o.mul(vec2(x,y)))).compare(shadowCoord.z).mul(.16));
 return total;
});
