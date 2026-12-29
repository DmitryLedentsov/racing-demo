import * as T from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {uv,uniform,float,vec4,smoothstep,sin,pow,abs} from 'three/tsl';

// Keep the original GLSL path until the entire render pipeline is migrated.
// Uniform nodes expose the same .value interface as the legacy uniforms.
export function createBeamMaterial(nodeMaterials=false){
 if(!nodeMaterials)return new T.ShaderMaterial({uniforms:{power:{value:1}},transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform float power;varying vec2 vUv;void main(){float t=vUv.y,x=abs(vUv.x-.5)*2.;float width=.14+.74*t;float fall=1.-smoothstep(width*.25,width,x);float a=fall*smoothstep(0.,.10,t)*(1.-smoothstep(.20,1.,t))*.24;gl_FragColor=vec4(1.,.80,.51,a*power);}'});
 const power=uniform(1),t=uv().y,x=abs(uv().x.sub(.5)).mul(2);
 const width=t.mul(.74).add(.14);
 const fall=float(1).sub(smoothstep(width.mul(.25),width,x));
 const alpha=fall.mul(smoothstep(0,.10,t)).mul(float(1).sub(smoothstep(.20,1,t))).mul(.24).mul(power);
 const material=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending});
 material.fragmentNode=vec4(1,.80,.51,alpha);
 material.uniforms={power};
 return material;
}

export function createBoundaryMaterial(nodeMaterials=false){
 if(!nodeMaterials)return new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{time:{value:0}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform float time;varying vec2 vUv;void main(){float stripe=.6+.4*sin(vUv.x*6.283*60.-time*2.);float edge=pow(1.-vUv.y,4.);float a=(.055+.23*edge)*stripe*(1.-smoothstep(.72,1.,vUv.y));gl_FragColor=vec4(1.,.34,.12,a);}'});
 const time=uniform(0),v=uv();
 const stripe=sin(v.x.mul(6.283).mul(60).sub(time.mul(2))).mul(.4).add(.6);
 const edge=pow(float(1).sub(v.y),4);
 const alpha=edge.mul(.23).add(.055).mul(stripe).mul(float(1).sub(smoothstep(.72,1,v.y)));
 const material=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:T.DoubleSide});
 material.fragmentNode=vec4(1,.34,.12,alpha);
 material.uniforms={time};
 return material;
}
