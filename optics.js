import {opticsNodeMaterial} from './postprocess-materials.js?v=gpu2';
import * as T from 'three';
import {QuadMesh} from 'three/webgpu';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
// Adapted from space-demo/src/optics.js: true depth, bilateral blur, grade
// in linear space before bloom and the final PSX display pass.
export const LOOKS=[
 {name:'PSX',blur:0,radius:0,grade:0,fog:1,bloom:.25,exposure:1.13,gradeTint:[1,1,1],haze:0},
 {name:'PSX + Diorama',blur:.72,radius:4.8,grade:.36,fog:.94,bloom:.30,exposure:1.15,gradeTint:[1.10,1.035,.91],haze:0,miniature:true},
 {name:'PSX + Macro',blur:.88,radius:7.0,grade:.55,fog:.84,bloom:.34,exposure:1.12,gradeTint:[1.07,1.015,.91],haze:0,miniature:true},
 {name:'PSX + Twilight',blur:.54,radius:3.8,grade:.60,fog:1.62,bloom:.43,exposure:.99,gradeTint:[.91,.96,1.14],haze:.15}
];
const vertex='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const fragment=`
 varying vec2 vUv;uniform sampler2D beauty,depthMap;uniform vec2 pixel;
 uniform float nearPlane,farPlane,focus,amount,radius,grade,miniature,haze;uniform vec3 gradeTint;
 float zAt(vec2 uv){float d=texture2D(depthMap,uv).r;return nearPlane*farPlane/max(.00001,farPlane-d*(farPlane-nearPlane));}
 float coc(float z){
  if(z>farPlane*.40)return 0.;
  // Keep the entire length of the car sharp, including its rear bumper.
  float nearBlur=1.-smoothstep(max(.25,focus*.22),max(.5,focus-3.4),z);
  float farBlur=smoothstep(focus+3.0,focus*1.95+4.,z);
  if(miniature>.5){float farReturn=1.-smoothstep(max(28.,focus*2.8),max(70.,focus*5.4),z);farBlur*=farReturn;}
  return max(nearBlur,farBlur)*amount;
 }
 void tap(vec2 offset,float z,float b,inout vec3 sum,inout float total){
  vec2 uv=clamp(vUv+offset,pixel*.5,vec2(1.)-pixel*.5);float sz=zAt(uv);
  float similar=1.-smoothstep(max(.25,z*.045),max(1.,z*.17),abs(sz-z));
  float w=similar*smoothstep(0.,max(.001,b*.6),coc(sz));sum+=texture2D(beauty,uv).rgb*w;total+=w;
 }
 void main(){float z=zAt(vUv),b=coc(z);vec3 sharp=texture2D(beauty,vUv).rgb,col=sharp;
  if(b>.005){vec2 r=pixel*radius*sqrt(b);vec3 sum=sharp;float total=1.;
   tap(r*vec2(1.,0.),z,b,sum,total);tap(r*vec2(-1.,0.),z,b,sum,total);tap(r*vec2(0.,1.),z,b,sum,total);tap(r*vec2(0.,-1.),z,b,sum,total);
   tap(r*vec2(.707,.707),z,b,sum,total);tap(r*vec2(-.707,.707),z,b,sum,total);tap(r*vec2(.707,-.707),z,b,sum,total);tap(r*vec2(-.707,-.707),z,b,sum,total);
   col=mix(sharp,sum/total,b*.9);
  }
  float lum=dot(col,vec3(.2126,.7152,.0722));col=mix(col,mix(vec3(lum),col,1.10)*gradeTint,grade);
  // Twilight ground haze only; do not blur or wash out the night sky.
  float distanceHaze=smoothstep(12.,85.,z)*(1.-smoothstep(180.,340.,z))*haze;
  col=mix(col,vec3(.048,.060,.094),distanceHaze);
  gl_FragColor=vec4(max(col,vec3(0.)),1.);
 }`;
export class RoadOptics extends Pass{
 constructor(renderer,scene,camera,nodeMaterials=false){super();this.scene=scene;this.camera=camera;this.look=LOOKS[0];this.focus=9;this.focusReady=false;
  this.nodeMaterials=nodeMaterials;
  const Target=nodeMaterials?T.RenderTarget:T.WebGLRenderTarget;
  this.beauty=new Target(1,1,{type:(nodeMaterials||renderer.extensions.has('EXT_color_buffer_float'))?T.HalfFloatType:T.UnsignedByteType,minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:true});
  this.beauty.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);this.beauty.depthTexture.minFilter=this.beauty.depthTexture.magFilter=T.NearestFilter;
  this.invalidate=()=>{this.checked=false;};
  this.canvas=renderer.domElement;this.canvas.addEventListener('webglcontextrestored',this.invalidate);
  this.u={beauty:{value:this.beauty.texture},depthMap:{value:this.beauty.depthTexture},pixel:{value:new T.Vector2(1,1)},nearPlane:{value:camera.near},farPlane:{value:camera.far},focus:{value:9},amount:{value:0},radius:{value:0},grade:{value:0},miniature:{value:0},gradeTint:{value:new T.Vector3(1,1,1)},haze:{value:0}};
  this.material=new T.ShaderMaterial({uniforms:this.u,vertexShader:vertex,fragmentShader:fragment,depthTest:false,depthWrite:false,toneMapped:false});if(nodeMaterials){this.material.dispose();this.material=opticsNodeMaterial(this.u);this.u=this.material.uniforms;}this.quad=nodeMaterials?new QuadMesh(this.material):new FullScreenQuad(this.material);
 }
 setSize(w,h){w=Math.max(1,Math.floor(w));h=Math.max(1,Math.floor(h));if(this.beauty.width!==w||this.beauty.height!==h)this.checked=false;this.beauty.setSize(w,h);this.u.pixel.value.set(1/w,1/h);}
 setFocus(point,dt){this.camera.updateMatrixWorld();const view=point.clone().applyMatrix4(this.camera.matrixWorldInverse),distance=Math.max(2,-view.z);this.focus=this.focusReady?T.MathUtils.lerp(this.focus,distance,1-Math.exp(-dt*5)):distance;this.focusReady=true;}
 render(renderer,writeBuffer,source=this.beauty){
  const l=this.look,u=this.u;
  u.beauty.value=source.texture;u.depthMap.value=source.depthTexture;
  // Checking status can force a synchronous GPU round trip.
  if(source===this.beauty&&!this.checked&&!this.nodeMaterials){
   renderer.setRenderTarget(source);
   const gl=renderer.getContext();
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Optics depth framebuffer incomplete');
   this.checked=true;
  }
  // SceneAA has already populated both attachments, including mixed modes.
  u.focus.value=this.focus;u.amount.value=l.blur;u.radius.value=l.radius;u.grade.value=l.grade;u.miniature.value=l.miniature?1:0;u.gradeTint.value.set(...l.gradeTint);u.haze.value=l.haze;renderer.setRenderTarget(this.renderToScreen?null:writeBuffer);this.quad.render(renderer);}
 dispose(){this.canvas.removeEventListener('webglcontextrestored',this.invalidate);this.beauty.dispose();this.material.dispose();if(!this.nodeMaterials)this.quad.dispose();}
}
