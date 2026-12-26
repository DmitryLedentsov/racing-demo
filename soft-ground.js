// Shared, bounded wheel-contact height field. The rigid terrain mesh stays intact.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function createRuts(limit=24000,cell=.25){
 const cells=new Map();
 // Exact numeric keys in the common range; string fallback cannot collide.
 const key=(x,z)=>Number.isInteger(x)&&Number.isInteger(z)&&x>=-33554432&&x<33554432&&z>=-33554432&&z<33554432?(x+33554432)*67108864+z+33554432:`${x},${z}`;
 const at=(i,j)=>cells.get(key(i,j))||0;
 function sample(x,z){const a=x/cell,b=z/cell,i=Math.floor(a),j=Math.floor(b),u=a-i,v=b-j;return (at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v;}
 function compact(x,z,softness,load,travel,slip){
  if(!(softness>0&&load>0&&travel>0))return;
  const a=x/cell,b=z/cell,i=Math.floor(a),j=Math.floor(b);
  const cap=softness*.75,loadFactor=clamp(load,0,2),slipFactor=1+clamp(slip,0,1);
  for(let dx=0;dx<=1;dx++)for(let dz=0;dz<=1;dz++){
   const weight=(1-Math.abs(a-i-dx))*(1-Math.abs(b-j-dz));if(weight<=0)continue;
   const k=key(i+dx,j+dz),old=cells.get(k)||0;
   const depth=old+Math.max(0,cap-old)*(1-Math.exp(-travel*weight*loadFactor*slipFactor*1.8));
   cells.delete(k);cells.set(k,depth);if(cells.size>limit)cells.delete(cells.keys().next().value);
  }
 }
 return {sample,compact,get size(){return cells.size;},clear(){cells.clear();}};
}
const fields=new WeakMap();
export function rutsFor(track){if(!fields.has(track))fields.set(track,createRuts());return fields.get(track);}
export function contactDepth(surface,rut,loadRatio){const soft=surface.softness||0;return soft>0?clamp(rut,0,soft*.75)+soft*.55*clamp(loadRatio,0,1.8):0;}
