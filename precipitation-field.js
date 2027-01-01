// A moving WORLD-space volume. Positions are never stored as screen UVs.
// As the observer or air moves, particles crossing a box face enter from
// a randomized position on the opposite face. The volume maintains density
// without coherent sheets of particles returning through the same boundary.
export const MAX_PRECIPITATION=21600;
export const PRECIP_HALF=Object.freeze({x:24,y:12,z:24});
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=(v,min,span)=>min+((v-min)%span+span)%span;
export function createPrecipitationField(air,{random=Math.random,capacity=MAX_PRECIPITATION}={}){
 const position=new Float32Array(capacity*3),velocity=new Float32Array(capacity*3);
 const size=new Float32Array(capacity),phase=new Float32Array(capacity),fall=new Float32Array(capacity),recycled=new Uint8Array(capacity);
 const center={x:0,y:0,z:0},previous={x:0,y:0,z:0},cameraVelocity={x:0,y:0,z:0},flow={x:0,y:0,z:0};
 let snow=false,count=0,wanted=0,ready=false,time=0;
 function set(mode,intensity,density,enabled=true){
  const next=mode==='snow';if(next!==snow){snow=next;reset();}
  wanted=enabled&&mode!=='off'?Math.min(capacity,Math.round((snow?2000:3600)*clamp(intensity,0,3)*clamp(density,0,2))):0;
  if(!wanted)reset();
 }
 function reset(){ready=false;count=0;cameraVelocity.x=cameraVelocity.y=cameraVelocity.z=0;}
 function seed(i){
  const k=i*3;
  position[k]=center.x+(random()*2-1)*PRECIP_HALF.x;
  position[k+1]=center.y+(random()*2-1)*PRECIP_HALF.y;
  position[k+2]=center.z+(random()*2-1)*PRECIP_HALF.z;
  const r=random();size[i]=snow?.0025+.018*r*r+Math.max(0,r-.93)*.10:.00065+.0022*r*r;
  fall[i]=snow?.65+r*1.45:5.2+r*4.1;phase[i]=random()*Math.PI*2;recycled[i]=1;
  air?.sample(position[k],position[k+1],position[k+2],flow);
  velocity[k]=flow.x;velocity[k+1]=flow.y-fall[i];velocity[k+2]=flow.z;
 }
 function update(dt,eye){
  if(!wanted){count=0;return;}
  dt=clamp(Number.isFinite(dt)?dt:0,0,.1);
  const dx=eye.x-previous.x,dy=eye.y-previous.y,dz=eye.z-previous.z;
  // A cut/teleport (or first frame) is not a gust. Re-seed the volume once.
  if(!ready||Math.hypot(dx,dy,dz)>12){
   reset();ready=true;time=0;
  }else if(dt>0){
   const blend=1-Math.exp(-dt*12);
   cameraVelocity.x+=(clamp(dx/dt,-90,90)-cameraVelocity.x)*blend;
   cameraVelocity.y+=(clamp(dy/dt,-35,35)-cameraVelocity.y)*blend;
   cameraVelocity.z+=(clamp(dz/dt,-90,90)-cameraVelocity.z)*blend;
  }
  previous.x=eye.x;previous.y=eye.y;previous.z=eye.z;
  center.x=eye.x;center.y=eye.y+3;center.z=eye.z;
  if(wanted<count)count=wanted;
  while(count<wanted)seed(count++);
  time+=dt;
  const gain=1-Math.exp(-dt*(snow?2.8:3.2));
  const minX=center.x-PRECIP_HALF.x,minY=center.y-PRECIP_HALF.y,minZ=center.z-PRECIP_HALF.z;
  const maxX=center.x+PRECIP_HALF.x,maxY=center.y+PRECIP_HALF.y,maxZ=center.z+PRECIP_HALF.z;
  for(let i=0;i<count;i++){
   const k=i*3,x=position[k],y=position[k+1],z=position[k+2];
   air?.sample(x,y,z,flow);
   const flutter=snow?(.38*Math.sin(phase[i]+time*2.7+y*.34)+.25*Math.cos(phase[i]*1.7+time*1.3)):0;
   velocity[k]+=(flow.x+flutter-velocity[k])*gain;
   velocity[k+1]+=(flow.y-fall[i]+(snow?.21*Math.sin(phase[i]+time*3.5):0)-velocity[k+1])*gain;
   velocity[k+2]+=(flow.z-flutter*.65-velocity[k+2])*gain;
   let nx=x+velocity[k]*dt,ny=y+velocity[k+1]*dt,nz=z+velocity[k+2]*dt;
   const offX=nx<minX||nx>=maxX,offY=ny<minY||ny>=maxY,offZ=nz<minZ||nz>=maxZ;
   recycled[i]=offX||offY||offZ?1:0;
   // Independently randomize the two tangential coordinates at an inflow
   // boundary. Recycling no longer preserves sheets of neighbouring drops.
   if(offX){nx=wrap(nx,minX,PRECIP_HALF.x*2);ny=minY+random()*PRECIP_HALF.y*2;nz=minZ+random()*PRECIP_HALF.z*2;}
   else if(offY){ny=wrap(ny,minY,PRECIP_HALF.y*2);nx=minX+random()*PRECIP_HALF.x*2;nz=minZ+random()*PRECIP_HALF.z*2;}
   else if(offZ){nz=wrap(nz,minZ,PRECIP_HALF.z*2);nx=minX+random()*PRECIP_HALF.x*2;ny=minY+random()*PRECIP_HALF.y*2;}
   if(recycled[i])phase[i]=random()*Math.PI*2;
   position[k]=nx;position[k+1]=ny;position[k+2]=nz;
  }
 }
 return {set,reset,update,position,velocity,size,phase,recycled,center,cameraVelocity,get time(){return time;},get count(){return count;},get snow(){return snow;},get wanted(){return wanted;}};
}
