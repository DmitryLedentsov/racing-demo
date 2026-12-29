import {bloomNodeFilters} from './postprocess-materials.js?v=vfx1';
import * as T from 'three';
import {QuadMesh} from 'three/webgpu';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

const scales=[2,4,8,16,4];
function filter(fragmentShader,uniforms){
 return new T.ShaderMaterial({
  uniforms,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:'varying vec2 vUv;\n'+fragmentShader
 });
}

// Extract at half resolution, then build a small blur pyramid. Mix the
// filtered levels at quarter resolution, before OutputPass applies ACES.
export class RoadBloom extends Pass{
 constructor(output,hdr,nodeMaterials=false){
  super();
  this.needsSwap=false;
  this.strength=.25;
  const Target=nodeMaterials?T.RenderTarget:T.WebGLRenderTarget;
  this.targets=scales.map(()=>new Target(1,1,{
   type:hdr?T.HalfFloatType:T.UnsignedByteType,depthBuffer:false
  }));
  const [,near,mid,far]=this.targets;
  this.extract=filter(`
   uniform sampler2D source,vehicleAO;
   uniform bool useAO;
   void main(){
    vec3 c=texture2D(source,vUv).rgb;
    if(useAO)c*=texture2D(vehicleAO,vUv).r;
    gl_FragColor=vec4(c*smoothstep(.90,.91,luminance(c)),1.);
   }`,{source:{value:null},vehicleAO:{value:null},useAO:{value:false}});
  this.down=filter(`
   uniform sampler2D source;
   uniform vec2 stepUV;
   void main(){
    vec2 d=stepUV,e=vec2(d.x,-d.y);
    vec3 c=4.*texture2D(source,vUv).rgb;
    c+=texture2D(source,vUv+d).rgb+texture2D(source,vUv-d).rgb;
    c+=texture2D(source,vUv+e).rgb+texture2D(source,vUv-e).rgb;
    gl_FragColor=vec4(c*.125,1.);
   }`,{source:{value:null},stepUV:{value:new T.Vector2()}});
  this.mix=filter(`
   uniform sampler2D smallBlur,mediumBlur,wideBlur;
   vec3 blur(sampler2D tex,float radius){
    vec2 d=radius/vec2(textureSize(tex,0)),e=vec2(d.x,-d.y);
    return .25*(texture2D(tex,vUv+d).rgb+texture2D(tex,vUv-d).rgb+
                texture2D(tex,vUv+e).rgb+texture2D(tex,vUv-e).rgb);
   }
   void main(){
    gl_FragColor=vec4(.34*blur(smallBlur,.5)+.26*blur(mediumBlur,.85)+.40*blur(wideBlur,1.35),1.);
   }`,{smallBlur:{value:near.texture},mediumBlur:{value:mid.texture},wideBlur:{value:far.texture}});
  if(nodeMaterials){
   for(const m of [this.extract,this.down,this.mix])m.dispose();
   Object.assign(this,bloomNodeFilters(near.texture,mid.texture,far.texture));
  }
  this.quad=nodeMaterials?new QuadMesh(this.extract):new FullScreenQuad(this.extract);
  this.amount={value:0};
  this.glow={value:null};
  if(nodeMaterials){
   this.amount=output.uniforms.glowAmount;
   this.glow=output.uniforms.roadGlow;
  }else{
  Object.assign(output.uniforms,{roadGlow:this.glow,glowAmount:this.amount});
  output.material.fragmentShader=output.material.fragmentShader
   .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse,roadGlow; uniform float glowAmount;')
   .replace('gl_FragColor = texture2D( tDiffuse, vUv );','$&\nif(glowAmount>0.) gl_FragColor.rgb+=glowAmount*texture2D(roadGlow,vUv).rgb;');
  }
  this.nodeMaterials=nodeMaterials;
  this.packed=false;
  this.configure(hdr,hdr);
 }
 configure(enabled,hdr){
  this.enabled=enabled;
  this.amount.value=0;
  this.glow.value=enabled||this.nodeMaterials?this.targets[4].texture:null;
  this.hdr=hdr;
  const type=this.nodeMaterials&&this.packed?T.UnsignedInt101111Type:hdr?T.HalfFloatType:T.UnsignedByteType;
  for(const target of this.targets){
   if(!enabled||target.texture.type!==type)target.dispose();
   target.texture.type=type;
  }
 }
 setPacked(enabled){
  if(this.packed===enabled)return;
  this.packed=enabled;
  for(const target of this.targets){
   target.dispose();target.texture.format=enabled?(T.RGBFormat??T.RGBAFormat):T.RGBAFormat;
   if(this.nodeMaterials)target.texture.type=enabled?T.UnsignedInt101111Type:this.hdr?T.HalfFloatType:T.UnsignedByteType;
   else target.texture.internalFormat=enabled?'R11F_G11F_B10F':null;
  }
 }
 setSize(w,h){
  this.targets.forEach((target,i)=>{
   const scale=scales[i];
   target.setSize(Math.ceil(w/scale),Math.ceil(h/scale));
  });
 }
 render(renderer,write,read,ao=null){
  this.extract.uniforms.vehicleAO.value=ao??(this.nodeMaterials?read.texture:null);
  this.extract.uniforms.useAO.value=!!ao;
  this.extract.uniforms.source.value=read.texture;
  for(let i=0;i<this.targets.length;i++){
   if(i>0&&i<4){
    const src=this.targets[i-1];
    this.down.uniforms.source.value=src.texture;
    this.down.uniforms.stepUV.value.set(1/src.width,1/src.height);
   }
   this.quad.material=i===0?this.extract:i===4?this.mix:this.down;
   renderer.setRenderTarget(this.targets[i]);
   this.quad.render(renderer);
  }
  this.amount.value=3*this.strength;
 }
 dispose(){
  for(const obj of [...this.targets,this.extract,this.down,this.mix])obj.dispose();
  if(!this.nodeMaterials)this.quad.dispose();
 }
}
