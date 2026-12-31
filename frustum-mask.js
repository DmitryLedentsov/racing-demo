// A child only needs to test the planes that intersect its parent bounds.
// Negative values identify an outside plane, 0 is completely inside, and
// bits 0..5 denote partial planes. Recheck a previous rejecting plane first.
export const ALL_PLANES=63;

function maxDistance({normal:n,constant},{min,max}){
 return n.x*(n.x>0?max.x:min.x)+n.y*(n.y>0?max.y:min.y)+n.z*(n.z>0?max.z:min.z)+constant;
}

export function boxPlaneMask(frustum,box,mask=ALL_PLANES,previous=0){
 if(previous<0){
  const i=-previous-1;
  if((mask&(1<<i))&&maxDistance(frustum.planes[i],box)<0)return previous;
 }
 const {min,max}=box;
 for(let i=0;i<6;i++){
  const bit=1<<i;
  if(!(mask&bit))continue;
  const {normal:n,constant}=frustum.planes[i];
  const x=n.x>0,y=n.y>0,z=n.z>0;
  if(n.x*(x?max.x:min.x)+n.y*(y?max.y:min.y)+n.z*(z?max.z:min.z)+constant<0)return -i-1;
  if(n.x*(x?min.x:max.x)+n.y*(y?min.y:max.y)+n.z*(z?min.z:max.z)+constant>=0)mask&=~bit;
 }
 return mask;
}

// A negative result encodes the separating plane, just as boxPlaneMask.
// Cells whose descendants have independent bounds only need the reject test.
export function boxRejectPlane(frustum,box,previous=0){
 if(previous<0&&maxDistance(frustum.planes[-previous-1],box)<0)return previous;
 for(let i=0;i<6;i++)if(maxDistance(frustum.planes[i],box)<0)return -i-1;
 return 0;
}

export function sphereInPlanes(frustum,sphere,mask){
 if(mask<0)return false;
 while(mask){
  const bit=mask&-mask,i=31-Math.clz32(bit);mask^=bit;
  if(frustum.planes[i].distanceToPoint(sphere.center)<-sphere.radius)return false;
 }
 return true;
}

export function boxInPlanes(frustum,box,mask){
 if(mask<0)return false;
 if(!mask)return true;
 const {min,max}=box;
 while(mask){
  const bit=mask&-mask,i=31-Math.clz32(bit);mask^=bit;
  const {normal:n,constant}=frustum.planes[i];
  if(n.x*(n.x>0?max.x:min.x)+n.y*(n.y>0?max.y:min.y)+n.z*(n.z>0?max.z:min.z)+constant<0)return false;
 }
 return true;
}
