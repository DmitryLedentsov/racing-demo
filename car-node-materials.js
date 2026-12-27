import {localLighting} from './lighting-nodes.js';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {Fn,If,materialColor,materialEmissive,materialReference,positionLocal,reference,uv,vec2,vec3,vec4,float,mix,step,smoothstep,select} from 'three/tsl';

// Keep the same material properties and texture references as the WebGL path.
class VehicleStandard extends MeshStandardNodeMaterial {
 setupLightingModel(builder){return localLighting(super.setupLightingModel(builder));}
}
export function carStandardMaterial(material){return new VehicleStandard().copy(material);}
const live=(holder,type)=>reference('value',type,holder);
const baseColor=m=>m.colorNode??materialColor;
const baseEmission=m=>m.emissiveNode??materialEmissive;
export function nodeScratches(m,vehicle){
 const base=baseColor(m),p=positionLocal;
 const scars=vehicle.scars.map((_,i)=>reference(String(i),'vec4',vehicle.scars));
 const probe={disabled:false};m.userData.probeScars=probe;
 const enabled=reference('disabled','bool',probe).not();
 m.colorNode=Fn(()=>{
  const result=base.toVar();
  If(enabled.and(scars[0].w.greaterThan(0)),()=>{
    let wear=float(0);
    for(const scar of scars)wear=wear.max(scar.w.sub(p.sub(scar.xyz).length()).mul(3.5).clamp());
    const along=p.x.add(p.z),lines=p.y.mul(112).add(along.mul(5)).add(along.mul(19).sin().mul(.24));
    const flake=p.mul(80).floor().dot(vec3(19.2,81.7,43.6)).sin().mul(4021).fract();
    const cut=smoothstep(.55,1,lines.sin().mul(.7).add(lines.mul(1.63).sin().mul(.25)).add(flake.mul(.35)));
    result.assign(vec4(mix(mix(base.rgb,vec3(.052,.045,.04),wear.mul(.62)),vec3(.48,.43,.38),wear.mul(cut)),base.a));
  });
  return result;
 })();
}
export function nodeLamp(m,levels,head){
 const health=live(levels.health,'vec4');
 m.emissiveNode=baseEmission(m).add((head?vec3(1,.81,.55):vec3(1,.012,.003)).mul(live(head?levels.head:levels.tail,'float')).mul(select(positionLocal.x.lessThan(0),head?health.x:health.z,head?health.y:health.w)));
}
export function nodeImpalaLamps(m,levels){
 if(!m.map)return;
 const p=positionLocal,health=live(levels.health,'vec4');
 // The atlas uses the same transformed UV as the diffuse map.
 const mapUV=materialReference('map.matrix','mat3').mul(vec3(uv(m.map.channel),1)).xy;
 const px=vec2(mapUV.x,mapUV.y.oneMinus()).mul(1024);
 const rect=(x0,y0,x1,y1)=>{const q=step(vec2(x0,y0),px).mul(step(px,vec2(x1,y1)));return q.x.mul(q.y);};
 const a=rect(730,5,837,72),b=rect(748,82,837,145);
 const rear=step(p.z,-1.7),head=a.max(b).mul(step(1.7,p.z));
 const tail=rect(683,82,738,110).max(rect(683,116,738,145)).mul(rear),reverse=a.mul(rear);
 const h=select(p.x.lessThan(0),health.x,health.y),t=select(p.x.lessThan(0),health.z,health.w);
 const failed=head.mul(h.oneMinus()).add(tail.max(reverse).mul(t.oneMinus()));
 const base=baseColor(m);
 const darkened=base.rgb.mul(failed.mul(.88).oneMinus());
 m.colorNode=vec4(darkened,base.a);
 const plate=rect(770,152,837,186).mul(rear).mul(live(levels.head,'float').min(1));
 const detail=darkened.r.max(darkened.g).max(darkened.b).mul(2).clamp().sqrt().mul(.82).add(.18);
 m.emissiveNode=baseEmission(m).add(darkened.mul(plate).mul(vec3(.30,.26,.19))).add(detail.mul(head.mul(h).mul(live(levels.head,'float')).mul(vec3(1,.79,.49)).add(tail.mul(t).mul(live(levels.tail,'float')).mul(vec3(1,.025,.008))).add(reverse.mul(t).mul(live(levels.reverse,'float')).mul(vec3(1,.85,.61)))));
}
