import {BackSide} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,uniform,If,uv,vec2,vec3,vec4,float,fract,floor,dot,sin,mix,normalize,max,atan,asin,clamp,smoothstep,exp,pow,length,step,texture,positionLocal,varying} from 'three/tsl';

// Same stationary five-octave field as the GLSL sky, including column-major rotation.
const hash=Fn(([p])=>fract(sin(dot(p,vec2(127.1,311.7))).mul(43758.5453)));
const noise=Fn(([p])=>{
 const i=floor(p),f=fract(p).toVar();
 f.assign(f.mul(f).mul(vec2(3).sub(f.mul(2))));
 return mix(mix(hash(i),hash(i.add(vec2(1,0))),f.x),mix(hash(i.add(vec2(0,1))),hash(i.add(vec2(1))),f.x),f.y);
});
const fb=Fn(([p])=>{
 const q=p.toVar(),v=float(0).toVar();
 for(let i=0;i<5;i++){
  v.addAssign(noise(q).mul(.5*Math.pow(.5,i)));
  q.assign(vec2(q.x.mul(1.6).add(q.y.mul(1.2)),q.x.mul(-1.2).add(q.y.mul(1.6))));
 }
 return v;
});
export function cloudFieldNodeMaterial(){
 const m=new MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false,fog:false});
 const v=uv();
 m.fragmentNode=vec4(fb(v.mul(vec2(17,29))),fb(v.mul(vec2(45,73))),0,1);
 return m;
}
export function skyNodeMaterial(clouds){
 const m=new MeshBasicNodeMaterial({side:BackSide,depthWrite:false,depthTest:true,toneMapped:false,fog:false});
 const dir=varying(positionLocal),probeSky=uniform(false);
 m.uniforms={probeSky};
 m.fragmentNode=Fn(()=>{
  const d=normalize(dir).toVar(),h=max(0,d.y),v=vec2(atan(d.z,d.x).div(6.283185).add(.5),asin(clamp(d.y,-1,1)).div(3.14159).add(.5)).toVar();
  const c=mix(vec3(.12,.068,.095),vec3(.012,.023,.066),smoothstep(0,.66,h)).toVar();
  c.addAssign(vec3(.11,.037,.023).mul(exp(h.mul(-8))).mul(sin(v.x.mul(6.28).add(.5)).mul(.45).add(.55)));
  const field=texture(clouds,v).rg.toVar(),neb=field.g;
  const t=d.y.sub(.37).sub(sin(v.x.mul(6.28).add(1.2)).mul(.22)).div(.15);
  c.addAssign(vec3(.075,.085,.15).mul(exp(t.mul(t).negate())).mul(pow(neb,2)).mul(1.25));
  const mask=smoothstep(.43,.69,field.r).mul(smoothstep(.015,.20,h)).mul(float(1).sub(smoothstep(.42,.78,h))).toVar();
  c.assign(mix(c,vec3(.13,.075,.123).mul(neb.mul(.65).add(.6)),mask.mul(.62)));
  const grid=v.mul(vec2(910,455)),cell=floor(grid),q=fract(grid).sub(.5);
  const star=float(1).sub(smoothstep(.055,.32,length(q))).mul(step(.989,hash(cell))).mul(smoothstep(.025,.20,h)).mul(float(1).sub(mask.mul(.85)));
  c.addAssign(mix(vec3(.65,.82,1),vec3(1,.80,.55),hash(cell.add(5))).mul(star).mul(.85));
  const moonDir=normalize(vec3(-.25,.25,1)),md=length(d.sub(moonDir));
  const moon=float(1).sub(smoothstep(.027,.030,md)),cut=float(1).sub(smoothstep(.027,.030,length(d.sub(normalize(moonDir.add(vec3(.012,.004,.003)))))));
  c.addAssign(vec3(.27,.29,.34).mul(exp(md.mul(-18))).add(vec3(1.6,1.3,1.02).mul(moon.mul(float(1).sub(cut)))));
  If(probeSky,()=>{
   c.mulAssign(smoothstep(.43,.64,field.r).mul(6).add(1.6).add(exp(md.mul(-5)).mul(3)));
   const rim=smoothstep(0,.075,d.y.sub(.31).sub(d.x.mul(.08)).sub(neb.sub(.5).mul(.12)).abs()).oneMinus();
   c.addAssign(vec3(.78,.89,1).mul(rim).mul(smoothstep(.35,.64,field.r)));
  });
  return vec4(mix(c,vec3(.024,.022,.035),smoothstep(.04,.20,d.y.negate())),1);
 })();
 return m;
}
