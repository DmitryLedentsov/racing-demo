import {localLighting} from './lighting-nodes.js';
import {MeshLambertNodeMaterial,MeshStandardNodeMaterial,PhongLightingModel} from 'three/webgpu';
import {BRDF_Lambert,diffuseColor,normalView,positionViewDirection,screenCoordinate,screenSize,vec2,mix,step} from 'three/tsl';

// screenCoordinate uses a top-left origin; the original GLSL Bayer pattern
// uses the bottom-left framebuffer origin (including offscreen targets).
function bayer2(p){return p.x.mul(2).add(p.y.mul(3)).sub(p.x.mul(p.y).mul(4));}
function bayer4(){
 const p=vec2(screenCoordinate.x,screenSize.y.sub(screenCoordinate.y)).floor().mod(4);
 return bayer2(p.mod(2)).mul(4).add(bayer2(p.mul(.5).floor())).add(.5).div(16);
}
class RetroLambertLighting extends PhongLightingModel {
 constructor(strength){super(false);this.strength=strength;}
 direct({lightDirection,lightColor,reflectedLight}){
  const nl=normalView.dot(lightDirection).clamp();
  const nv=normalView.dot(positionViewDirection).clamp();
  const irradiance=lightColor.mul(nl);
  const factor=mix(1,step(bayer4(),nl).mul(.7).add(.65),this.strength);
  reflectedLight.directDiffuse.addAssign(irradiance.mul(factor).mul(BRDF_Lambert({diffuseColor:diffuseColor.rgb})));
  reflectedLight.directDiffuse.addAssign(irradiance.mul(.0064).div(nl.add(nv).max(.08)));
 }
}
export class RetroLambertNodeMaterial extends MeshLambertNodeMaterial {
 constructor(parameters={},strength=.17){super(parameters);this.retroStrength=strength;}
 setupLightingModel(builder){return localLighting(this.defines?.NS_CLEAN?super.setupLightingModel(builder):new RetroLambertLighting(this.retroStrength));}
 customProgramCacheKey(){return super.customProgramCacheKey()+'|retro-lambert:'+(this.defines?.NS_CLEAN?'clean':this.retroStrength);}
}
// r188 physical GLSL no longer contains the needle used by pixelMaterial.
// Do not introduce a new diffuse quantization effect in the node PBR path.
class WorldStandard extends MeshStandardNodeMaterial {
 setupLightingModel(builder){return localLighting(super.setupLightingModel(builder));}
}
export function retroStandardNodeMaterial(parameters={}){return new WorldStandard(parameters);}
