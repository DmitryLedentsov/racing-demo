import {float,sin,smoothstep} from 'three/tsl';
import {PASSES} from './vale-wear.js';
export {roadWearRow,wornRoadRelief} from './vale-wear.js';

// Channel 0 is compacted earth, channel 1 is the irregular tread relief and
// channel 2 is the shoulder ridge. The photographed muddy-tracks map supplies
// the directional microtexture. The tread disappears below pixel resolution.
export const valeTracksGLSL=`
vec3 valeTracks(float offset,float z,float pixel){
 float wear=0.,lug=0.,lip=0.;
 float detail=1.-smoothstep(.035,.13,pixel);
 // At most .36 m of lateral drift and 1.44 widths of shoulder.
 // Beyond that even the outer ridge contributes exactly zero.
 ${PASSES.map(p=>`if(abs(abs(offset-(${p.shift}))-${p.half})<${.361+1.44*p.width}){
  float x=(abs(offset-(${p.shift}+.23*sin(z*.038+${p.phase})+.13*sin(z*.113-${p.phase*.62})))-${p.half})/${p.width};
  float a=abs(x),coverage=1.-smoothstep(.72,1.10,a);
  float trafficPatch=.37+.63*smoothstep(-.62,.65,sin(z*.51+${p.phase})*cos(z*.077+${p.phase}));
  float strength=coverage*trafficPatch*${p.weight};
  wear=max(wear,strength);
  if(detail>.001&&strength>.001){
   float t=fract(z/${p.pitch}+a*.32+${p.phase}+.08*sin(z*.37+${p.phase}));
   float blocks=smoothstep(.04,.18,t)*(1.-smoothstep(.53,.69,t));
   float centerGroove=1.-smoothstep(.045,.15,a);
   float shoulder=smoothstep(.44,.55,a);
   float nt=fract(z/(${p.pitch}*2.)+${p.phase}+x*.44);
   float notch=smoothstep(.02,.13,nt)*(1.-smoothstep(.62,.76,nt));
   lug=max(lug,strength*blocks*(1.-centerGroove*.75)*mix(1.,notch,shoulder)*detail);
  }
  lip=max(lip,(1.-smoothstep(.12,.33,abs(a-1.11)))*trafficPatch*${p.weight});
 }`).join('\n')}
 return vec3(wear,lug,lip);
}`;

export function valeTrackNodes(offset,z,detail){
 let wear=float(0),lug=float(0),lip=float(0);
 for(const p of PASSES){
  const mid=sin(z.mul(.038).add(p.phase)).mul(.23).add(sin(z.mul(.113).sub(p.phase*.62)).mul(.13)).add(p.shift);
  const x=offset.sub(mid).abs().sub(p.half).div(p.width),a=x.abs();
  const coverage=smoothstep(.72,1.10,a).oneMinus();
  const patch=smoothstep(-.62,.65,sin(z.mul(.51).add(p.phase)).mul(z.mul(.077).add(p.phase).cos())).mul(.63).add(.37);
  const strength=coverage.mul(patch).mul(p.weight);
  const t=z.div(p.pitch).add(a.mul(.32)).add(p.phase).add(sin(z.mul(.37).add(p.phase)).mul(.08)).fract();
  const blocks=smoothstep(.04,.18,t).mul(smoothstep(.53,.69,t).oneMinus());
  const groove=smoothstep(.045,.15,a).oneMinus(),shoulder=smoothstep(.44,.55,a);
  const nt=z.div(p.pitch*2).add(p.phase).add(x.mul(.44)).fract();
  const notch=smoothstep(.02,.13,nt).mul(smoothstep(.62,.76,nt).oneMinus());
  wear=wear.max(strength);
  lug=lug.max(strength.mul(blocks).mul(groove.mul(-.75).add(1)).mul(shoulder.mul(notch.sub(1)).add(1)).mul(detail));
  lip=lip.max(smoothstep(.12,.33,a.sub(1.11).abs()).oneMinus().mul(patch).mul(p.weight));
 }
 return {wear,lug,lip};
}
