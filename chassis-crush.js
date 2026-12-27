// Bounded plastic compression of the six faces of a chassis box, in metres.
// Keep a rigid passenger cell and never expand a damaged collision shape.
export function createCrushBounds(x,y,z){
 return {min:[-x,-y,-z],max:[x,y,z],half:[x,y,z]};
}
export function crushFace(bounds,point,inward,depth,limit){
 let changed=false;
 for(const [i,key] of ['x','y','z'].entries()){
  const n=inward[key],weight=Math.abs(n);
  if(weight<.35)continue;
  const face=n<0?'max':'min',sign=n<0?1:-1;
  const original=bounds.half[i];
  // Only compress a face near the contact, not the opposite side.
  const distance=Math.abs(point[key]-bounds[face][i]);
  if(distance>.45)continue;
  const cap=Math.min(limit,original*(i===2?.38:i===0?.30:.20));
  const old=bounds[face][i];
  const next=sign*Math.min(sign*old,Math.max(original-cap,sign*old-depth*weight*(1-distance/.45)));
  if(Math.abs(next-old)>1e-5){bounds[face][i]=next;changed=true;}
 }
 return changed;
}
export function crushBox(bounds){
 return {half:bounds.max.map((v,i)=>(v-bounds.min[i])/2),center:bounds.max.map((v,i)=>(v+bounds.min[i])/2)};
}
