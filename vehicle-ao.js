import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
export const AO_SCALE=.25, AO_SAMPLES=32, AO_RADIUS=1;
const vertexShader='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const depthTarget=()=>new T.WebGLRenderTarget(1,1,{depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),minFilter:T.NearestFilter,magFilter:T.NearestFilter});
// Dedicated quarter-resolution depth and receiver buffers; no modification of AA history.
export function createVehicleAO(renderer,scene,camera){
 const full=depthTarget(),receivers=depthTarget(),ao=new T.WebGLRenderTarget(1,1,{depthBuffer:false}),result=new T.WebGLRenderTarget(1,1,{depthBuffer:false,type:T.HalfFloatType});
 const depth=new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide,toneMapped:false});
 const uniforms={depthMap:{value:full.depthTexture},receiverMap:{value:receivers.depthTexture},invProjection:{value:new T.Matrix4()},projection:{value:new T.Matrix4()},gtao:{value:true},pixel:{value:new T.Vector2(1,1)}};
 const material=new T.ShaderMaterial({vertexShader,uniforms,depthTest:false,depthWrite:false,toneMapped:false,fragmentShader:`
 varying vec2 vUv;uniform sampler2D depthMap,receiverMap;uniform mat4 invProjection,projection;uniform bool gtao;uniform vec2 pixel;
 vec3 point(vec2 p,float d){vec4 q=invProjection*vec4(p*2.-1.,d*2.-1.,1.);return q.xyz/q.w;}
 vec3 at(vec2 p){return point(p,texture2D(depthMap,p).r);}
 void main(){float d=texture2D(depthMap,vUv).r,r=texture2D(receiverMap,vUv).r;
 if(r>=.999999||abs(point(vUv,r).z-point(vUv,d).z)>.025){gl_FragColor=vec4(1.,0.,0.,1.);return;}
 vec3 p=point(vUv,d);vec2 texel=pixel;
 vec3 dx=at(vUv+vec2(texel.x,0.))-p,dy=at(vUv+vec2(0.,texel.y))-p;
 vec3 dx2=p-at(vUv-vec2(texel.x,0.)),dy2=p-at(vUv-vec2(0.,texel.y));
 if(abs(dx2.z)<abs(dx.z))dx=dx2;if(abs(dy2.z)<abs(dy.z))dy=dy2;
 vec3 n=normalize(cross(dx,dy));if(n.z<0.)n=-n;
 vec2 radius=abs(vec2(projection[0][0],projection[1][1]))*.5/max(-p.z,.1);
 float occ=0.;
 if(gtao){ // 8 azimuths x 4 radial steps: horizon-based GTAO approximation.
 for(int a=0;a<8;a++){float angle=float(a)*.785398163;vec2 dir=vec2(cos(angle),sin(angle));float horizon=0.;
 for(int j=1;j<=4;j++){vec2 uv=vUv+dir*radius*float(j)*.25;if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
 vec3 v=at(uv)-p;float l=length(v);if(l>.015&&l<1.)horizon=max(horizon,max(0.,dot(n,v/l)-.06)*(1.-l));}occ+=horizon/8.;}
 }else{for(int i=0;i<32;i++){float a=float(i)*2.39996323;vec2 uv=vUv+vec2(cos(a),sin(a))*radius*sqrt((float(i)+.5)/32.);
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;vec3 v=at(uv)-p;float l=length(v);if(l>.015&&l<1.)occ+=max(0.,dot(n,v/l)-.06)*(1.-l)/32.;}}
 gl_FragColor=vec4(clamp(1.-occ*1.6,.35,1.),0.,0.,1.);}`});
 const composite=new T.ShaderMaterial({vertexShader,depthTest:false,depthWrite:false,toneMapped:false,uniforms:{source:{value:null},aoMap:{value:ao.texture}},fragmentShader:`varying vec2 vUv;uniform sampler2D source,aoMap;void main(){vec4 c=texture2D(source,vUv);gl_FragColor=vec4(c.rgb*texture2D(aoMap,vUv).r,c.a);}`});
 const quad=new FullScreenQuad(material);let roots=[],scope='player',algorithm='gtao';
 function resize(w,h){for(const t of [full,receivers,ao])t.setSize(Math.max(1,Math.round(w*AO_SCALE)),Math.max(1,Math.round(h*AO_SCALE)));result.setSize(w,h);uniforms.pixel.value.set(1/full.width,1/full.height);}
 function render(source){if(scope==='off'||!roots.length)return source;
 const oldTarget=renderer.getRenderTarget(),oldMask=camera.layers.mask,oldOverride=scene.overrideMaterial,oldBackground=scene.background,oldAuto=renderer.autoClear;
 const oldColor=new T.Color();renderer.getClearColor(oldColor);const oldAlpha=renderer.getClearAlpha(),changed=[];
 try{
 scene.background=null;scene.overrideMaterial=depth;renderer.autoClear=true;renderer.setClearColor(0,0);
 // Transparent glass and transient effects do not act as opaque occluders.
 scene.traverse(o=>{if(o.isMesh&&[o.material].flat().some(m=>m.transparent||m.depthWrite===false)&&o.visible){changed.push([o,o.visible,o.layers.mask]);o.visible=false;}});
 camera.layers.mask=3;renderer.setRenderTarget(full);renderer.render(scene,camera);
 for(const root of (scope==='player'?roots.slice(0,1):roots))root.traverse(o=>{if(o.isMesh&&o.visible){changed.push([o,o.visible,o.layers.mask]);o.layers.enable(3);}});
 camera.layers.set(3);renderer.setRenderTarget(receivers);renderer.render(scene,camera);
 uniforms.invProjection.value.copy(camera.projectionMatrixInverse);uniforms.projection.value.copy(camera.projectionMatrix);uniforms.gtao.value=algorithm==='gtao';
 quad.material=material;renderer.setRenderTarget(ao);quad.render(renderer);
 if(result.texture.type!==source.texture.type){result.dispose();result.texture.type=source.texture.type;}
 composite.uniforms.source.value=source.texture;quad.material=composite;renderer.setRenderTarget(result);quad.render(renderer);return result;
 }finally{for(const [o,v,m] of changed.reverse()){o.visible=v;o.layers.mask=m;}camera.layers.mask=oldMask;scene.overrideMaterial=oldOverride;scene.background=oldBackground;renderer.autoClear=oldAuto;renderer.setClearColor(oldColor,oldAlpha);renderer.setRenderTarget(oldTarget);}
 }
 return {setSize:resize,render,setVehicles(v){roots=v;},setMode(a,s){algorithm=a;scope=s;}};
}
