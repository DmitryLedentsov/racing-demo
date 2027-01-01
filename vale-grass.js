import {TILE,seeded} from './rural-data.js';

// The runtime and offline light compiler must place the same grass cards.
const smooth=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
export function grassCardSize(style,index){
 return style==='natural'?{width:[.76,.85,.64][index],height:[.37,.52,.64][index]}:{width:[.82,.88,.80][index],height:[.32,.40,.48][index]};
}
export function grassCards(width,height,planes=3){
 const positions=[],uv=[],indices=[];
 for(let i=0;i<planes;i++){
  const a=i*Math.PI/planes,dx=Math.cos(a)*width*.5,dz=Math.sin(a)*width*.5,k=positions.length/3;
  positions.push(-dx,0,-dz,dx,0,dz,dx,height,dz,-dx,height,-dz);
  uv.push(0,0,1,0,1,1,0,1);indices.push(k,k+1,k+2,k,k+2,k+3);
 }
 return {positions,uv,indices};
}
export function grassBlades(index){
 const random=seeded(916+index*31),positions=[],colors=[],indices=[],uv=[];
 for(let j=0;j<7+index*2;j++){
  const a=random()*Math.PI*2,r=random()*.48,x=Math.cos(a)*r,z=Math.sin(a)*r,b=a+1.57,w=.024+random()*.028,h=(.09+random()*.25)*(1+index*.22),base=positions.length/3,dx=Math.cos(b)*w,dz=Math.sin(b)*w;
  positions.push(x-dx,0,z-dz,x+dx,0,z+dz,x-dx*.65+Math.cos(a)*.09,h*.55,z-dz*.65+Math.sin(a)*.09,x+dx*.65+Math.cos(a)*.09,h*.55,z+dz*.65+Math.sin(a)*.09,x+Math.cos(a)*.25,h,z+Math.sin(a)*.25);
  const r0=.060+random()*.040,g=.105+random()*.065,b0=.028+random()*.030;
  for(const k of [.52,.52,.9,.9,1.3])colors.push(r0*k,g*k,b0*k);
  indices.push(base,base+1,base+2,base+1,base+3,base+2,base+2,base+3,base+4);
 }
 for(let k=0;k<positions.length;k+=3)uv.push(positions[k]+.5,positions[k+1]);
 return {positions,colors,indices,uv};
}
export function* grassPlacementRows(track,tx,tz,style,spacing,forest,typeCount,heightAt){
 const random=seeded(Math.imul(tx,73856093)^Math.imul(tz,19349663)^9137);
 const steps=Math.ceil(TILE/spacing),step=TILE/steps,range=forest?46:32;
 for(let iz=0;iz<steps;iz++){
  const z=tz*TILE+(iz+.5)*step,profile=forest?track.profile(z):null;
  const extent=profile?(range+profile.width+1)/profile.invMain:Infinity;
  const lo=profile?Math.max(0,Math.floor((profile.center-extent-tx*TILE)/step)):0;
  const hi=profile?Math.min(steps,Math.ceil((profile.center+extent-tx*TILE)/step)):steps;
  const row=[];
  for(let ix=lo;ix<hi;ix++){
   const x=tx*TILE+(ix+.5+(random()-.5)*.98)*step,zz=z+(random()-.5)*step*.98;
   const d=track.roadInfo(x,zz).distance;
   if(d<(forest?.30:.48)||d>range)continue;
   const patch=.5+.5*Math.sin(x*.31+zz*.19)*Math.sin(zz*.27-x*.16);
   const habitat=.5+.27*Math.sin(x*.14-zz*.085)*Math.sin(zz*.12+x*.092)+.23*Math.sin(x*.72+zz*.41)*Math.cos(zz*.24-x*.31);
   const density=style==='natural'?(.94-.18*smooth(8,17,d)-.37*smooth(16,26,d)-.34*smooth(25,43,d))*(.78+.22*habitat)+.06*patch*(1-.65*smooth(25,43,d)):d<9?.97:d<16?.75+.20*patch:d<24?.32+.30*patch:d<32?.12+.20*patch:.025+.055*patch;
   if(random()>density)continue;
   const y=heightAt(x,zz),scale=style==='natural'?.79+random()*.56:.85+random()*.42,height=(.72+random()*.55)*(d<1.4?.68:1)*(style==='natural'?.85+.37*habitat:1);
   const choice=random(),type=forest&&style==='natural'?(choice<.34+.13*(1-habitat)?0:choice<.81-.09*habitat?1:2):Math.floor(choice*typeCount);
   const verge=forest?.52+.48*smooth(.3,1.65,d):1;
   row.push([type,x,y-.025,zz,scale*verge,height*verge,scale*verge,random()*Math.PI*2]);
  }
  yield {row,pause:hi>lo&&iz%4===0};
 }
}
